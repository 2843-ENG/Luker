// SPDX-License-Identifier: AGPL-3.0-or-later

import { extension_settings } from '../../../extensions.js';
import { saveSettingsDebounced } from '../../../script.js';

const STATE_KEY = 'localState';

function getStateRoot() {
    const sd = extension_settings.sd && typeof extension_settings.sd === 'object' && !Array.isArray(extension_settings.sd)
        ? extension_settings.sd
        : (extension_settings.sd = {});
    const root = sd[STATE_KEY];
    if (root && typeof root === 'object' && !Array.isArray(root)) {
        return root;
    }
    sd[STATE_KEY] = {};
    return sd[STATE_KEY];
}

export async function getLocalGlobalState(namespace) {
    const value = getStateRoot()[namespace];
    return { ok: true, state: value && typeof value === 'object' && !Array.isArray(value) ? structuredClone(value) : null };
}

export async function updateLocalGlobalState(namespace, updater, _options = {}) {
    const root = getStateRoot();
    const rawCurrent = root[namespace];
    const current = rawCurrent && typeof rawCurrent === 'object' && !Array.isArray(rawCurrent)
        ? structuredClone(rawCurrent)
        : {};
    const next = await updater(current);
    if (next === null || next === undefined) {
        return { ok: true, state: current, updated: false };
    }
    if (typeof next !== 'object' || Array.isArray(next)) {
        return { ok: false, state: current, reason: 'validation_args', hint: 'state must be an object' };
    }
    root[namespace] = structuredClone(next);
    saveSettingsDebounced();
    return { ok: true, state: structuredClone(next), updated: true };
}
