/**
 * @jest-environment jsdom
 */
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, test, expect, beforeAll, beforeEach, jest } from '@jest/globals';
import {
    BUILTIN_PRESET_IDS,
    BUILTIN_PRESET_REFS,
    clearBuiltinPresetCache,
} from '../public/scripts/lib/builtin-presets.js';

let presetExamples;

beforeAll(async () => {
    jest.unstable_mockModule('../public/scripts/popup.js', () => ({
        Popup: class {},
        POPUP_TYPE: { CONFIRM: 'confirm' },
        POPUP_RESULT: { AFFIRMATIVE: 1, CANCELLED: 0 },
    }));
    presetExamples = await import('../public/scripts/lens-shared/preset-examples.js');
});

beforeEach(() => {
    clearBuiltinPresetCache();
});

function fakeContext({ installed = false, presets = null } = {}) {
    const all = Array.isArray(presets) ? presets : (installed ? ['plugin-only'] : []);
    const manager = {
        findPreset: jest.fn((name) => (all.includes(name) ? { name } : null)),
        getAllPresets: jest.fn(() => all),
        savePreset: jest.fn(async () => {}),
    };
    return { context: { getPresetManager: () => manager }, manager };
}

describe('preset examples and built-in actions', () => {
    test('exposes only the plugin-only built-in preset', () => {
        expect(presetExamples.PRESET_EXAMPLES).toEqual(BUILTIN_PRESET_IDS);
        expect(presetExamples.PRESET_EXAMPLES).toEqual({ pluginOnly: 'plugin-only' });
        expect(presetExamples.builtinIdForMode).toBeUndefined();
        expect(presetExamples.builtinRefForMode).toBeUndefined();
    });

    test('exports openBuiltinPresetViewer from builtin-preset-viewer.js', () => {
        expect(typeof presetExamples.openBuiltinPresetViewer).toBe('function');
    });

    test('copyBuiltinPresetToLibrary saves with select: false without asking confirmation when target does not exist', async () => {
        const { context, manager } = fakeContext({ presets: ['Default'] });
        const confirmOverwrite = jest.fn(async () => true);
        const fetchImpl = jest.fn(async () => ({ ok: true, json: async () => ({ temperature: 1, prompts: [] }) }));

        const res = await presetExamples.copyBuiltinPresetToLibrary(
            BUILTIN_PRESET_REFS.pluginOnly,
            'my-plugin-only',
            { context, fetchImpl, confirmOverwrite },
        );

        expect(res).toEqual({ saved: true, name: 'my-plugin-only' });
        expect(confirmOverwrite).not.toHaveBeenCalled();
        expect(fetchImpl).toHaveBeenCalledWith('/presets/plugin-only.json', expect.any(Object));
        expect(manager.savePreset).toHaveBeenCalledWith(
            'my-plugin-only',
            expect.objectContaining({ temperature: 1, name: 'my-plugin-only' }),
            { select: false },
        );
    });

    test('copyBuiltinPresetToLibrary skips fetch and write when overwrite confirmation is declined', async () => {
        const { context, manager } = fakeContext({ presets: ['plugin-only'] });
        const confirmOverwrite = jest.fn(async () => false);
        const fetchImpl = jest.fn();

        const res = await presetExamples.copyBuiltinPresetToLibrary(
            BUILTIN_PRESET_REFS.pluginOnly,
            'plugin-only',
            { context, fetchImpl, confirmOverwrite },
        );

        expect(res).toEqual({ saved: false, name: 'plugin-only' });
        expect(confirmOverwrite).toHaveBeenCalledWith('plugin-only');
        expect(fetchImpl).not.toHaveBeenCalled();
        expect(manager.savePreset).not.toHaveBeenCalled();
    });

    test('copyBuiltinPresetToLibrary overwrites with select: false when overwrite confirmation is accepted', async () => {
        const { context, manager } = fakeContext({ presets: ['plugin-only'] });
        const confirmOverwrite = jest.fn(async () => true);
        const fetchImpl = jest.fn(async () => ({ ok: true, json: async () => ({ temperature: 0.9, prompts: [] }) }));

        const res = await presetExamples.copyBuiltinPresetToLibrary(
            BUILTIN_PRESET_IDS.pluginOnly,
            'plugin-only',
            { context, fetchImpl, confirmOverwrite },
        );

        expect(res).toEqual({ saved: true, name: 'plugin-only' });
        expect(confirmOverwrite).toHaveBeenCalledWith('plugin-only');
        expect(manager.savePreset).toHaveBeenCalledWith(
            'plugin-only',
            expect.objectContaining({ temperature: 0.9, name: 'plugin-only' }),
            { select: false },
        );
    });

    test('copyBuiltinPresetToLibrary rejects unknown built-in refs and blank target names', async () => {
        const { context } = fakeContext();
        await expect(presetExamples.copyBuiltinPresetToLibrary('luker:builtin:unknown', 'copy', { context }))
            .rejects.toThrow(/Unknown built-in preset/);
        await expect(presetExamples.copyBuiltinPresetToLibrary('../secret', 'copy', { context }))
            .rejects.toThrow(/Unknown built-in preset/);
        await expect(presetExamples.copyBuiltinPresetToLibrary(BUILTIN_PRESET_REFS.pluginOnly, '   ', { context }))
            .rejects.toThrow(/empty/i);
    });
});
