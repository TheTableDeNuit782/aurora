// JETABLE, jamais sur master (la 5, 26 déc. 2026, Hugo #538) : ce que voient, dans le code de l'app, douze règles qui trouvent de vrais défauts
// et que notre lint ne joue pas (elles lisent les types). Le vrai eslint et ses greffons du dépôt, rien d'autre.
//   node f5-promesses.mjs <zone>   écrit <temporaire>/f5-promesses/<zone>.json
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const RACINE = process.cwd();
export const DOSSIER = path.join(
    process.env.RUNNER_TEMP || tmpdir(),
    'f5-promesses'
);
export const ZONES = {
    serveur: ['apps/electron-backend/src', 'apps/web-backend/src', 'libs/shared'],
    ecrans: ['apps/web/src', 'libs/ui', 'libs/workspace', 'libs/playlist'],
    reste: ['libs/portal', 'libs/services', 'libs/epg', 'libs/playback', 'libs/m3u-state'],
};
// dans l'ordre où elles se disent : les plus sûres d'être un défaut d'abord
const REGLES = {
    S: '@angular-eslint/no-uncalled-signals',
    L: '@angular-eslint/reactive-context-must-read-signal',
    C: '@angular-eslint/computed-must-return',
    I: '@angular-eslint/no-implicit-take-until-destroyed',
    D: '@typescript-eslint/no-array-delete',
    K: '@typescript-eslint/no-for-in-array',
    R: '@typescript-eslint/require-array-sort-compare',
    T: '@typescript-eslint/no-base-to-string',
    P: '@typescript-eslint/restrict-plus-operands',
    A: '@typescript-eslint/await-thenable',
    M: '@typescript-eslint/no-misused-promises',
    O: '@typescript-eslint/no-floating-promises',
};
const LETTRE = Object.fromEntries(Object.entries(REGLES).map(([l, r]) => [r, l]));
/** Un fichier où chaque règle a son erreur : jugé en mémoire, à la place d'un vrai fichier de la zone. */
const FAUSSES = [
    ["import { computed, effect, signal } from '@angular/core';"],
    ["import { takeUntilDestroyed } from '@angular/core/rxjs-interop';"],
    ['export async function f5Fausse(): Promise<boolean> { return true; }'],
    ['f5Fausse();', 'O'],
    ['[1].forEach(f5Fausse);', 'M'],
    ['if (f5Fausse()) { /* rien */ }', 'M'],
    ['export async function f5Attend() { await 3; }', 'A'],
    ['export const f5Objet = `${{ a: 1 }}`;', 'T'],
    ['[3, 20].sort();', 'R'],
    ['export const f5Liste = [1, 2];'],
    ['delete f5Liste[0];', 'D'],
    ['for (const k in f5Liste) f5Liste.push(Number(k));', 'K'],
    ['export const f5Somme = { a: 1 } + 1;', 'P'],
    ['const f5Signal = signal(false);'],
    ['if (f5Signal) { /* rien */ }', 'S'],
    ['export const f5Effet = () => effect(() => { f5Liste.push(1); });', 'L'],
    ['export const f5Calcul = computed(() => { f5Signal(); });', 'C'],
    ['export const f5Fin = () => takeUntilDestroyed();', 'I'],
];
/** Le serveur n'a pas Angular : ses règles n'y ont rien à voir. */
const SANS_ANGULAR = ['S', 'L', 'C', 'I'];

/** Les fonctions appelées par l'instruction, hors de leurs arguments : « charger.then ». */
export function appelees(texte) {
    const noms = [];
    let fond = 0;
    for (const m of texte.matchAll(/([\w$]+)\s*(?:<[^<>()]*>)?\s*\(|[([{]|[)\]}]/g)) {
        if (/[)\]}]$/.test(m[0])) fond--;
        else {
            if (m[1] && fond === 0) noms.push(m[1]);
            fond++;
        }
    }
    return noms.join('.') || '(sans nom)';
}

/** La fonction à qui la promesse est donnée : le dernier nom devant une parenthèse encore ouverte. */
export function receveuse(avant) {
    let fond = 0;
    for (let i = avant.length - 1; i >= 0; i--) {
        if (avant[i] === ')') fond++;
        else if (avant[i] === '(' && fond-- === 0)
            return /([\w$]+)\s*(?:<[^<>()]*>)?\s*$/.exec(avant.slice(0, i))?.[1] ?? '(sans nom)';
    }
    return '(sans nom)';
}

const charger = async (nom, cle) => {
    const m = await import(nom);
    return [m.default, m.default?.default, m].find((x) => x?.[cle]);
};

