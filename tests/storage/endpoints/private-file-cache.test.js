import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

import { read as readCard, stripCharacterMetadata, write as writeCard } from '../../../src/character-card-parser.js';

const seedPath = fileURLToPath(new URL('../../../default/content/default_Seraphina.png', import.meta.url));

describe('character avatar metadata', () => {
    test('strips embedded card metadata from an avatar display PNG', () => {
        const seal = fs.readFileSync(seedPath);
        const card = JSON.stringify({
            spec: 'chara_card_v2',
            spec_version: '2.0',
            data: { name: 'Alice', description: 'display', extensions: {} },
        });
        const withMetadata = writeCard(seal, card);
        assert.equal(readCard(withMetadata).includes('Alice'), true);

        const display = stripCharacterMetadata(withMetadata);
        assert.throws(() => readCard(display), /No PNG metadata/);
        assert.notEqual(Buffer.compare(display, withMetadata), 0);
    });
});
