// Real backup ingestion and DOM chat editing shared by S3 acceptance specs.
import fs from 'node:fs';
import path from 'node:path';
import git from 'isomorphic-git';
import archiver from 'archiver';
import { expect } from '@playwright/test';
import { write as writeCardToPng } from '../../../src/character-card-parser.js';
import { awaitS3Page, reloadS3Page } from './sync-s3.js';
import { closeAllPopups, openChatByName, waitForStatusChecks, userRootOf } from './sync.js';
import { accountWindow, answerWindowConfirm, closeAccountWindow, openAccountTab } from './account-window.js';
import { registryOf } from './sync-s3.js';
import { readCommitFiles, readBlobBytes } from '../../../src/sync/pipeline/git-tree.js';

export const INTEGRITY = '7d6b3c9e-1f2a-4b5c-8d9e-0a1b2c3d4e5f';
const seedLines = text => [
    { user_name: 'User', character_name: 'Seraphina', create_date: '2026-10-01@10h00m00s', chat_metadata: { integrity: INTEGRITY } },
    { name: 'Seraphina', is_user: false, mes: text, send_date: '2026-10-01@10h00m01s', swipe_id: 1, swipes: ['The glade before dawn.', text] },
    { name: 'User', is_user: true, mes: 'Which path leads to the spring?', send_date: '2026-10-01@10h00m02s' },
    { name: 'Seraphina', is_user: false, mes: 'Follow the birches.', send_date: '2026-10-01@10h00m03s' },
];
const jsonl = text => seedLines(text).map(line => JSON.stringify(line)).join('\n') + '\n';

export async function restoreChatCorpus(device, testInfo, { artifactPrefix = '' } = {}) {
    const outputPath = name => testInfo.outputPath(`${artifactPrefix}${name}`);
    const root = outputPath('corpus');
    fs.mkdirSync(root, { recursive: true });
    const png = writeCardToPng(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64'),
        JSON.stringify({ name: 'Seraphina', first_mes: 'Welcome back to the glade.', chat: 'Forest Path' }));
    const file = outputPath('corpus.zip');
    // Store already-compressed PNG bytes verbatim. Both ZIP and the restore
    // remain genuine; this fixture is not a ZIP-deflate acceptance test.
    const zip = archiver('zip', { store: true });
    const output = fs.createWriteStream(file);
    const completed = new Promise((resolve, reject) => { output.on('close', resolve); zip.on('error', reject); output.on('error', reject); });
    zip.pipe(output);
    const add = (name, content) => zip.append(content, { name });
    add('manifest.json', Buffer.from(JSON.stringify({ schemaVersion: 1, handle: 'default-user', selection: { characters: true, chats: true } })));
    add('characters/Seraphina.png', png);
    add('groups/g1.json', Buffer.from(JSON.stringify({ id: 'g1', name: 'Glade Watch', date_added: 1700000000000, members: ['Seraphina.png'], avatar_url: '', allow_self_responses: false,
        activation_strategy: 1, generation_mode: 0, disabled_members: [], fav: false, chat_id: 'gc1', chats: ['gc1'], auto_mode_delay: 5 }, null, 4)));
    for (const rel of ['chats/Seraphina/Forest Path', 'chats/Seraphina/River Ford', 'group chats/gc1']) {
        add(`${rel}.jsonl`, Buffer.from(jsonl('Welcome back to the glade.')));
    }
    await zip.finalize(); await completed;
    await closeAllPopups(device.page);
    const page = device.page;
    await openAccountTab(page, 'restore');
    const win = accountWindow(page);
    await win.locator('[data-act="bsel"][data-mode="none"]').click();
    for (const category of ['characters', 'chats']) {
        const chip = win.locator(`[data-act="bcat"][data-id="${category}"]`);
        await chip.click();
        await expect(chip).toHaveClass(/\bon\b/);
    }
    await win.locator('[data-role="file"]').setInputFiles(file);
    // Forward the genuine response unchanged and observe its streamed result
    // before the successful UI callback reloads the page and discards it.
    let body;
    const observeRestore = async route => {
        const response = await route.fetch();
        body = await response.text();
        await route.fulfill({ response });
    };
    await page.route('**/api/users/restore-backup', observeRestore);
    const response = page.waitForResponse(r => new URL(r.url()).pathname === '/api/users/restore-backup' && r.request().method() === 'POST');
    const navigated = page.waitForEvent('load', { timeout: 60_000 });
    navigated.catch(() => {});
    try {
        await win.locator('[data-act="restore-go"]').click();
        await answerWindowConfirm(page);
        expect((await response).ok()).toBe(true);
        fs.writeFileSync(outputPath('restore-operation.ndjson'), body);
        const events = body.trim().split('\n').map(line => JSON.parse(line));
        expect(events.filter(event => event.type === 'error')).toEqual([]);
        const result = events.find(event => event.type === 'result');
        expect(result).toBeTruthy();
        expect(result.failedCount ?? 0).toBe(0);
        expect(result.rejectedCount ?? 0).toBe(0);
        await navigated;
        await awaitS3Page(page);
    } finally {
        await page.unroute('**/api/users/restore-backup', observeRestore);
        fs.writeFileSync(outputPath('restore-server-output.txt'), device.server.output);
        await testInfo.attach('restore-server-output', { body: device.server.output, contentType: 'text/plain' });
    }
}

