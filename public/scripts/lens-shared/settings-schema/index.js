// SPDX-License-Identifier: AGPL-3.0-or-later
//
// Entry point for extensions: register a settings declaration and render it
// with the native settings UI.
//
//   import { mountExtensionSettings } from '../../lens-shared/settings-schema/index.js';
//   mountExtensionSettings(SETTINGS_DEF, { host: '#extensions_settings2' });

import { renderNativeSettings } from './native.js';

export * from './core.js';
export { renderNativeSettings, openNativeHelp } from './native.js';

const getCtx = () => globalThis.Luker?.getContext?.() ?? globalThis.lukerContext ?? null;

/** @type {Map<string, { token: symbol, def: import('./core.js').SettingsDef }>} */
const mountedSettingsDefs = new Map();
const mountedDefsListeners = new Set();

function notifyMountedSettingsDefs() {
    for (const fn of [...mountedDefsListeners]) {
        try {
            fn();
        } catch (err) {
            console.error('[settings-schema] mountedSettingsDefs listener failed', err);
        }
    }
}

/**
 * Subscribes to mount/unmount changes of mounted extension settings declarations.
 * @param {() => void} listener
 * @returns {() => void}
 */
export function subscribeMountedSettingsDefs(listener) {
    if (typeof listener !== 'function') return () => {};
    mountedDefsListeners.add(listener);
    return () => {
        mountedDefsListeners.delete(listener);
    };
}

/**
 * Lists currently mounted extension settings declarations, optionally filtered
 * by a hook key on `def.hooks`.
 * @param {{ withHook?: string }} [options]
 * @returns {import('./core.js').SettingsDef[]}
 */
export function getMountedSettingsDefs({ withHook = '' } = {}) {
    const out = [];
    for (const { def } of mountedSettingsDefs.values()) {
        if (!def) continue;
        if (withHook && !def?.hooks?.[withHook]) continue;
        out.push(def);
    }
    return out;
}

/**
 * Renders `def` into the native settings drawer.
 * @param {import('./core.js').SettingsDef} def
 * @param {{ host?: HTMLElement|string, id?: string, ctx?: object }} [options]
 * @returns {{ mode: 'native'|'none', view: object|null, refresh: () => void, destroy: () => void }}
 */
export function mountExtensionSettings(def, { host = '#extensions_settings2', id = '', ctx = getCtx() } = {}) {
    const target = typeof host === 'string' ? globalThis.document?.querySelector?.(host) : host;
    let view = null;
    let mode = 'none';
    if (target) {
        view = renderNativeSettings(def, target, { id });
        if (view) mode = 'native';
    }
    const defId = typeof def?.id === 'string' ? def.id : '';
    const token = mode !== 'none' && defId ? Symbol(defId) : null;
    if (token) {
        mountedSettingsDefs.set(defId, { token, def });
        notifyMountedSettingsDefs();
    }
    return {
        mode,
        view,
        refresh() {
            view?.refresh?.();
        },
        destroy() {
            if (token && mountedSettingsDefs.get(defId)?.token === token) {
                mountedSettingsDefs.delete(defId);
                notifyMountedSettingsDefs();
            }
            view?.destroy?.();
        },
    };
}
