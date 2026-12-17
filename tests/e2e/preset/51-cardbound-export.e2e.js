// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 FunnyCups
//
// #51 — Card-bound preset export via visible Export button.
//
// REAL USER-GESTURE flow:
//   1. Seed a card with slot 'CardBoundExportSlot' (default, temperature=0.31)
//   2. Preseed a colliding global preset with the same name but a distinct
//      body (temperature=0.99). Asserts export does not silently substitute
//      the global body for the card slot body.
//   3. Load Luker → select the card → ghost auto-apply.
//   4. Open AI Response Configuration drawer → click #export_button (real
//      visible gesture) → capture the Playwright download event.
//   5. Assert:
//      (a) download.suggestedFilename() === 'CardBoundExportSlot.json'
//          (slot name, not stale global name).
//      (b) exported.temperature === SLOT_TEMPERATURE (0.31, not the
//          global collision 0.99).
//      (c) The global colliding preset file on disk was not touched
//          (mtime unchanged, body unchanged) — export must not write.

import { test, expect } from '../../harness/playwright.js';
import fs from 'node:fs';
import path from 'node:path';
import { startServer } from '../../harness/server.js';
import { startMockLLM } from '../_lib/mockLLM.js';
import { bootstrapCustomBackend, appendConnectionProfile, markOnboarded } from '../_lib/fixtures.js';
import { awaitMainUI, selectCharacterByName } from '../_lib/page.js';
import { normalizeIterStudioSettings, openAiResponseConfigDrawer } from './_helpers.js';
import { writeEmbeddedCharacter, disableTagImportPopup } from '../character/_helpers.js';

let server, mock;

const CARD_NAME = 'Export Test Card';
const CARD_AVATAR = 'export-test-card.png';
const SLOT_NAME = 'CardBoundExportSlot';
const SLOT_TEMPERATURE = 0.31;
const GLOBAL_COLLIDING_TEMPERATURE = 0.99;
/**
 * Click the visible Export button and return the captured Playwright download.
 */
async function exportSelectedPreset(page) {
    await openAiResponseConfigDrawer(page);
    const dl = page.waitForEvent('download', { timeout: 30_000 });
    await page.locator('#export_oai_preset').click();
    return dl;
}

test.beforeAll(async ({ workerResources }, testInfo) => {
    const scope = await workerResources.scenario(testInfo.file);
    mock = await startMockLLM({});
    server = await startServer({ scope,
        batchKey: 'preset',
        scenarioId: 'cardbound-export',
        extraConfig: { storage: { mode: 'fs' } },
    });
    markOnboarded({ dataRoot: server.dataRoot });
    bootstrapCustomBackend({ dataRoot: server.dataRoot, baseURL: mock.baseURL });
    appendConnectionProfile({ dataRoot: server.dataRoot, baseURL: mock.baseURL });
    disableTagImportPopup({ dataRoot: server.dataRoot });

    // Preseed the colliding global preset with a distinct body — asserts
    // assertion (b)/(d) that export doesn't pick up global body and doesn't
    // rewrite the global file.
    const globalPresetPath = path.join(
        server.dataRoot, 'default-user/OpenAI Settings', `${SLOT_NAME}.json`,
    );
    fs.mkdirSync(path.dirname(globalPresetPath), { recursive: true });
    fs.writeFileSync(globalPresetPath, JSON.stringify({
        temperature: GLOBAL_COLLIDING_TEMPERATURE,
        chat_completion_source: 'openai',
    }, null, 4));

    writeEmbeddedCharacter({
        dataRoot: server.dataRoot,
        avatarFile: CARD_AVATAR,
        overrides: {
            name: CARD_NAME,
            extensions: {
                luker: {
                    chat_completion_preset: {
                        presets: [
                            { name: SLOT_NAME, preset: { temperature: SLOT_TEMPERATURE, chat_completion_source: 'openai' } },
                        ],
                        defaultPresetName: SLOT_NAME,
                    },
                },
            },
        },
    });
    normalizeIterStudioSettings(server.dataRoot);
});

test.afterAll(async () => {

    await mock?.stop();
});

test.describe('#51 — card-bound preset export uses slot body + slot name', () => {
    test('filename = slot name; body = slot body; global collider untouched', async ({ page }, testInfo) => {
        test.setTimeout(180_000);
        await awaitMainUI(page, server.baseURL);

        await selectCharacterByName(page, CARD_NAME);

        // Wait for ghost auto-apply — the card-bound slot must be the
        // selected option in #settings_preset_openai. Use DOM state (public
        // signal) rather than the __characterBoundPresetState test hook.
        await page.waitForFunction(() => {
            const sel = document.querySelector('#settings_preset_openai');
            const opt = sel?.querySelector('option[data-luker-char-bound="1"]');
            return Boolean(opt) && String(sel.value) === String(opt.value);
        }, { timeout: 15_000 });

        const globalPresetPath = path.join(
            server.dataRoot, 'default-user/OpenAI Settings', `${SLOT_NAME}.json`,
        );
        const mtimeBefore = fs.statSync(globalPresetPath).mtimeMs;

        // Trigger export.
        const dl = await exportSelectedPreset(page);

        // (a) filename = slot name.
        expect(dl.suggestedFilename()).toBe(`${SLOT_NAME}.json`);

        const downloadPath = testInfo.outputPath('51-export.json');
        await dl.saveAs(downloadPath);
        const exported = JSON.parse(fs.readFileSync(downloadPath, 'utf8'));

        // (b) body === card slot body. The card slot only carries
        // temperature + chat_completion_source; the export path may sync
        // additional fields back onto the slot before serialization, so we
        // pin the specific slot field rather than canonicalJson.
        expect(exported.temperature).toBe(SLOT_TEMPERATURE);
        expect(exported.temperature).not.toBe(GLOBAL_COLLIDING_TEMPERATURE);

        // (c) colliding global preset file untouched (no mtime change,
        // still has the global body).
        const mtimeAfter = fs.statSync(globalPresetPath).mtimeMs;
        expect(mtimeAfter).toBe(mtimeBefore);
        const globalBodyAfter = JSON.parse(fs.readFileSync(globalPresetPath, 'utf8'));
        expect(globalBodyAfter.temperature).toBe(GLOBAL_COLLIDING_TEMPERATURE);
    });
});
