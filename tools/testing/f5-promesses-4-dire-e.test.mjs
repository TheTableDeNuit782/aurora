// JETABLE, jamais sur master (la 5, 26 déc. 2026) : la page 5 de ce que f5-promesses.mjs a vu ; elle tombe EXPRÈS, pour le dire.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { DOSSIER, ZONES, morceaux, pages } from './f5-promesses.mjs';

const la = Object.keys(ZONES).map((z) => path.join(DOSSIER, `${z}.json`)).filter((f) => existsSync(f));
const l = pages(morceaux(la.map((f) => JSON.parse(readFileSync(f, 'utf8')))));
const page = l[4];
test(page ? `page 5 sur ${l.length} ¦ ${page}` : 'rien de plus', () => {
    if (page) throw new Error('dit exprès');
});
