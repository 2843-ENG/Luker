/**
 * Skill embed export hook.
 *
 * Wires the export-side of the embed flow into Luker's existing preset
 * export event (OAI_PRESET_EXPORT_READY). The event fires from openai.js
 * with the preset body just before download; listeners can mutate the body
 * in place to attach extra fields (Luker's regex extension uses this same
 * pattern).
 *
 * UX: if the active preset has any preset-scope skills, surface a yes/no
 * confirm popup asking whether to include them. On yes, attach
 * `extensions.luker.embedded_skills_source`. The exported copy carries
 * bundled skills only on yes: any payload the stored preset kept from its
 * own import is removed first. No skills in the scope means no popup.
 *
 * Character card export asks through `confirmCharacterSkillsExport` and
 * sends `includeSkills` to `/api/characters/export`, which packs the
 * character scope into the exported copy server-side.
 */

import { attachEmbeddedSkillsSource, packAndAttachSkillsForExport, removeEmbeddedSkillsSource } from './embed-export-helper.js';
import { escapeHtml as escHtml } from '../lib/html-escape.js';

/**
 * Confirm-then-attach for preset export. Resolves to true if the user opted
 * in and the payload was attached, false otherwise. Listing failures reject so
 * callers can surface the error loudly rather than exporting silently without
 * skills.
 *
 * @param {object} opts
 * @param {object} opts.context - SillyTavern context
 * @param {object} opts.data - the preset JSON being exported (mutated in
 *   place when the user opts in). Renamed from `presetBody` to align with
 *   the `{data, presetName}` payload shape carried by
 *   OAI_PRESET_EXPORT_READY (mirrors OAI_PRESET_IMPORT_READY, openai.js:6910).
 * @param {string} opts.presetName - the real name of the preset being
 *   exported (card slot name in card-bound mode, global name otherwise).
 *   Provided by the event so the hook no longer needs to reach into
 *   `oai_settings.preset_settings_openai`, which is stale global while
 *   a card-bound ghost is selected (the root of the export identity drift).
 * @param {(s:string)=>string} [opts.t]
 * @returns {Promise<boolean>}
 */
export async function maybeAttachSkillsToPresetExport({ context, data, presetName, t = (s) => s } = {}) {
    if (!data || typeof data !== 'object') return false;
    removeEmbeddedSkillsSource(data);
    if (!context || !context.skills) return false;
    const trimmedName = String(presetName || '').trim();
    if (!trimmedName) return false;

    const targetScope = { kind: 'preset', name: trimmedName };

    // Bail early if the scope has no skills — no popup, no payload, just
    // pass through. This is the dominant case for users who don't bind
    // skills to presets.
    const list = await context.skills.list({ scope: targetScope });
    if (!Array.isArray(list) || list.length === 0) return false;

    // Ask the user. callGenericPopup returns POPUP_RESULT-shaped values;
    // we treat any truthy result as "yes". Falls back to false on missing API.
    const ok = await confirmIncludeSkills({ context, t, list, targetScope });
    if (!ok) return false;

    try {
        const payload = await packAndAttachSkillsForExport({
            context,
            targetScope,
            attachTo: data,
        });
        if (payload) {
            toast(t('Bundled ${0} skill(s) with this preset.').replace('${0}', String(list.length)), 'success');
            return true;
        }
    } catch (e) {
        // eslint-disable-next-line no-console
        console.error('[embed-export-hook] preset skills pack failed:', e);
        toast(t('Failed to bundle skills with preset: ${0}').replace('${0}', e?.message || String(e)), 'error');
    }
    return false;
}

// One confirm popup for every export path: preset and character card. Callers supply the question, an optional hint and the
// scope label shown above the skill list.
async function confirmIncludeSkillsForScope({ context, t, list, question, hint = '', scopeLabel }) {
    if (!context.callGenericPopup || !context.POPUP_TYPE) return false;
    const names = list.map(s => s?.name).filter(Boolean);
    const list_html = names.map(n => `<li>${escHtml(n)}</li>`).join('');
    const hint_html = hint
        ? `<div class="luker_skill_export_confirm_hint">${escHtml(hint)}</div>`
        : '';
    const html = `
<div class="luker_skill_export_confirm">
    <div>${escHtml(question)}</div>
    ${hint_html}
    <div class="luker_skill_export_confirm_scope"><b>${escHtml(scopeLabel)}</b></div>
    <ul class="luker_skill_export_confirm_list">${list_html}</ul>
</div>
    `;
    const result = await context.callGenericPopup(html, context.POPUP_TYPE.CONFIRM, '', {
        okButton: t('Include'),
        cancelButton: t('Skip'),
    });
    return isAffirmative(result);
}

function confirmIncludeSkills({ context, t, list, targetScope }) {
    return confirmIncludeSkillsForScope({
        context,
        t,
        list,
        question: t('Include preset-scope skills in this export?'),
        scopeLabel: t('Preset: ${0}').replace('${0}', targetScope.name),
    });
}

/**
 * Ask whether a character card export should bundle the character-scope
 * skills. Resolves false without a popup when the scope has no skills; listing
 * failures reject so the caller can surface the error loudly. The server packs
 * the skills when this resolves true.
 *
 * @param {object} opts
 * @param {object} opts.context - SillyTavern context
 * @param {string} opts.characterFile - the character's avatar file name
 * @param {(s:string)=>string} [opts.t]
 * @returns {Promise<boolean>}
 */
export async function confirmCharacterSkillsExport({ context, characterFile, t = (s) => s } = {}) {
    if (!context || !context.skills) return false;
    const trimmed = String(characterFile || '').trim();
    if (!trimmed) return false;
    const list = await context.skills.list({ scope: { kind: 'character', characterFile: trimmed } });
    if (!Array.isArray(list) || list.length === 0) return false;
    return confirmIncludeSkillsForScope({
        context,
        t,
        list,
        question: t('Include this character\'s skills in the export?'),
        scopeLabel: t('Character: ${0}').replace('${0}', context.characters?.find(character => character.avatar === trimmed)?.name || trimmed),
    });
}

function isAffirmative(result) {
    return result === 1 || result === true;
}

function toast(message, level) {
    if (typeof toastr === 'undefined') {
        // eslint-disable-next-line no-console
        console.warn('[embed-export-hook]', message);
        return;
    }
    if (level === 'error') toastr.error(String(message));
    else if (level === 'warning') toastr.warning(String(message));
    else if (level === 'success') toastr.success(String(message));
    else toastr.info(String(message));
}
