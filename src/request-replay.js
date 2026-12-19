// SPDX-License-Identifier: AGPL-3.0-or-later
// Request Replay — disk cache of recent generation exchanges plus a single
// global "next replay" slot.
//
// The cache keeps the raw upstream response body (SSE frames or JSON) for the
// most recent REPLAY_CACHE_LIMIT text-generation requests. When a record is
// armed as the next replay, the following text-generation dispatch whose
// model matches returns that cached body immediately instead of calling the
// upstream provider. The selection is one-shot and global: arming a new record
// replaces the previous one, and the target survives a server restart.

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
    buildCompatChatCompletionPayload,
    createProtocolStreamParser,
    createSseFramer,
    parseProtocolResponse,
    resolveWireProtocol,
    WIRE_PROTOCOLS,
} from '../public/scripts/lib/protocol-parser/index.js';

export const REPLAY_CACHE_LIMIT = 20;
// Protect the data disk from a single pathological upstream response.
export const REPLAY_CAPTURE_MAX_BYTES = 32 * 1024 * 1024;

const STATE_VERSION = 1;
const META_FILE = 'meta.json';
const RECORDS_DIR = 'records';
const SAFE_ID_RE = /^[A-Za-z0-9_-]{1,96}$/;

/** @type {null | { records: object[], pinnedNext: object|null, nextReplayId: string|null }} */
let state = null;
let stateRoot = '';

/** @type {Set<(id: string|null) => void>} */
const targetListeners = new Set();

function dataRoot() {
    return String(globalThis.DATA_ROOT || '');
}

function cacheRoot() {
    const root = dataRoot();
    if (!root) return '';
    return path.join(root, 'request-replay');
}

function recordsDir(root = cacheRoot()) {
    return path.join(root, RECORDS_DIR);
}

function emptyState() {
    return { records: [], pinnedNext: null, nextReplayId: null };
}

function normalizeHeaders(input) {
    const out = {};
    if (!input || typeof input !== 'object') return out;
    for (const [key, value] of Object.entries(input)) {
        if (value === undefined || value === null) continue;
        const name = String(key).toLowerCase();
        if (!name) continue;
        out[name] = String(value);
    }
    return out;
}

function isValidRecordMeta(meta) {
    return Boolean(
        meta
        && typeof meta === 'object'
        && typeof meta.id === 'string'
        && SAFE_ID_RE.test(meta.id)
        && typeof meta.fileName === 'string'
        && SAFE_ID_RE.test(meta.fileName.replace(/\.json$/, ''))
        && meta.fileName.endsWith('.json'),
    );
}

function loadState(root) {
    const fresh = emptyState();
    if (!root) return fresh;
    try {
        const raw = fs.readFileSync(path.join(root, META_FILE), 'utf8');
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object') return fresh;
        fresh.records = Array.isArray(parsed.records) ? parsed.records.filter(isValidRecordMeta) : [];
        fresh.pinnedNext = isValidRecordMeta(parsed.pinnedNext) ? parsed.pinnedNext : null;
        fresh.nextReplayId = typeof parsed.nextReplayId === 'string' ? parsed.nextReplayId : null;
        if (fresh.nextReplayId && !findRecordMeta(fresh, fresh.nextReplayId)) {
            fresh.nextReplayId = null;
        }
        if (fresh.pinnedNext && fresh.nextReplayId !== fresh.pinnedNext.id) {
            fresh.pinnedNext = null;
        }
        return fresh;
    } catch (error) {
        if (error?.code !== 'ENOENT') {
            console.warn('[RequestReplay] Failed to load cache metadata:', error?.message || error);
        }
        return fresh;
    }
}

function ensureState() {
    const root = cacheRoot();
    if (!root) return emptyState();
    if (state && stateRoot === root) return state;
    stateRoot = root;
    state = loadState(root);
    return state;
}

