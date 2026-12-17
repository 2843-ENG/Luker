// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * Shared built-in plugin preset helpers.
 */

import {
    BUILTIN_PRESET_IDS,
    copyBuiltinPresetToLibrary as copyBuiltinPresetToLibraryCore,
} from '../lib/builtin-presets.js';
import { escapeHtml } from '../lib/html-escape.js';
export { openBuiltinPresetViewer } from './builtin-preset-viewer.js';

const defaultContext = () => globalThis.Luker?.getContext?.() ?? globalThis.lukerContext ?? null;
const i18n = (text) => defaultContext()?.translate?.(text) ?? String(text ?? '');
const i18nFormat = (key, ...values) => i18n(key).replace(/\$\{(\d+)\}/g, (_, idx) => String(values[Number(idx)] ?? ''));

export const PRESET_EXAMPLES = BUILTIN_PRESET_IDS;

export async function confirmPresetOverwrite(name, context = defaultContext()) {
    const ctx = context ?? defaultContext();
    const body = `<b>${escapeHtml(i18n('Overwrite existing preset?'))}</b><p>${i18nFormat('A preset named "${0}" already exists. Overwriting it will replace its current settings.', escapeHtml(name))}</p>`;
    const Popup = ctx?.Popup;
    const POPUP_TYPE = ctx?.POPUP_TYPE;
    const POPUP_RESULT = ctx?.POPUP_RESULT;
    if (typeof Popup === 'function' && POPUP_TYPE && POPUP_RESULT) {
        const popup = new Popup(body, POPUP_TYPE.CONFIRM, '', {
            okButton: i18n('Overwrite'),
            cancelButton: i18n('Cancel'),
        });
        return (await popup.show()) === POPUP_RESULT.AFFIRMATIVE;
    }
    if (typeof ctx?.callGenericPopup === 'function') {
        const res = await ctx.callGenericPopup(body, POPUP_TYPE?.CONFIRM ?? 2, '', {
            okButton: i18n('Overwrite'),
            cancelButton: i18n('Cancel'),
        });
        return res === (POPUP_RESULT?.AFFIRMATIVE ?? 1) || res === true;
    }
    return Boolean(globalThis.confirm?.(`${i18n('Overwrite existing preset?')}\n\n${name}`));
}

/**
 * Copy a built-in preset into the user's OpenAI preset library without switching the active preset.
 * Prompts for overwrite confirmation via Popup when `targetName` already exists unless overridden.
 *
 * @param {string} refOrId
 * @param {string} targetName
 * @param {{ context?: object, fetchImpl?: Function, confirmOverwrite?: ((name: string) => Promise<boolean>) | null }} [opts]
 * @returns {Promise<{ saved: boolean, name: string }>}
 */
export async function copyBuiltinPresetToLibrary(refOrId, targetName, {
    context = defaultContext(),
    fetchImpl = globalThis.fetch,
    confirmOverwrite = (name) => confirmPresetOverwrite(name, context),
} = {}) {
    return copyBuiltinPresetToLibraryCore(refOrId, targetName, {
        context,
        fetchImpl,
        confirmOverwrite: typeof confirmOverwrite === 'function' ? confirmOverwrite : undefined,
    });
}

