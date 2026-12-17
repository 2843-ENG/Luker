/**
 * @jest-environment jsdom
 */
import { render as renderCeaCpa } from '../../../public/scripts/iteration-library/simulation-review/renderers/cea-cpa.js';

const noopI18n = (k, fallback) => fallback ?? k;

function getPaths(root) {
    return Array.from(root.querySelectorAll('[data-loc-path]')).map(el => el.getAttribute('data-loc-path'));
}

test('cea-cpa renderer tags Final Output and Reasoning paths', () => {
    const root = renderCeaCpa({
        finalOutput: 'Hi there.',
        reasoning: 'thinking...',
        assembledPrompt: { systemPrompt: 'sys', messages: [{ role: 'user', content: 'hello' }] },
        worldInfoHits: [],
    }, noopI18n);
    const paths = getPaths(root);
    expect(paths).toContain('Final Output');
    expect(paths).toContain('Reasoning');
    expect(paths).toContain('Assembled Prompt \u2192 System');
    expect(paths).toContain('Assembled Prompt \u2192 User #1');
});

test('every renderer marks exactly one final-output section and collapses process wrappers', () => {
    const ceaRoot = renderCeaCpa({
        finalOutput: 'X',
        reasoning: 'thinking',
        assembledPrompt: { systemPrompt: 'sys', messages: [{ role: 'user', content: 'hi' }] },
    }, noopI18n);
    const finals = ceaRoot.querySelectorAll('[data-sim-final-output="true"]');
    expect(finals.length).toBe(1);
    expect(finals[0].getAttribute('data-collapsible')).toBeNull();
    const collapsibles = ceaRoot.querySelectorAll('[data-collapsible="true"]');
    expect(collapsibles.length).toBeGreaterThan(0);
    collapsibles.forEach(s => {
        expect(s.classList.contains('luker-sim-section--collapsed')).toBe(true);
    });
});