function writeFileAtomic(filePath, content) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp-${process.pid}-${randomUUID()}`;
    fs.writeFileSync(tmp, content, 'utf8');
    fs.renameSync(tmp, filePath);
}

function saveMeta(st = ensureState()) {
    const root = cacheRoot();
    if (!root) return;
    const payload = {
        version: STATE_VERSION,
        nextReplayId: st.nextReplayId || null,
        records: st.records,
        pinnedNext: st.pinnedNext || null,
    };
    try {
        writeFileAtomic(path.join(root, META_FILE), JSON.stringify(payload));
    } catch (error) {
        console.warn('[RequestReplay] Failed to persist cache metadata:', error?.message || error);
    }
}

function recordFilePath(meta, root = cacheRoot()) {
    return path.join(recordsDir(root), meta.fileName);
}

function deleteRecordFile(meta, root = cacheRoot()) {
    if (!root || !meta?.fileName) return;
    try {
        fs.rmSync(recordFilePath(meta, root), { force: true });
    } catch { /* best effort */ }
}

function findRecordMeta(st, id) {
    if (!st || !id) return null;
    const inRecords = st.records.find(r => r.id === id);
    if (inRecords) return inRecords;
    if (st.pinnedNext?.id === id) return st.pinnedNext;
    return null;
}

function notifyTargetListeners(id) {
    for (const listener of [...targetListeners]) {
        try {
            listener(id || null);
        } catch (error) {
            console.warn('[RequestReplay] target listener threw:', error);
        }
    }
}

/**
 * Subscribe to next-replay target changes (armed / replaced / consumed /
 * cancelled). Returns an unsubscribe function.
 * @param {(id: string|null) => void} listener
 * @returns {() => void}
 */
export function onReplayTargetChange(listener) {
    if (typeof listener !== 'function') return () => {};
    targetListeners.add(listener);
    return () => {
        targetListeners.delete(listener);
    };
}

/**
 * Build a parsed-turn snapshot from raw upstream response bytes so a cached
 * exchange can be re-framed when the new request's streaming mode differs.
 *
 * @param {{ protocol: string|null, stream: boolean, bodyText: string, entry: object }} params
 * @returns {object|null}
 */
function buildTurnSnapshot({ protocol, stream, bodyText, entry }) {
    if (protocol) {
        try {
            if (stream) {
                const framer = createSseFramer();
                const parser = createProtocolStreamParser(protocol);
                const feed = (frames) => {
                    for (const frame of frames) {
                        parser.feedFrame(frame.data, frame.event);
                    }
                };
                feed(framer.push(bodyText));
                feed(framer.flush());
                return parser.finish();
            }
            const payload = JSON.parse(bodyText);
            return parseProtocolResponse(protocol, payload);
        } catch { /* fall back to entry snapshot below */ }
    }
    if (!entry) return null;
    const text = typeof entry.responseText === 'string' ? entry.responseText : '';
    const parts = Array.isArray(entry.responseParts) ? entry.responseParts : [];
    if (!text && parts.length === 0) return null;
    const usage = entry.usage && typeof entry.usage === 'object'
        ? {
            input_tokens: entry.usage.prompt_tokens ?? null,
            output_tokens: entry.usage.completion_tokens ?? null,
            total_tokens: entry.usage.total_tokens ?? null,
        }
        : null;
    return {
        text,
        parts,
        usage,
        finishReason: entry.finishReason ?? 'stop',
        nativeFinishReason: entry.nativeFinishReason ?? null,
        protocol: protocol || null,
    };
}

/**
 * Persist a successfully completed text-generation exchange into the disk
 * cache. Only the newest REPLAY_CACHE_LIMIT records are kept; the record
 * currently armed as "next replay" is pinned instead of deleted when it ages
 * out of the recent window.
 *
 * @param {{ id: string, handle?: string, source?: string, model?: string, endpoint?: string, stream?: boolean, httpStatus?: number, head?: {status?: number, headers?: object}, chunks?: Buffer[], entry?: object }} params
 * @returns {object|null} persisted metadata, or null when skipped
 */
export function saveReplayableRecord({
    id,
    handle = '',
    source = '',
    model = '',
    endpoint = '',
    stream = false,
    httpStatus = 200,
    head = null,
    chunks = [],
    entry = null,
} = {}) {
    const root = cacheRoot();
    if (!root || typeof id !== 'string' || !SAFE_ID_RE.test(id)) return null;
    try {
        const bodyParts = Array.isArray(chunks) ? chunks : [];
        const bodyBuffer = Buffer.concat(bodyParts);
        if (bodyBuffer.length === 0 || bodyBuffer.length > REPLAY_CAPTURE_MAX_BYTES) return null;
        const bodyText = bodyBuffer.toString('utf8');
        if (!bodyText) return null;

        const protocol = resolveWireProtocol(source) || null;
        const snapshot = buildTurnSnapshot({ protocol, stream: Boolean(stream), bodyText, entry });
        const meta = {
            id,
            fileName: `${id}.json`,
            handle: String(handle || ''),
            source: String(source || ''),
            model: String(model || ''),
            endpoint: String(endpoint || ''),
            stream: Boolean(stream),
            protocol,
            httpStatus: Number(head?.status ?? httpStatus ?? 200) || 200,
            headers: normalizeHeaders(head?.headers),
            timestamp: Date.now(),
            bodyBytes: bodyBuffer.length,
            hasTurnSnapshot: Boolean(snapshot),
        };
        const recordFile = { record: meta, body: bodyText, turnSnapshot: snapshot };
        writeFileAtomic(recordFilePath(meta, root), JSON.stringify(recordFile));

        const st = ensureState();
        // Same inspector id re-captured (should not normally happen): replace.
        const existingIdx = st.records.findIndex(r => r.id === id);
        if (existingIdx !== -1) st.records.splice(existingIdx, 1);
        if (st.pinnedNext?.id === id) st.pinnedNext = null;
        st.records.push(meta);

        while (st.records.length > REPLAY_CACHE_LIMIT) {
            const oldest = st.records.shift();
            if (!oldest) break;
            if (st.nextReplayId === oldest.id) {
                // Keep the armed record usable even after it leaves the
                // recent-20 window.
                st.pinnedNext = oldest;
            } else {
                deleteRecordFile(oldest, root);
            }
        }
        saveMeta(st);
        return meta;
    } catch (error) {
        console.warn('[RequestReplay] Failed to save replay record:', error?.message || error);
        return null;
    }
}

/**
 * @param {string} id
 * @returns {boolean}
 */
export function isReplayRecordId(id) {
    const st = ensureState();
    return Boolean(findRecordMeta(st, id));
}

/**
 * @returns {string|null}
 */
export function getNextReplayTargetId() {
    const st = ensureState();
    return st.nextReplayId || null;
}

/**
 * Read the full cached record (metadata + body + turn snapshot) from disk.
 * @param {string} id
 * @returns {object|null}
 */
export function readReplayRecord(id) {
    const root = cacheRoot();
    if (!root) return null;
    const st = ensureState();
    const meta = findRecordMeta(st, id);
    if (!meta) return null;
    try {
        const raw = fs.readFileSync(recordFilePath(meta, root), 'utf8');
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed.body !== 'string') return null;
        return { ...meta, body: parsed.body, turnSnapshot: parsed.turnSnapshot || null };
    } catch (error) {
        if (error?.code !== 'ENOENT') {
            console.warn('[RequestReplay] Failed to read replay record:', error?.message || error);
        }
        return null;
    }
}

/**
 * Arm a cached record as the single global next replay. Replaces any previous
 * selection.
 * @param {string} id
 * @returns {{ ok: boolean, id?: string, error?: string }}
 */
export function setNextReplayTarget(id) {
    const st = ensureState();
    const meta = findRecordMeta(st, id);
    if (!meta) return { ok: false, error: 'not_found' };
    if (st.pinnedNext && st.pinnedNext.id !== id) {
        deleteRecordFile(st.pinnedNext);
        st.pinnedNext = null;
    }
    st.nextReplayId = id;
    saveMeta(st);
    notifyTargetListeners(id);
    return { ok: true, id };
}

/**
 * Clear the armed next replay (one-shot consumed, user cancelled, or record
 * disappeared).
 * @returns {{ ok: boolean, id: string|null }}
 */
export function clearNextReplayTarget() {
    const st = ensureState();
    const previous = st.nextReplayId || null;
    if (st.pinnedNext) {
        deleteRecordFile(st.pinnedNext);
        st.pinnedNext = null;
    }
    st.nextReplayId = null;
    if (previous) {
        saveMeta(st);
        notifyTargetListeners(null);
    } else {
        saveMeta(st);
    }
    return { ok: true, id: previous };
}

/**
 * Assemble the byte payload used to satisfy a replayed dispatch.
 *
 * - Same streaming mode as the captured exchange: replay the raw upstream
 *   bytes verbatim (exact SSE frames / JSON body).
 * - Different streaming mode: re-frame the stored parsed turn as a non-OAI or
 *   OAI compatibility JSON body so the runner can deliver it as a JSON
 *   fallback (clients already handle JSON responses to streaming requests).
 *
 * @param {object} record
 * @param {{ wantStream: boolean, requestSource: string }} options
 * @returns {{ mode: 'exact'|'synthesized', stream: boolean, status: number, headers: Record<string,string>, body: Buffer, sourceOverride: string|null }|null}
 */
function buildReplayPlan(record, { wantStream, requestSource }) {
    if (!record || typeof record.body !== 'string') return null;
    const recordProtocol = record.protocol || resolveWireProtocol(record.source) || null;
    const requestProtocol = resolveWireProtocol(requestSource) || null;
    const recordStream = Boolean(record.stream);

    if (recordStream === Boolean(wantStream)) {
        const headers = { ...(record.headers || {}) };
        const hasContentType = Object.keys(headers).some(name => name.toLowerCase() === 'content-type');
        if (!hasContentType) {
            headers['content-type'] = recordStream
                ? 'text/event-stream; charset=utf-8'
                : 'application/json; charset=utf-8';
        }
        // Keep runner-side protocol parsing aligned with the protocol the raw
        // bytes were actually produced in when the caller switched sources.
        const sourceOverride = (recordProtocol && requestProtocol && requestProtocol !== recordProtocol)
            ? String(record.source || '')
            : null;
        return {
            mode: 'exact',
            stream: recordStream,
            status: Number(record.httpStatus) || 200,
            headers,
            body: Buffer.from(record.body, 'utf8'),
            sourceOverride,
        };
    }

    // Streaming-mode mismatch: only chat-protocol records can be re-framed.
    if (!recordProtocol || !requestProtocol || requestProtocol === null) return null;
    if (!record.turnSnapshot) return null;
    let payload;
    try {
        payload = buildCompatChatCompletionPayload(record.turnSnapshot, {});
    } catch {
        return null;
    }
    const bodyText = JSON.stringify(payload);
    return {
        mode: 'synthesized',
        stream: false,
        status: 200,
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: Buffer.from(bodyText, 'utf8'),
        // The synthesized payload is OpenAI-chat compatibility shape. When
        // the caller used a non-OAI source, point the dispatch at `custom` so
        // the runner validates it with the OAI parser; the browser-side JSON
        // fallback parses the `choices` payload as the compatibility view.
        sourceOverride: requestProtocol === WIRE_PROTOCOLS.OPENAI_CHAT ? null : 'custom',
    };
}

/**
 * Check the armed next-replay target against an outgoing text-generation
 * dispatch and consume it when the model matches. Never throws; returns null
 * whenever the dispatch should proceed upstream normally.
 *
 * @param {{ model?: string, wantStream?: boolean, chatCompletionSource?: string }} params
 * @returns {object|null}
 */
export function takeReplayForRequest({ model = '', wantStream = false, chatCompletionSource = '' } = {}) {
    try {
        const st = ensureState();
        const id = st.nextReplayId;
        if (!id) return null;
        const meta = findRecordMeta(st, id);
        if (!meta) {
            clearNextReplayTarget();
            return null;
        }
        if (String(meta.model || '') !== String(model ?? '')) return null;
        const record = readReplayRecord(id);
        if (!record) {
            clearNextReplayTarget();
            return null;
        }
        const plan = buildReplayPlan(record, { wantStream, requestSource: chatCompletionSource });
        if (!plan) return null;
        clearNextReplayTarget();
        return {
            recordId: id,
            model: String(meta.model || ''),
            ...plan,
        };
    } catch (error) {
        console.warn('[RequestReplay] Failed to prepare replay plan:', error?.message || error);
        return null;
    }
}

/**
 * Test helper: drop in-memory state so the next call reloads from disk.
 */
export function resetRequestReplayStateForTest() {
    state = null;
    stateRoot = '';
}
