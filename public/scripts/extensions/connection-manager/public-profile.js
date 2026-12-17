// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 FunnyCups (https://github.com/funnycups)

import { EMBED_MODE, RERANK_MODE } from './embed-rerank-core.js';
import {
    clampMaxRetries,
    clampPlainTextRetryAttempts,
    clampRequestTimeout,
    clampRpmLimit,
    parseProfileBoolean,
} from './profile-normalization.js';

export function isHttpUrl(raw) {
    const trimmed = String(raw ?? '').trim();
    if (!trimmed) return false;
    try {
        const parsed = new URL(trimmed);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
        return false;
    }
}

export function resolveLegacyProxyEntry(profile, proxyPresets = null) {
    const proxyUrl = String(profile?.['proxy-url'] || '').trim();
    const proxyPassword = String(profile?.['proxy-password'] || '');
    const proxyName = String(profile?.proxy || '').trim();
    const presetList = Array.isArray(proxyPresets) ? proxyPresets : null;
    const proxyPreset = proxyName && presetList
        ? presetList.find((item) => String(item?.name || '').trim() === proxyName) || null
        : null;
    if (proxyPreset) {
        const presetUrl = String(proxyPreset.url || '').trim();
        const presetPassword = String(proxyPreset.password || '');
        if (proxyName !== 'None' || (!proxyUrl && !proxyPassword)) {
            return { url: presetUrl, password: presetPassword, fromPreset: true };
        }
    }
    return { url: proxyUrl, password: proxyPassword, fromPreset: false };
}

function resolveExistingChatHttpUrl(profile, legacyProxyUrl = '') {
    const rawBaseUrl = String(profile?.['base-url'] || '').trim();
    if (isHttpUrl(rawBaseUrl)) return rawBaseUrl;
    const rawApiUrl = String(profile?.['api-url'] || '').trim();
    if (isHttpUrl(rawApiUrl)) return rawApiUrl;
    const cleanLegacy = String(legacyProxyUrl || '').trim();
    if (isHttpUrl(cleanLegacy)) return cleanLegacy;
    return '';
}

function resolveEntryMode(profile) {
    const explicit = String(profile?.mode || '').trim().toLowerCase();
    if (explicit === EMBED_MODE || explicit === RERANK_MODE || explicit === 'cc' || explicit === 'tc') {
        return explicit;
    }
    return 'chat';
}

/**
 * 序列化对外暴露的连接配置摘要（覆盖 cc / embed / rerank，绝不暴露明文 API Key、proxy-password 或 secret-id）。
 * 对 `cc` 连接只回显真正的 HTTP(S) 自定义地址（优先 `base-url`，其次 HTTP `api-url`，再其次旧 `proxy-url`），
 * 过滤掉如 `cn` / `coding` / `anonymous` 等内置端点枚举令牌。
 *
 * @param {Record<string, any>} profile
 * @param {Record<string, any> | null} [settings]
 * @param {{ resolvedMode?: string, proxyPresets?: any[] | null }} [options]
 */
export function serializePublicProfile(profile, settings = null, { resolvedMode = '', proxyPresets = null } = {}) {
    const selectedId = String(settings?.selectedProfile || '');
    const auxiliaryName = String(settings?.auxiliaryProfile || '').trim();
    const id = String(profile?.id || '');
    const name = String(profile?.name || '').trim();
    const fallbackMode = resolveEntryMode(profile);
    const mode = resolvedMode || (fallbackMode === 'chat' ? 'cc' : fallbackMode);
    const api = String(profile?.api || profile?.source || '').trim();
    const source = String(profile?.source || profile?.api || '').trim();
    const model = String(profile?.model || '').trim();
    const isChatMode = mode === 'cc' || mode === 'tc';
    const isCc = mode === 'cc';
    const legacyProxy = isChatMode ? resolveLegacyProxyEntry(profile, proxyPresets) : { url: '', password: '' };
    const apiUrl = isChatMode
        ? resolveExistingChatHttpUrl(profile, legacyProxy.url)
        : (isHttpUrl(profile?.['api-url']) ? String(profile['api-url']).trim() : '');
    const hasSecret = Boolean(
        String(profile?.['secret-id'] || '').trim()
        || String(profile?.['proxy-password'] || '').trim()
        || (isChatMode && String(legacyProxy.password || '').trim()),
    );
    return {
        id,
        name,
        mode,
        api,
        source,
        apiUrl,
        model,
        hasSecret,
        isMain: isChatMode && Boolean(id) && id === selectedId,
        isAuxiliary: isChatMode && Boolean(name) && name === auxiliaryName,
        plainTextFunctionCalling: isCc ? (parseProfileBoolean(profile?.['function-calling-plain-text']) ?? false) : false,
        plainTextErrorRetry: isCc ? (parseProfileBoolean(profile?.['function-calling-plain-text-error-retry']) ?? false) : false,
        plainTextRetryMaxAttempts: isCc ? clampPlainTextRetryAttempts(profile?.['function-calling-plain-text-error-retry-max-attempts']) : 3,
        rpmLimit: isChatMode ? clampRpmLimit(profile?.['rpm-limit']) : 0,
        maxRequestRetries: isChatMode ? clampMaxRetries(profile?.['max-request-retries']) : 0,
        requestTimeout: isChatMode ? clampRequestTimeout(profile?.['request-timeout']) : 0,
        networkProxy: isCc ? String(profile?.['network-proxy'] || '').trim() : '',
    };
}
