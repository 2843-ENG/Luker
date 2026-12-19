// SPDX-License-Identifier: AGPL-3.0-or-later
import fs from 'node:fs';
import path from 'node:path';

import { runLukerDispatch } from '../src/luker-dispatch/runner.js';
import { getBufferForHandle } from '../src/request-inspector.js';
import {
    clearNextReplayTarget,
    getNextReplayTargetId,
    isReplayRecordId,
    readReplayRecord,
    resetRequestReplayStateForTest,
    saveReplayableRecord,
    setNextReplayTarget,
} from '../src/request-replay.js';

let seq = 0;
function fakeRequest({ body = {}, handle = 'replay-tester' } = {}) {
    seq++;
    return {
        headers: { 'x-luker-request-id': `replay-req-${seq}` },
        body,
        user: { profile: { handle }, directories: {} },
    };
}

function fakeResponse() {
    const state = { statusCode: 200, headers: {}, body: null };
    return {
        state,
        status(code) { state.statusCode = code; return this; },
        setHeader(k, v) { state.headers[k.toLowerCase()] = v; },
        json(obj) { state.body = obj; },
        send(obj) { state.body = obj; },
    };
}

const wait = (ms = 60) => new Promise(resolve => setTimeout(resolve, ms));

const SSE_BODY = [
    'data: {"id":"r1","object":"chat.completion.chunk","model":"ddp","choices":[{"index":0,"delta":{"role":"assistant","content":"he"},"finish_reason":null}]}\n\n',
    'data: {"id":"r1","object":"chat.completion.chunk","model":"ddp","choices":[{"index":0,"delta":{"content":"llo"},"finish_reason":null}]}\n\n',
    'data: {"id":"r1","object":"chat.completion.chunk","model":"ddp","choices":[{"index":0,"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":3,"completion_tokens":2,"total_tokens":5}}\n\n',
    'data: [DONE]\n\n',
].join('');

function streamingDispatch(onCall, sseBody = SSE_BODY) {
    return async (ctx) => {
        onCall();
        ctx.inspection.start();
        ctx.setStreamMode(true);
        ctx.emit.head({ status: 200, headers: { 'content-type': 'text/event-stream; charset=utf-8' } });
        ctx.emit.chunk(new TextEncoder().encode(sseBody));
        ctx.emit.end();
    };
}

async function runStreaming({ model = 'ddp', stream = true, content = 'hi', handle = 'replay-tester', onCall = () => {} } = {}) {
    const req = fakeRequest({
        handle,
        body: {
            chat_completion_source: 'custom',
            model,
            stream,
            messages: [{ role: 'user', content }],
        },
    });
    await runLukerDispatch(req, fakeResponse(), {
        endpoint: 'chat-completions',
        select: () => streamingDispatch(onCall),
    });
    await wait();
    return {
        req,
        entry: getBufferForHandle(handle).find(e => e.id === req.__inspectorId),
    };
}

