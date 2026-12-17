// SPDX-License-Identifier: AGPL-3.0-or-later

import { registerLensSharedLocaleData } from '../../../lens-shared/locale-data.js';
import { getImageActivityStore } from '../activity.js';
import { i18n } from './i18n.js';
import { mountSdLens } from './app.js';
import { getSdSettingsStore } from '../settings-store.js';

let activeUnregisters = [];
let currentWorkspace = null;

/** The image studio workspace created by the last `initSdLens` call. */
export function getSdWorkspace() {
    return currentWorkspace;
}

// 判断图像生成或 AI 插图任一核心入口是否处于启用状态
function isSdFeatureActive(sdSettings) {
    if (!sdSettings || typeof sdSettings !== 'object') {
        return false;
    }
    return Boolean(
        sdSettings.illustration?.enabled
        || sdSettings.function_tool
        || sdSettings.interactive_mode,
    );
}

export function initSdLens({
    getContext = () => globalThis.Luker?.getContext?.(),
    imageService = null,
    getRunStore = null,
    comfyBridge = null,
    onPresetsCommitted = null,
} = {}) {
    const ctx = getContext?.();
    const { addLocaleData } = ctx || {};

    if (typeof addLocaleData === 'function') {
        registerLensSharedLocaleData(addLocaleData);
    }

    for (const unreg of activeUnregisters.splice(0)) {
        unreg?.();
    }

    // 当用户在当前会话奶人版下主动点击「在工作台中打开画室」等直达入口时，
    // 即使尚未勾选插图开关也临时放行展示；一旦任一 SD 开关由开启变为全部关闭，自动清除该放行标记防止门控黏死。
    let openedInSession = false;
    let lastFeatureActive = isSdFeatureActive(ctx?.extensionSettings?.sd);

    const resolveUiMode = () => 'advanced';

    const syncFeatureTransition = (sdSettings) => {
        const featureActive = isSdFeatureActive(sdSettings);
        if (lastFeatureActive && !featureActive && openedInSession) {
            openedInSession = false;
        }
        lastFeatureActive = featureActive;
        return featureActive;
    };

    const resolveSdEnabled = (liveCtx = null) => {
        const currentCtx = liveCtx || getContext?.();
        const sdSettings = currentCtx?.extensionSettings?.sd;
        const featureActive = syncFeatureTransition(sdSettings);
        if (featureActive || openedInSession) {
            return true;
        }
        if (resolveUiMode(currentCtx) === 'advanced') {
            return true;
        }
        return false;
    };

    const resolveRunStore = typeof getRunStore === 'function'
        ? getRunStore
        : () => {
            try {
                return getImageActivityStore();
            } catch {
                return null;
            }
        };

    const notifyIfChanged = (() => {
        let lastActive = resolveSdEnabled(ctx);
        return (force = false) => {
            const currentCtx = getContext?.();
            const nextActive = resolveSdEnabled(currentCtx);
            if (force || nextActive !== lastActive) {
                lastActive = nextActive;
            }
        };
    })();

    const markSessionOpened = ({ fromExplicitButton = false } = {}) => {
        const currentCtx = getContext?.();
        const featureActive = syncFeatureTransition(currentCtx?.extensionSettings?.sd);
        // 仅当 SD 开关均关闭、且处于奶人版（或显式点击抽屉内直达按钮）时才记录会话放行，
        // 避免高级版正常浏览工作区或开关已开启时留下黏死的 openedInSession 标记。
        if (featureActive) {
            return;
        }
        if (!fromExplicitButton && resolveUiMode(currentCtx) === 'advanced') {
            return;
        }
        if (!openedInSession) {
            openedInSession = true;
            notifyIfChanged(true);
        }
    };

    // The studio workspace: opened in a popup from the native settings.
    const workspace = {
        id: 'sd',
        get title() { return i18n('Image Generation'); },
        icon: 'image',
        order: 30,
        tone: 'sd',
        flush: true,
        isEnabled: resolveSdEnabled,
        mount(container, { app: hostApp, opts } = {}) {
            markSessionOpened();
            return mountSdLens({
                container,
                hostApp,
                opts,
                getContext,
                getRunStore: resolveRunStore,
                imageService,
            });
        },
    };
    currentWorkspace = workspace;

    return () => {
        for (const unreg of activeUnregisters.splice(0)) {
            unreg?.();
        }
    };
}
