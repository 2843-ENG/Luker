// SPDX-License-Identifier: AGPL-3.0-or-later
// Copyright (C) 2026 FunnyCups

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import {
    LUKER_PLATFORM_DIRS,
    LUKER_PLUGIN_DIRS,
    findPluginViolations,
    findReverseViolations,
} from '../../scripts/check-plugin-imports.js';

function writeFile(root, relPath, content) {
    const full = path.join(root, relPath);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
}

describe('scripts/check-plugin-imports.js', () => {
    let tmpRoot;

    beforeEach(() => {
        tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'luker-check-plugin-imports-'));
        fs.mkdirSync(path.join(tmpRoot, 'public/scripts/extensions'), { recursive: true });
    });

    afterEach(() => {
        fs.rmSync(tmpRoot, { recursive: true, force: true });
    });

    test('no plugin dirs remain; LUKER_PLATFORM_DIRS includes lens-shared and run-panel', () => {
        expect(LUKER_PLUGIN_DIRS.size).toBe(0);
        expect(LUKER_PLATFORM_DIRS.has('skills')).toBe(false);
        expect(LUKER_PLATFORM_DIRS.has('lens-shared')).toBe(true);
        expect(LUKER_PLATFORM_DIRS.has('run-panel')).toBe(true);
    });

    test('recursively flags any extension import from lens-shared and run-panel', () => {
        writeFile(
            tmpRoot,
            'public/scripts/lens-shared/nested/bad.js',
            'import { c } from \'../../extensions/shared.js\';\n',
        );
        writeFile(
            tmpRoot,
            'public/scripts/run-panel/sub/bad.js',
            'const mod = await import(\'../../extensions/regex/engine.js\');\n',
        );
        writeFile(
            tmpRoot,
            'public/script.js',
            [
                'import { getRegexedString } from \'./scripts/extensions/regex/engine.js\';',
                'import { setup } from \'./scripts/extensions/assets/main.js\';',
            ].join('\n'),
        );

        const hits = findReverseViolations(tmpRoot);

        expect(hits).toEqual([
            {
                file: 'public/scripts/lens-shared/nested/bad.js',
                line: 1,
                spec: '../../extensions/shared.js',
                target: 'public/scripts/extensions/shared.js',
            },
            {
                file: 'public/scripts/run-panel/sub/bad.js',
                line: 1,
                spec: '../../extensions/regex/engine.js',
                target: 'public/scripts/extensions/regex/engine.js',
            },
        ]);
    });

    test('real repo has zero plugin, core, and reverse violations', () => {
        const { coreViolations, pluginViolations } = findPluginViolations();
        expect([...coreViolations.entries()]).toEqual([]);
        expect([...pluginViolations.entries()]).toEqual([]);
        const hits = findReverseViolations();
        const platformHits = hits.filter(h => (
            h.file.startsWith('public/scripts/lens-shared/')
            || h.file.startsWith('public/scripts/run-panel/')
        ));
        expect(platformHits).toEqual([]);
    });
});