async function jouer(zone) {
    const { ESLint } = await charger('eslint', 'ESLint');
    const ts = await charger('typescript-eslint', 'parser');
    const ng = await charger('angular-eslint', 'tsPlugin');
    const eslint = new ESLint({
        cwd: RACINE,
        overrideConfigFile: true,
        allowInlineConfig: false,
        errorOnUnmatchedPattern: false,
        overrideConfig: [
            {
                ignores: [
                    '**/node_modules/**',
                    '**/dist/**',
                    '**/*.spec.ts',
                    '**/*.test.ts',
                    '**/*.d.ts',
                    '**/test-setup.ts',
                    '**/jest.config.ts',
                    '**/testing/**',
                    '**/testing.ts',
                ],
            },
            {
                files: ['**/*.ts'],
                languageOptions: {
                    parser: ts.parser,
                    parserOptions: { projectService: true, tsconfigRootDir: RACINE },
                },
                plugins: { '@typescript-eslint': ts.plugin, '@angular-eslint': ng.tsPlugin },
                rules: Object.fromEntries(Object.values(REGLES).map((r) => [r, 'error'])),
            },
        ],
    });
    const t0 = Date.now();
    const lus = await eslint.lintFiles(ZONES[zone].map((d) => `${d}/**/*.ts`));
    const s = Math.round((Date.now() - t0) / 1000);
    const rel = (f) => path.relative(RACINE, f).split(path.sep).join('/');
    const vus = [];
    const pasLus = [];
    for (const r of lus) {
        const texte = r.messages.length ? readFileSync(r.filePath, 'utf8') : '';
        const lignes = texte.split('\n');
        const place = (l, c) => lignes.slice(0, l - 1).reduce((n, x) => n + x.length + 1, 0) + c - 1;
        for (const m of r.messages) {
            const regle = LETTRE[m.ruleId];
            if (!regle) {
                pasLus.push(`${rel(r.filePath)} : ${m.message.slice(0, 160)}`);
                continue;
            }
            const de = place(m.line, m.column);
            const dit = texte.slice(de, place(m.endLine ?? m.line, m.endColumn ?? 999));
            let quoi = dit.replace(/\s+/g, ' ').slice(0, 50);
            if (regle === 'O') quoi = appelees(dit);
            if (regle === 'M') quoi = `${(m.messageId ?? '').replace('voidReturn', '')} ${receveuse(texte.slice(Math.max(0, de - 600), de))}`;
            vus.push({ f: rel(r.filePath), l: m.line, regle, quoi });
        }
    }
    const porteur = lus.find((r) => r.messages.every((m) => m.ruleId));
    const [faux] = await eslint.lintText(FAUSSES.map(([l]) => l).join('\n'), { filePath: porteur.filePath });
    const manque = FAUSSES.flatMap(([, regle], i) =>
        !regle || (zone === 'serveur' && SANS_ANGULAR.includes(regle)) || faux.messages.some((m) => m.line === i + 1 && LETTRE[m.ruleId] === regle) ? [] : [regle]
    );
    mkdirSync(DOSSIER, { recursive: true });
    writeFileSync(
        path.join(DOSSIER, `${zone}.json`),
        JSON.stringify({ zone, fichiers: lus.length, s, manque, pasLus, vus })
    );
}

/** Tout ce qui a été vu, en une suite de petits morceaux : les comptes d'abord, puis chaque chose avec ses places. */
export function morceaux(zones) {
    const l = [];
    for (const z of zones) {
        const comptes = Object.keys(REGLES).map((r) => `${r} ${z.vus.filter((x) => x.regle === r).length}`);
        l.push(`[${z.zone}] ${z.fichiers} fichiers en ${z.s} s, ${comptes.join(' ')}, fausses ${z.manque.length ? `PAS TOUTES VUES ${z.manque.join('')}` : 'VUES'}, pas lus ${z.pasLus.length}`);
    }
    for (const z of zones) for (const p of z.pasLus.slice(0, 5)) l.push(`PAS LU ${p}`);
    for (const regle of Object.keys(REGLES))
        for (const z of zones) {
            const par = new Map();
            for (const v of z.vus.filter((x) => x.regle === regle)) par.set(v.quoi, [...(par.get(v.quoi) ?? []), v]);
            if (par.size) l.push(`== ${regle} ${z.zone}`);
            // les rares d'abord : une fonction laissée partout l'est exprès, une seule fois plutôt par erreur
            for (const [quoi, vus] of [...par].sort((a, b) => a[1].length - b[1].length || a[0].localeCompare(b[0]))) {
                const parFichier = new Map();
                for (const v of vus) {
                    const f = path.posix.basename(v.f, '.ts');
                    parFichier.set(f, [...(parFichier.get(f) ?? []), v.l]);
                }
                const places = [...parFichier].map(([f, ls]) => `${f}:${ls.join(',')}`);
                const max = vus.length > 25 ? 6 : places.length;
                l.push(`${quoi} x${vus.length} ${places.slice(0, max).join(' ')}${places.length > max ? ` et ${places.length - max} fichiers` : ''}`);
            }
        }
    return l;
}

/** Les morceaux rangés dans des pages d'au plus <max> octets. */
export function pages(l, max = 3400) {
    const r = [''];
    for (const x of l) {
        const m = Buffer.byteLength(x) > max ? `${x.slice(0, max / 2)} […]` : x;
        if (Buffer.byteLength(r.at(-1)) + Buffer.byteLength(m) + 4 > max) r.push('');
        r[r.length - 1] += `${r.at(-1) ? ' ¦ ' : ''}${m}`;
    }
    return r;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await jouer(process.argv[2]);
