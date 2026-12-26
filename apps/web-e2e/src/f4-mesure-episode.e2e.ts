import { writeFileSync } from 'node:fs';
import { brotliCompressSync } from 'node:zlib';
import type { CDPSession, Page } from '@playwright/test';
import sharp = require('sharp');
import { expect, test } from './fixtures';
import { createPwaMockIdentity } from './pwa-mock-state';
import {
    addXtreamPortal,
    interceptXtreamRequests,
    MOCK_SERVER,
    routeEpisodeClip,
} from './xtream-series-playback.fixture';

// UNE MESURE JETABLE, jamais commitée (la 4, 26 déc. 2026) : du clic sur un
// épisode à sa vidéo demandée, l'app d'avant (toutes les lignes de la série
// bâties au clic) contre le remède ; puis ce qui occupe la page entre les deux.
const FACONS = ["l'app d'avant", 'le remède'];
const SERIES = [
    { saisons: 3, parSaison: 300 },
    { saisons: 3, parSaison: 20 },
];
const CHAUFFE = 1;
const CHACUN = 7;
const PROFILS = 3;
const METRIQUES = ['ScriptDuration', 'RecalcStyleDuration', 'LayoutDuration'];

interface Releve {
    marques: Record<string, number>;
    temps: Record<string, number>;
    longues: number[];
    lignes: number;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const milieu = (l: number[]) =>
    [...l].sort((a, b) => a - b)[Math.floor(l.length / 2)];
const deux = (n: number) => String(n).padStart(2, '0');

/** La série du faux fournisseur, à la taille voulue, ses titres comme les vrais. */
async function routeSerie(
    page: Page,
    saisons: number,
    parSaison: number
): Promise<void> {
    await page.route('**/localhost:3000/xtream**', async (route) => {
        const original = new URL(route.request().url());
        if (original.searchParams.get('action') !== 'get_series_info') {
            await route.fallback();
            return;
        }
        const mockUrl = new URL(`${MOCK_SERVER}/xtream`);
        original.searchParams.forEach((value, key) => {
            if (key !== 'targetId') mockUrl.searchParams.set(key, value);
        });
        const response = await route.fetch({ url: mockUrl.toString() });
        const body = await response.json();
        const nom = body.payload.info?.name ?? 'La série';
        const modele = (
            Object.values(body.payload.episodes)[0] as Record<string, unknown>[]
        )[0];
        let id = 900_000;
        const episodes: Record<string, unknown[]> = {};
        for (let s = 1; s <= saisons; s++)
            episodes[s] = Array.from({ length: parSaison }, (_, e) => ({
                ...modele,
                id: String(++id),
                season: s,
                episode_num: e + 1,
                container_extension: 'mp4',
                title: `FR - ${nom} - S${deux(s)}E${deux(e + 1)} - Le titre ${e + 1}`,
                info: {
                    ...(modele['info'] as Record<string, unknown>),
                    plot: `Ce que raconte l'épisode ${e + 1} de la saison ${s}, en une phrase ou deux, comme chez un vrai fournisseur.`,
                    duration: '00:45:00',
                },
            }));
        body.payload.episodes = episodes;
        await route.fulfill({ response, json: body });
    });
}

/** Dans la page : le clic, puis chaque étape de la vidéo, en ms après lui. */
function lancer({
    rang,
    facon,
}: {
    rang: number;
    facon: number;
}): Promise<Releve> {
    const g = globalThis as {
        __f4e?: number;
        __f4t?: Record<string, number>;
    };
    g.__f4e = facon;
    g.__f4t = {};
    const cibles = document.querySelectorAll<HTMLElement>(
        '[data-testid="episode-play-target"]'
    );
    // Une borne que le profil voit : une milliseconde à tourner sous ce nom.
    function f4marque() {
        const a = performance.now();
        while (performance.now() - a < 1);
    }
    return new Promise((fin, rate) => {
        const marques: Record<string, number> = {};
        const longues: number[] = [];
        const guet = new PerformanceObserver((l) =>
            l.getEntries().forEach((e) => longues.push(Math.round(e.duration)))
        );
        guet.observe({ entryTypes: ['longtask'] });
        let t0 = 0;
        const NOMS = ['loadstart', 'loadedmetadata', 'loadeddata'];
        const finir = () => {
            clearTimeout(trop);
            guet.disconnect();
            for (const n of NOMS) document.removeEventListener(n, noter, true);
        };
        const trop = setTimeout(() => {
            finir();
            rate(
                new Error(`pas d'image ; vu : ${Object.keys(marques).join()}`)
            );
        }, 15_000);
        const noter = (e: Event) => {
            if ((e.target as HTMLElement | null)?.tagName !== 'VIDEO') return;
            if (e.type in marques) return;
            marques[e.type] = performance.now() - t0;
            if (e.type === 'loadstart') f4marque();
            if (e.type === 'loadeddata')
                setTimeout(() => {
                    finir();
                    fin({
                        marques,
                        temps: { ...g.__f4t },
                        longues,
                        lignes: cibles.length,
                    });
                }, 400);
        };
        for (const n of NOMS) document.addEventListener(n, noter, true);
        f4marque();
        t0 = performance.now();
        cibles[rang].click();
        marques['clic rendu'] = performance.now() - t0;
    });
}

async function fermer(page: Page): Promise<void> {
    await page.evaluate(() => {
        [
            ...document.querySelectorAll<HTMLElement>(
                'app-portal-inline-player .player-shell__actions > button'
            ),
        ]
            .pop()
            ?.click();
    });
    await expect(page.locator('app-portal-inline-player')).toHaveCount(0, {
        timeout: 15_000,
    });
    await pause(1200);
}

async function metriques(cdp: CDPSession): Promise<Record<string, number>> {
    const { metrics } = await cdp.send('Performance.getMetrics');
    return Object.fromEntries(
        metrics
            .filter(({ name }) => METRIQUES.includes(name))
            .map(({ name, value }) => [name, value * 1000])
    );
}

/** Entre les deux bornes : les fonctions les plus chères, en ms par lancement. */
async function profil(
    cdp: CDPSession,
    faire: (i: number) => Promise<unknown>,
    apres: () => Promise<unknown>
): Promise<string[]> {
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
    const propre = new Map<string, number>();
    const total = new Map<string, number>();
    const durees: number[] = [];
    const plus = (m: Map<string, number>, k: string, ms: number) =>
        m.set(k, (m.get(k) ?? 0) + ms / PROFILS);
    for (let i = 0; i < PROFILS; i++) {
        await cdp.send('Profiler.start');
        await faire(i);
        const { profile } = await cdp.send('Profiler.stop');
        const par = new Map(profile.nodes.map((n) => [n.id, n]));
        const pere = new Map<number, number>();
        for (const n of profile.nodes)
            for (const c of n.children ?? []) pere.set(c, n.id);
        const nom = (id: number) => {
            const f = par.get(id)?.callFrame;
            return f
                ? `${f.functionName || '(sans nom)'} ${f.url.split('/').pop()?.split('?')[0] ?? ''}:${f.lineNumber + 1}`
                : '?';
        };
        // 0 avant la 1re borne, 1 dedans, 2 entre les deux, 3 après la 2e.
        let ou = 0;
        let duree = 0;
        (profile.samples ?? []).forEach((id, k) => {
            const pas = (profile.timeDeltas?.[k] ?? 0) / 1000;
            const pile: string[] = [];
            for (let j: number | undefined = id; j !== undefined; j = pere.get(j))
                pile.push(nom(j));
            const borne = pile.some((n) => n.startsWith('f4marque'));
            if (borne) ou = ou === 0 ? 1 : ou === 2 ? 3 : ou;
            else if (ou === 1) ou = 2;
            if (ou !== 2) return;
            duree += pas;
            plus(propre, pile[0], pas);
            for (const n of new Set(pile)) plus(total, n, pas);
        });
        durees.push(duree);
        await apres();
    }
    const tete = (m: Map<string, number>, n: number) =>
        [...m]
            .filter(([k]) => !k.startsWith('(root)'))
            .sort((a, b) => b[1] - a[1])
            .slice(0, n)
            .map(([k, v]) => `${v.toFixed(1).padStart(7)} ${k}`);
    return [
        `du clic à la vidéo demandée : ${durees.map((d) => d.toFixed(0)).join(', ')} ms (sous le profil)`,
        '— en propre :',
        ...tete(propre, 40),
        '— avec ce qu’elles appellent :',
        ...tete(total, 130),
    ];
}

// Un relevé en carrés gris de 8 points, quatre gris (la 7) : GitHub rend une
// image en JPEG, où un long texte ne se lit plus. Décodé par lire-carres.cjs.
const LARGE = 137;
const HAUT = 136;
const COTE = 8;
async function ecrire(chemin: string, lignes: string[]): Promise<void> {
    writeFileSync(chemin.replace(/png$/, 'txt'), lignes.join('\n'));
    const place = Math.floor((LARGE * HAUT) / 4);
    let n = lignes.length;
    let serre = brotliCompressSync(Buffer.from(lignes.join('\n')));
    while (serre.length + 2 > place) {
        n = Math.floor(n * 0.95);
        serre = brotliCompressSync(
            Buffer.from(
                [...lignes.slice(0, n), `… ${lignes.length - n} de plus`].join(
                    '\n'
                )
            )
        );
    }
    const octets = Buffer.alloc(place);
    octets.writeUInt16BE(serre.length);
    serre.copy(octets, 2);
    const large = LARGE * COTE;
    const points = Buffer.alloc(large * HAUT * COTE);
    for (let i = 0; i < LARGE * HAUT; i++) {
        const gris = ((octets[i >> 2] >> (6 - 2 * (i & 3))) & 3) * 85;
        const gauche = (i % LARGE) * COTE;
        const haut = Math.floor(i / LARGE) * COTE;
        for (let y = haut; y < haut + COTE; y++)
            points.fill(gris, y * large + gauche, y * large + gauche + COTE);
    }
    await sharp(points, {
        raw: { width: large, height: HAUT * COTE, channels: 1 },
    })
        .png()
        .toFile(chemin);
}

for (const { saisons, parSaison } of SERIES) {
    const taille = saisons * parSaison;
    test(`@aurora lancer un épisode d'une série de ${taille}, avant et après (la 4, une mesure)`, async ({
        page,
        browserName,
    }, testInfo) => {
        test.skip(browserName !== 'chromium', 'le profil est celui de Chromium');
        test.setTimeout(600_000);
        const { username, password } = createPwaMockIdentity(
            testInfo.parallelIndex
        );
        await page.goto('/');
        await interceptXtreamRequests(page);
        await routeEpisodeClip(page);
        await routeSerie(page, saisons, parSaison);
        await page.goto('/');
        await addXtreamPortal(page, { username, password });
        await page.goto(page.url().replace(/\/vod.*$/, '/series'));
        const carte = page.locator('app-grid-list mat-card').first();
        await expect(carte).toBeVisible({ timeout: 30_000 });
        await carte.click();
        await expect(
            page.locator('[data-testid="episode-play-target"]').first()
        ).toBeVisible({ timeout: 30_000 });
        // Toute la saison bâtie (12 lignes par image), la page au repos.
        await pause(6000);

        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Performance.enable');
        const par: Releve[][] = FACONS.map(() => []);
        const dessin: Record<string, number>[][] = FACONS.map(() => []);
        const rates: string[] = [];
        const lignes: string[] = [];
        const profils: string[] = [];
        try {
            for (let i = 0; i < CHAUFFE + CHACUN; i++)
                for (const v of i % 2 ? [1, 0] : [0, 1])
                    try {
                        const avant = await metriques(cdp);
                        const r = await page.evaluate(lancer, {
                            rang: (i * 2 + v) % 8,
                            facon: v,
                        });
                        const apres = await metriques(cdp);
                        if (i >= CHAUFFE) {
                            par[v].push(r);
                            dessin[v].push(
                                Object.fromEntries(
                                    METRIQUES.map((m) => [
                                        m,
                                        apres[m] - avant[m],
                                    ])
                                )
                            );
                        } else
                            lignes.push(
                                `l'échauffement, ${FACONS[v]} : demandée à ${r.marques['loadstart']?.toFixed(0)} ms, ${r.lignes} lignes sur la page`
                            );
                        await fermer(page);
                    } catch (e) {
                        rates.push(
                            `${FACONS[v]}, tour ${i} : ${String(e).slice(0, 300)}`
                        );
                    }
            const dire = (l: number[]) =>
                (l.length
                    ? `${milieu(l).toFixed(1).padStart(6)} (${Math.min(...l).toFixed(1)} à ${Math.max(...l).toFixed(1)})`
                    : '     -'
                ).padEnd(28);
            const rang = (nom: string, lire: (v: number) => number[]) =>
                lignes.push(
                    `${FACONS.map((_, v) => dire(lire(v))).join(' ')} ${nom}`
                );
            lignes.push(
                `=== UNE SÉRIE DE ${taille} (${saisons} saisons de ${parSaison}), ${par.map((x) => x.length).join(' et ')} lancements, ms : milieu, le plus court, le plus long ; ${FACONS.join(' | ')}`
            );
            for (const nom of [
                'clic rendu',
                'loadstart',
                'loadedmetadata',
                'loadeddata',
            ])
                rang(nom, (v) =>
                    par[v].flatMap(({ marques }) =>
                        nom in marques ? [marques[nom]] : []
                    )
                );
            for (const nom of new Set(
                par.flat().flatMap(({ temps }) => Object.keys(temps))
            ))
                rang(`le calcul : ${nom}`, (v) =>
                    par[v].map(({ temps }) => temps[nom] ?? 0)
                );
            rang('le plus long blocage', (v) =>
                par[v].map(({ longues }) => Math.max(0, ...longues))
            );
            for (const m of METRIQUES)
                rang(`${m}, le geste entier et 400 ms`, (v) =>
                    dessin[v].map((d) => d[m])
                );
            for (const [v, facon] of FACONS.entries())
                profils.push(
                    `=== ${facon}, une série de ${taille}`,
                    ...(await profil(
                        cdp,
                        (i) =>
                            page.evaluate(lancer, {
                                rang: (i * 2 + v) % 8,
                                facon: v,
                            }),
                        () => fermer(page)
                    ))
                );
            expect(rates).toEqual([]);
            expect(par.map((x) => x.length)).toEqual([CHACUN, CHACUN]);
        } finally {
            lignes.push(...rates.map((x) => `RATÉ : ${x}`));
            console.log([...lignes, ...profils].join('\n'));
            await ecrire(
                testInfo.outputPath(`mesures-${taille}.png`),
                lignes
            );
            await ecrire(
                testInfo.outputPath(`profil-${taille}.png`),
                profils
            );
        }
    });
}