describe('request-replay: next replay cache', () => {
    beforeEach(() => {
        clearNextReplayTarget();
        resetRequestReplayStateForTest();
    });

    afterAll(() => {
        clearNextReplayTarget();
    });

    test('successful text generation is cached on disk with raw SSE body', async () => {
        const handle = `replay-cache-${Date.now()}-${++seq}`;
        const { entry } = await runStreaming({ handle, content: 'first' });
        expect(entry.status).toBe('success');
        expect(isReplayRecordId(entry.id)).toBe(true);

        const record = readReplayRecord(entry.id);
        expect(record.body).toContain('"content":"he"');
        expect(record.stream).toBe(true);
        expect(record.model).toBe('ddp');
        const metaPath = path.join(globalThis.DATA_ROOT, 'request-replay', 'meta.json');
        expect(fs.existsSync(metaPath)).toBe(true);
    });

    test('matching model replays cached response without dispatching upstream; target is one-shot', async () => {
        const handle = `replay-use-${Date.now()}-${++seq}`;
        const first = await runStreaming({ handle, content: 'original prompt' });
        expect(first.entry.status).toBe('success');
        expect(setNextReplayTarget(first.entry.id).ok).toBe(true);
        expect(getNextReplayTargetId()).toBe(first.entry.id);

        let dispatchCalls = 0;
        const second = await runStreaming({
            handle,
            content: 'completely different prompt',
            onCall: () => { dispatchCalls++; },
        });
        expect(dispatchCalls).toBe(0);
        expect(second.entry.status).toBe('success');
        expect(second.entry.responseText).toBe('hello');
        expect(getNextReplayTargetId()).toBeNull();
    });

    test('different model does not consume the armed replay and dispatches upstream', async () => {
        const handle = `replay-mismatch-${Date.now()}-${++seq}`;
        const first = await runStreaming({ handle, content: 'a' });
        expect(setNextReplayTarget(first.entry.id).ok).toBe(true);

        let dispatchCalls = 0;
        await runStreaming({
            handle,
            model: 'another-model',
            content: 'b',
            onCall: () => { dispatchCalls++; },
        });
        expect(dispatchCalls).toBe(1);
        expect(getNextReplayTargetId()).toBe(first.entry.id);

        // Next request with the matching model still replays.
        dispatchCalls = 0;
        const matched = await runStreaming({
            handle,
            model: 'ddp',
            content: 'c',
            onCall: () => { dispatchCalls++; },
        });
        expect(dispatchCalls).toBe(0);
        expect(matched.entry.responseText).toBe('hello');
        expect(getNextReplayTargetId()).toBeNull();
    });

    test('streaming record replayed to a non-streaming request synthesizes a JSON response', async () => {
        const handle = `replay-tononstream-${Date.now()}-${++seq}`;
        const first = await runStreaming({ handle, content: 'a' });
        expect(setNextReplayTarget(first.entry.id).ok).toBe(true);

        let dispatchCalls = 0;
        const second = await runStreaming({
            handle,
            stream: false,
            content: 'b',
            onCall: () => { dispatchCalls++; },
        });
        expect(dispatchCalls).toBe(0);
        expect(second.entry.status).toBe('success');
        expect(second.entry.responseText).toBe('hello');
        expect(second.entry.stream).toBe(false);
    });

    test('keeps only the newest 20 records; a pinned next-replay record survives eviction', () => {
        const ids = [];
        const save = (i) => {
            const id = `replay-limit-${Date.now()}-${i}`;
            ids.push(id);
            const meta = saveReplayableRecord({
                id,
                handle: 'limit-user',
                source: 'custom',
                model: `m${i}`,
                endpoint: 'chat-completions',
                stream: false,
                head: { status: 200, headers: { 'content-type': 'application/json' } },
                chunks: [Buffer.from(JSON.stringify({ choices: [{ index: 0, message: { role: 'assistant', content: 'x' }, finish_reason: 'stop' }] }))],
                entry: { responseText: 'x', usage: {} },
            });
            expect(meta).not.toBeNull();
        };
        for (let i = 0; i < 22; i++) save(i);
        expect(isReplayRecordId(ids[0])).toBe(false);
        expect(isReplayRecordId(ids[1])).toBe(false);
        expect(isReplayRecordId(ids[2])).toBe(true);
        expect(isReplayRecordId(ids[21])).toBe(true);

        // Pin a still-cached record, then push enough new records to evict it.
        expect(setNextReplayTarget(ids[5]).ok).toBe(true);
        for (let i = 22; i < 45; i++) save(i);
        expect(getNextReplayTargetId()).toBe(ids[5]);
        expect(isReplayRecordId(ids[5])).toBe(true);
        expect(readReplayRecord(ids[5])).not.toBeNull();

        // Replacing the target releases the pinned record.
        expect(setNextReplayTarget(ids[44]).ok).toBe(true);
        expect(isReplayRecordId(ids[5])).toBe(false);
    });
});
