// JETABLE, jamais sur master (la 5, 26 déc. 2026) : f5-promesses.mjs, la zone « serveur ».
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { DOSSIER } from './f5-promesses.mjs';

const r = spawnSync(process.execPath, ['--max-old-space-size=6144', 'tools/testing/f5-promesses.mjs', 'serveur'], { encoding: 'utf8', maxBuffer: 1 << 28 });
const mot = `${r.stderr}${r.stdout}`.split('\n').filter(Boolean).slice(0, 12).join(' ¦ ').slice(0, 1500);
test(`la zone serveur est lue ${r.status === 0 ? '' : `: code ${r.status} ${r.signal ?? ''} ${mot}`}`, () => {
    assert.equal(r.status, 0);
    const z = JSON.parse(readFileSync(path.join(DOSSIER, 'serveur.json'), 'utf8'));
    assert.ok(z.fichiers > 20);
    assert.deepEqual(z.manque, []);
});
