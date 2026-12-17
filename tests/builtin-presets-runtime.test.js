// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, jest, test } from '@jest/globals';
import {
    BUILTIN_PRESET_IDS,
    BUILTIN_PRESET_REFS,
    CURRENT_PRESET_SENTINEL,
    clearBuiltinPresetCache,
    ensureBuiltinPresetLoaded,
} from '../public/scripts/lib/builtin-presets.js';
import {
    generateTask,
    generateTaskStream,
    resolveOpenAiStreamFlag,
} from '../public/scripts/generate-task.js';

describe('builtin preset runtime resolution in generate-task', () => {
    beforeEach(() => {
        clearBuiltinPresetCache();
    });

    afterEach(() => {
        jest.restoreAllMocks();
        clearBuiltinPresetCache();
    });

    test('resolveOpenAiStreamFlag reads stream_openai from built-in cache and honors CURRENT_PRESET_SENTINEL', async () => {
        const runtime = {
            oai_settings: { stream_openai: true },
            openai_settings: [{ stream_openai: true }],
            openai_setting_names: { 'plugin-only': 0 },
        };

        // Unhydrated built-in must not fall back to oai_settings.stream_openai (true)
        expect(resolveOpenAiStreamFlag(runtime, BUILTIN_PRESET_REFS.pluginOnly)).toBe(false);

        await ensureBuiltinPresetLoaded(BUILTIN_PRESET_REFS.pluginOnly, {
            fetchImpl: async () => ({
                ok: true,
                json: async () => ({ stream_openai: false, temperature: 1, prompts: [] }),
            }),
        });
        expect(resolveOpenAiStreamFlag(runtime, BUILTIN_PRESET_REFS.pluginOnly)).toBe(false);

        // Explicit active-main-preset sentinel reads oai_settings.stream_openai
        expect(resolveOpenAiStreamFlag(runtime, CURRENT_PRESET_SENTINEL)).toBe(true);
        expect(resolveOpenAiStreamFlag({ ...runtime, oai_settings: { stream_openai: false } }, CURRENT_PRESET_SENTINEL)).toBe(false);

        // Literal 'plugin-only' continues to resolve strictly from user openai_setting_names
        expect(resolveOpenAiStreamFlag({ ...runtime, oai_settings: { stream_openai: false } }, 'plugin-only')).toBe(true);
    });

    test('generateTask hydrates built-in preset on openai, passes ref to builder and sender, and rejects loudly on hydration failure', async () => {
        const callOrder = [];
        let seenBuilderArgs = null;
        let seenSenderOpts = null;

        const ensurePresetHydrated = jest.fn(async (apiId, name) => {
            callOrder.push(`hydrate:${apiId}:${name}`);
            return await ensureBuiltinPresetLoaded(name, {
                fetchImpl: async () => ({
                    ok: true,
                    json: async () => ({ stream_openai: false, temperature: 1, prompts: [] }),
                }),
            });
        });

        const sendOpenAIRequest = jest.fn(async (_type, _payload, _signal, opts) => {
            callOrder.push('sendOpenAIRequest');
            seenSenderOpts = opts;
            return { choices: [{ message: { content: 'done' }, finish_reason: 'stop' }] };
        });

        const result = await generateTask({
            taskMessages: [{ role: 'user', content: 'analyze' }],
            llmPresetName: BUILTIN_PRESET_REFS.pluginOnly,
            includeCharacterCard: false,
        }, {
            _injected: {
                profileResolver: () => ({ requestApi: 'openai', apiSettingsOverride: null }),
                builder: (args) => {
                    callOrder.push(`builder:${args.promptPresetName}`);
                    seenBuilderArgs = args;
                    return args.messages;
                },
                senders: {
                    ensurePresetHydrated,
                    sendOpenAIRequest,
                    getOpenAiRuntime: () => ({
                        oai_settings: { stream_openai: true },
                        openai_settings: [],
                        openai_setting_names: {},
                    }),
                },
            },
        });

        expect(result.assistantText).toBe('done');
        expect(ensurePresetHydrated).toHaveBeenCalledWith('openai', BUILTIN_PRESET_REFS.pluginOnly, { signal: undefined });
        expect(seenBuilderArgs.promptPresetName).toBe(BUILTIN_PRESET_REFS.pluginOnly);
        expect(seenBuilderArgs.envelopeOptions.promptPresetName).toBe(BUILTIN_PRESET_REFS.pluginOnly);
        expect(seenSenderOpts.llmPresetName).toBe(BUILTIN_PRESET_REFS.pluginOnly);
        expect(seenSenderOpts.allowStreamingForQuiet).toBeUndefined();
        expect(callOrder).toEqual([
            `hydrate:openai:${BUILTIN_PRESET_REFS.pluginOnly}`,
            `builder:${BUILTIN_PRESET_REFS.pluginOnly}`,
            'sendOpenAIRequest',
        ]);

        // Loud rejection when built-in hydration fails — must NOT call builder or sender
        const builderFailGuard = jest.fn(() => []);
        const senderFailGuard = jest.fn();
        await expect(generateTask({
            taskMessages: [{ role: 'user', content: 'analyze' }],
            llmPresetName: BUILTIN_PRESET_REFS.pluginOnly,
        }, {
            _injected: {
                profileResolver: () => ({ requestApi: 'openai', apiSettingsOverride: null }),
                builder: builderFailGuard,
                senders: {
                    ensurePresetHydrated: async () => {
                        throw new Error('Failed to load built-in preset "plugin-only" (/presets/plugin-only.json): HTTP 500');
                    },
                    sendOpenAIRequest: senderFailGuard,
                    getOpenAiRuntime: () => ({ oai_settings: { stream_openai: false }, openai_settings: [], openai_setting_names: {} }),
                },
            },
        })).rejects.toThrow(/plugin-only.*500/);
        expect(builderFailGuard).not.toHaveBeenCalled();
        expect(senderFailGuard).not.toHaveBeenCalled();
    });

    test('generateTask and generateTaskStream normalize CURRENT_PRESET_SENTINEL to empty string before hydration, builder, and dispatch', async () => {
        const ensurePresetHydrated = jest.fn();
        let capturedBuilderArgs = null;
        let capturedSenderOpts = null;

        await generateTask({
            taskMessages: [{ role: 'user', content: 'hello' }],
            llmPresetName: CURRENT_PRESET_SENTINEL,
        }, {
            _injected: {
                profileResolver: () => ({ requestApi: 'openai', apiSettingsOverride: null }),
                builder: (args) => {
                    capturedBuilderArgs = args;
                    return args.messages;
                },
                senders: {
                    ensurePresetHydrated,
                    sendOpenAIRequest: async (_type, _payload, _signal, opts) => {
                        capturedSenderOpts = opts;
                        return { choices: [{ message: { content: 'ok' }, finish_reason: 'stop' }] };
                    },
                    getOpenAiRuntime: () => ({ oai_settings: { stream_openai: false }, openai_settings: [], openai_setting_names: {} }),
                },
            },
        });

        expect(ensurePresetHydrated).not.toHaveBeenCalled();
        expect(capturedBuilderArgs.promptPresetName).toBe('');
        expect(capturedBuilderArgs.envelopeOptions.promptPresetName).toBe('');
        expect(capturedSenderOpts.llmPresetName).toBe('');

        let streamBuilderArgs = null;
        let streamSenderOpts = null;
        const { result } = generateTaskStream({
            taskMessages: [{ role: 'user', content: 'stream hello' }],
            llmPresetName: CURRENT_PRESET_SENTINEL,
        }, {
            _injected: {
                profileResolver: () => ({ requestApi: 'openai', apiSettingsOverride: null }),
                builder: (args) => {
                    streamBuilderArgs = args;
                    return args.messages;
                },
                senders: {
                    ensurePresetHydrated,
                    sendOpenAIRequest: async (_type, _payload, _signal, opts) => {
                        streamSenderOpts = opts;
                        return async function* () {
                            yield { text: 'ok', toolCalls: [], state: { reasoning: '', finishReason: 'stop' } };
                        };
                    },
                },
            },
        });
        await result;
        expect(ensurePresetHydrated).not.toHaveBeenCalled();
        expect(streamBuilderArgs.promptPresetName).toBe('');
        expect(streamSenderOpts.llmPresetName).toBe('');
    });

    test('generateTask clears built-in ref silently on non-openai requestApi without hydration or console.warn', async () => {
        const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        const ensurePresetHydrated = jest.fn();
        let capturedBuilderArgs = null;

        const result = await generateTask({
            taskMessages: [{ role: 'user', content: 'hi' }],
            llmPresetName: BUILTIN_PRESET_REFS.pluginOnly,
            apiPresetName: 'KoboldProfile',
        }, {
            _injected: {
                profileResolver: () => ({ requestApi: 'kobold', apiSettingsOverride: null }),
                builder: (args) => {
                    capturedBuilderArgs = args;
                    return args.messages;
                },
                rawPromptBuilder: () => 'folded',
                senders: {
                    ensurePresetHydrated,
                    getKoboldGenerationData: () => ({}),
                    getKoboldRuntime: () => ({
                        kai_settings: { preset_settings: 'Default' },
                        koboldai_settings: [{}],
                        koboldai_setting_names: { Default: 0 },
                        amount_gen: 100,
                        max_context: 2048,
                    }),
                    getGenerateUrl: () => 'http://localhost/kobold',
                    getRequestHeaders: () => ({}),
                    fetchImpl: async () => ({ ok: true, json: async () => ({ results: [{ text: 'kobold ok' }] }) }),
                },
            },
        });

        expect(result.assistantText).toBe('kobold ok');
        expect(warnSpy).not.toHaveBeenCalled();
        expect(ensurePresetHydrated).not.toHaveBeenCalled();
        expect(capturedBuilderArgs.promptPresetName).toBe('');
        expect(capturedBuilderArgs.envelopeOptions.api).toBe('kobold');
    });

    test('generateTask keeps literal user preset name "plugin-only" distinct from luker:builtin:plugin-only', async () => {
        const userBody = { stream_openai: true, temperature: 0.3 };
        const ensurePresetHydrated = jest.fn(async (apiId, name) => {
            expect(apiId).toBe('openai');
            expect(name).toBe('plugin-only');
            return userBody;
        });
        let capturedBuilderArgs = null;
        let capturedSenderOpts = null;

        const result = await generateTask({
            taskMessages: [{ role: 'user', content: 'hi' }],
            llmPresetName: 'plugin-only',
        }, {
            _injected: {
                profileResolver: () => ({ requestApi: 'openai', apiSettingsOverride: null }),
                builder: (args) => {
                    capturedBuilderArgs = args;
                    return args.messages;
                },
                senders: {
                    ensurePresetHydrated,
                    sendOpenAIRequest: async (_type, _payload, _signal, opts) => {
                        capturedSenderOpts = opts;
                        expect(opts.allowStreamingForQuiet).toBe(true);
                        return async function* () {
                            yield { text: 'user-preset-reply', toolCalls: [], state: { reasoning: '', finishReason: 'stop' } };
                        };
                    },
                    getOpenAiRuntime: () => ({
                        oai_settings: { stream_openai: false },
                        openai_settings: [userBody],
                        openai_setting_names: { 'plugin-only': 0 },
                    }),
                },
            },
        });

        expect(result.assistantText).toBe('user-preset-reply');
        expect(ensurePresetHydrated).toHaveBeenCalledTimes(1);
        expect(ensurePresetHydrated).toHaveBeenCalledWith('openai', 'plugin-only', { signal: undefined });
        expect(capturedBuilderArgs.promptPresetName).toBe('plugin-only');
        expect(capturedSenderOpts.llmPresetName).toBe('plugin-only');
    });
});