export async function readChatData(page, route, body) {
    // Only repository read endpoints are called here; no runtime action/configuration.
    return page.evaluate(async ({ route, body }) => {
        const { token } = await (await fetch('/csrf-token')).json();
        const response = await fetch(route, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': token }, body: JSON.stringify(body) });
        if (!response.ok) throw new Error(`Read ${route}: HTTP ${response.status}`);
        return response.json();
    }, { route, body });
}

export function chatTarget(rel) {
    return rel.startsWith('group chats/') ? { is_group: true, id: rel.slice('group chats/'.length, -'.jsonl'.length) }
        : { avatar_url: 'Seraphina.png', file_name: rel.slice('chats/Seraphina/'.length, -'.jsonl'.length) };
}

export async function readChat(page, rel) {
    const target = chatTarget(rel);
    return readChatData(page, target.is_group ? '/api/chats/group/get' : '/api/chats/get', target);
}

export async function assertCompanionHistory(device, paths, expected) {
    for (const id of Object.keys(registryOf(device.server).backends)) {
        const gitdir = path.join(userRootOf(device.server), '.sync', id, 'repo.git');
        const log = await git.log({ fs, gitdir, ref: 'refs/heads/main' });
        for (const rel of paths) {
            const filepath = rel.replace(/\.jsonl$/, '.luker-state.memory_graph.json');
            const versions = await Promise.all(log.map(async ({ oid }) => {
                try {
                    const file = (await readCommitFiles({ gitdir, commitOid: oid })).get(filepath);
                    return file ? JSON.parse((await readBlobBytes({ gitdir, oid: file.oid })).toString()) : null;
                } catch (error) {
                    throw new Error(`Historical companion read at commit ${oid} path ${filepath}: ${error.message}`, { cause: error });
                }
            }));
            expect(versions, `${rel} complete legacy payload remains reachable`).toContainEqual(expected);
        }
    }
}

export async function deleteCorpusChat(device, rel) {
    await reloadS3Page(device.page); await waitForStatusChecks(device.page); await openCorpusChat(device.page, rel);
    await device.page.locator('#options_button').click(); await device.page.locator('#option_select_chat').click();
    const name = rel.slice(rel.lastIndexOf('/') + 1, -'.jsonl'.length);
    const row = device.page.locator('.select_chat_block_wrapper', { has: device.page.locator('.select_chat_block_filename', { hasText: new RegExp(`^\\s*${RegExp.escape(name)}(\\.jsonl)?\\s*$`) }) }).first();
    await row.locator('.PastChat_cross').click();
    await device.page.locator('dialog.popup[open]', { hasText: 'Delete the Chat File?' }).locator('.popup-button-ok').click();
    await expect.poll(() => readChat(device.page, rel)).toEqual(rel.startsWith('group chats/') ? [] : { new_chat: true });
    await closeChatPopups(device.page);
}

export async function closeChatPopups(page) {
    const historyClose = page.locator('#select_chat_cross:visible');
    const open = page.locator('dialog.popup[open]');
    while (await open.count() || await historyClose.count() || await accountWindow(page).count()) {
        if (await open.count()) {
            const id = await open.last().getAttribute('data-id');
            const dialog = page.locator(`dialog.popup[data-id="${id}"]`);
            // Pin the selected DOM Close action; a newly delivered notice
            // must not redirect it to another dialog or overlay.
            await dialog.locator('.popup-button-ok').dispatchEvent('click');
            await expect(dialog).toHaveCount(0);
        } else if (await historyClose.count()) {
            await historyClose.dispatchEvent('click');
            await expect(page.locator('#shadow_select_chat_popup')).toBeHidden();
        } else {
            // The Account window owns a modal layer; leaving it open makes
            // the next drawer gesture land on its scrim.
            await closeAccountWindow(page);
        }
    }
}

export async function openCorpusChat(page, rel) {
    await closeAllPopups(page);
    if (await page.locator('#user-settings-button .drawer-content').evaluate(el => el.classList.contains('openDrawer'))) await page.locator('#user-settings-button .drawer-toggle').click();
    if (await page.locator('#rightNavDrawerIcon').evaluate(el => el.classList.contains('closedIcon'))) await page.locator('#rightNavDrawerIcon').click();
    if (!await page.locator('#rm_print_characters_block').isVisible()) await page.locator('#rm_button_characters').click();
    if (rel.startsWith('group chats/')) {
        await page.locator('#rm_print_characters_block .group_select', { hasText: 'Glade Watch' }).click();
        await page.waitForFunction(() => window.Luker.getContext().groupId === 'g1' && window.Luker.getContext().chat.length >= 3);
    } else {
        const card = page.locator('#rm_print_characters_block .character_select').filter({ has: page.locator('.avatar[title$="File: Seraphina.png"]') });
        await card.click();
        // A click does not await the asynchronous character/chat transition.
        // Manage chat files must observe the selected character, not welcome.
        await page.waitForFunction(() => {
            const ctx = window.Luker.getContext();
            return ctx.groupId == null && ctx.characters[ctx.characterId]?.avatar === 'Seraphina.png' && ctx.chat.length >= 3;
        });
        await expect(page.locator('.mes[mesid="2"] .mes_text')).toBeVisible();
    }
    if (await page.locator('#rightNavDrawerIcon').evaluate(el => el.classList.contains('openIcon'))) await page.locator('#rightNavDrawerIcon').click();
    const name = rel.startsWith('group chats/') ? chatTarget(rel).id : chatTarget(rel).file_name;
    await openChatByName(page, name);
    await expect(page.locator('.mes[mesid="2"] .mes_text')).toBeVisible();
}

export async function editCorpusChat(device, rel, text) {
    await reloadS3Page(device.page); await waitForStatusChecks(device.page); await openCorpusChat(device.page, rel);
    const before = { stored: await readChat(device.page, rel), client: await device.page.evaluate(() => window.Luker.getContext().chat) };
    const mes = device.page.locator('.mes[mesid="2"]');
    await mes.locator('.mes_edit').first().click();
    await mes.locator('.edit_textarea').fill(text);
    const saved = device.page.waitForResponse(r => /\/api\/chats\/(group\/)?(save|patch|append)$/.test(new URL(r.url()).pathname) && r.request().method() === 'POST');
    await mes.locator('.mes_edit_done').click();
    const response = await saved;
    expect(response.ok(), `${response.status()} ${response.url()} ${await response.text()}\n${JSON.stringify({ before, request: response.request().postDataJSON() })}`).toBe(true);
    await expect.poll(async () => JSON.stringify(await readChat(device.page, rel))).toContain(text);
    const after = await readChat(device.page, rel);
    expect(after).toHaveLength(before.stored.length);
    expect(after.slice(1, 3)).toEqual(before.stored.slice(1, 3));
    expect(after[3].mes).toBe(text);
}
