// The phone’s gestures, timed (window 8, 23 Dec 2026 ; 5-GESTES-F1, 5-AUTRES-ECRANS-F1, 5-FICHES-F4): the exe has none of them. A MEASURE,
// played by tools/aurora-speed/telephone-gestes.sh only; alone, it says so and plays nothing. No real account, nothing leaves the PC.
// NOT HUGO’S PHONE: these times are compared with each other (before, after, a ceiling), never with what he feels on his.
import type { APIRequestContext, CDPSession, Page } from '@playwright/test';
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './fixtures';
import { configureMockProviderBackend } from './provider-target-route';
import {
    addStalkerPortal,
    interceptStalkerRequests,
} from './stalker-portal.fixture';
import { filmsGardes, importFini } from './telephone-import.fixture';
import {
    addXtreamPortal,
    interceptXtreamRequests,
    MOCK_SERVER,
} from './xtream-series-playback.fixture';

type Resultat = Record<string, unknown> & {
    erreur?: string;
    contenu?: number | null;
};
/** Ce que gesteDansLaPage de la 1 attend : sur quoi, et l'effet attendu (vu, parti, bascule, change). */
interface Geste {
    geste: string;
    ligne: number;
    sur: string;
    defiler?: boolean;
    vu?: string;
    parti?: string;
    bascule?: string;
    change?: string;
    /** Le panneau qui glisse : quandPose dit quand il est posé, ou sorti de l'écran (« parti »). */
    panneau?: string;
    /** L'effet attendu est ailleurs (« change »), et le panneau s'en va avec. */
    panneauPart?: boolean;
}
type Etape =
    | Geste
    | { va: string; jusqua: string }
    | { pret: string }
    | { defile: string; ligne: number; vers: 'bas' | 'haut' };

const SONDE = process.env['SONDE_DOSSIER'] ?? '';
const SORTIE = process.env['SONDE_SORTIE'] ?? '';
const PASSAGES =
    SONDE && SORTIE ? Number(process.env['SONDE_PASSAGES'] ?? 1) : 0;
/** Le processeur ralenti autant de fois ; 1 : tel quel. */
const FREIN = Number(process.env['SONDE_FREIN'] ?? 4);
// eslint-disable-next-line @typescript-eslint/no-require-imports
const DANS_LA_PAGE = SONDE
    ? require(join(SONDE, 'telephone-dans-la-page.cjs'))
    : {};
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { gesteDansLaPage } = SONDE
    ? require(join(SONDE, 'measure-m3u.cjs'))
    : { gesteDansLaPage: null };

const T = (id: string) => `[data-test-id="${id}"]`;
const LANGUE = 'iptvnator:preferred-language';
const DEBOUT = { width: 390, height: 844 };
const COMPTE = { username: 'large', password: 'large' };
/** Autant de catégories que dans sa base (compter.cjs, 22 déc. 2026, 19:42), sur les 4 000 titres de chaque sorte du faux compte « large ». */
const CATEGORIES = { vod: 142, live: 369, series: 97 } as const;
const RESUME_LONG =
    'Une phrase assez longue pour dépasser les trois lignes que la fiche montre au téléphone. '
        .repeat(8)
        .trim();
const IMAGE =
    '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="450"><rect width="300" height="450" fill="#2b3a5c"/></svg>';

const COLONNE = 'app-workspace-shell-context-sidebar';
const OUVERTE = `${COLONNE}.drawer-open`;
const CATEGORIES_LUES = `${OUVERTE} .category-item`;
/** Éteinte tant que les titres ne sont pas comptés. */
const TOUTES = `${T('catalog-category-pills-all-list')}:enabled`;
const BOITE = 'app-category-management-dialog';
/** Ligne 32 (la 3) : la grille, ou ce qui la remplace ; les pastilles sous la barre, « Tout » d'abord. */
const LISTE = `app-grid-list, ${T('catalog-empty')}`;
const PASTILLE = T('catalog-category-pill');
const RESUME = '.details__description-toggle';
const CHAINES = 'app-grid-list#live-channel-tiles mat-card';

/** Un tour. Films (142 catégories) ouvre sa boîte à cocher, le Direct (369) sa page des catégories ; la fiche, son résumé ; puis l'Accueil. */
const XTREAM: Etape[] = [
    { va: T('bottom-tab-movies'), jusqua: TOUTES },
    {
        geste: 'films-boite-ouvrir',
        ligne: 12,
        sur: TOUTES,
        vu: `${BOITE} .category-item`,
    },
    {
        geste: 'films-boite-fermer',
        ligne: 12,
        sur: `${BOITE} button[mat-button]`,
        parti: BOITE,
    },
    {
        geste: 'films-pastille-choisir',
        ligne: 32,
        sur: `${PASTILLE}:not([data-category-id=""])`,
        defiler: true,
        change: LISTE,
    },
    {
        geste: 'films-pastille-tout',
        ligne: 32,
        sur: `${PASTILLE}[data-category-id=""]`,
        defiler: true,
        change: LISTE,
    },
    { defile: 'films-defiler', ligne: 13, vers: 'bas' },
    { defile: 'films-remonter', ligne: 13, vers: 'haut' },
    { va: 'app-grid-list mat-card', jusqua: RESUME },
    {
        geste: 'fiche-resume-deplier',
        ligne: 54,
        sur: RESUME,
        defiler: true,
        bascule: 'aria-expanded',
    },
    {
        geste: 'fiche-resume-replier',
        ligne: 54,
        sur: RESUME,
        defiler: true,
        bascule: 'aria-expanded',
    },
    { va: T('bottom-tab-live'), jusqua: CHAINES },
    {
        geste: 'direct-categories-ouvrir',
        ligne: 12,
        sur: T('context-drawer-toggle'),
        vu: CATEGORIES_LUES,
        panneau: COLONNE,
    },
    {
        geste: 'direct-categories-fermer',
        ligne: 12,
        sur: T('context-category-page-back'),
        parti: OUVERTE,
        panneau: COLONNE,
    },
    { defile: 'direct-defiler', ligne: 13, vers: 'bas' },
    { defile: 'direct-remonter', ligne: 13, vers: 'haut' },
    { va: T('bottom-tab-home'), jusqua: '.rails-page' },
    { defile: 'accueil-defiler', ligne: 13, vers: 'bas' },
    { defile: 'accueil-remonter', ligne: 13, vers: 'haut' },
];

/**
 * Le Direct d'un portail Stalker : au téléphone, ses catégories sont une page, comme celles d'un compte Xtream (05f8819613, 19 déc. 2026) ;
 * plus de tiroir, donc ni ✕ ni voile à toucher : le ‹ la ferme.
 */
const TIROIR: Etape[] = [
    {
        geste: 'tiroir-ouvrir',
        ligne: 12,
        sur: T('context-drawer-toggle'),
        vu: CATEGORIES_LUES,
        panneau: COLONNE,
    },
    {
        geste: 'tiroir-fermer',
        ligne: 12,
        sur: T('context-category-page-back'),
        parti: OUVERTE,
        panneau: COLONNE,
    },
];

/**
 * Copier entre appareils, une fois relié au PC par son code : l'app a déjà allumé les trois copies (C278 a, `enableSyncAfterQr`), l'une
 * après l'autre ; on attend les trois. Puis voir ce qui partirait, éteindre, rallumer : chaque tour finit comme il a commencé. Jamais
 * « importer ». « Annuler » ferme l'aperçu hors du temps : celui de l'activité restait là une fois éteint, et le 2e tour l'aurait
 * trouvé déjà ouvert.
 */
const COPIES: Etape[] = [
    { pret: T('activity-import-preview') },
    { pret: T('favorites-import-preview') },
    { pret: T('history-import-preview') },
    {
        geste: 'copie-activite-voir',
        ligne: 151,
        sur: T('activity-import-preview'),
        defiler: true,
        vu: T('activity-import-confirm'),
    },
    {
        va: `${T('activity-sync-settings')} .sync-block__line--choice button:first-child`,
        jusqua: T('activity-import-preview'),
    },
    { pret: `${T('activity-sync-enabled')} [role="switch"]` },
    {
        geste: 'copie-activite-eteindre',
        ligne: 151,
        sur: `${T('activity-sync-enabled')} [role="switch"]`,
        defiler: true,
        bascule: 'aria-checked',
    },
    { pret: `${T('activity-sync-enabled')} [role="switch"]` },
    {
        geste: 'copie-activite-allumer',
        ligne: 151,
        sur: `${T('activity-sync-enabled')} [role="switch"]`,
        defiler: true,
        bascule: 'aria-checked',
    },
    { pret: T('favorites-import-preview') },
    {
        geste: 'copie-favoris-voir',
        ligne: 151,
        sur: T('favorites-import-preview'),
        defiler: true,
        vu: T('favorites-import-confirm'),
    },
    {
        va: `${T('favorites-sync-settings')} .sync-block__line--choice button:first-child`,
        jusqua: T('favorites-import-preview'),
    },
    { pret: `${T('favorites-sync-enabled')} [role="switch"]` },
    {
        geste: 'copie-favoris-eteindre',
        ligne: 151,
        sur: `${T('favorites-sync-enabled')} [role="switch"]`,
        defiler: true,
        bascule: 'aria-checked',
    },
    { pret: `${T('favorites-sync-enabled')} [role="switch"]` },
    {
        geste: 'copie-favoris-allumer',
        ligne: 151,
        sur: `${T('favorites-sync-enabled')} [role="switch"]`,
        defiler: true,
        bascule: 'aria-checked',
    },
    { pret: T('history-import-preview') },
    {
        geste: 'copie-historique-voir',
        ligne: 151,
        sur: T('history-import-preview'),
        defiler: true,
        vu: T('history-import-confirm'),
    },
    {
        va: `${T('history-sync-settings')} .sync-block__line--choice button:first-child`,
        jusqua: T('history-import-preview'),
    },
    { pret: `${T('history-sync-enable')} [role="switch"]` },
    {
        geste: 'copie-historique-eteindre',
        ligne: 151,
        sur: `${T('history-sync-enable')} [role="switch"]`,
        defiler: true,
        bascule: 'aria-checked',
    },
    { pret: `${T('history-sync-enable')} [role="switch"]` },
    {
        geste: 'copie-historique-allumer',
        ligne: 151,
        sur: `${T('history-sync-enable')} [role="switch"]`,
        defiler: true,
        bascule: 'aria-checked',
    },
];

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const phrase = (e: unknown) =>
    String((e as Error).message ?? e)
        .split('\n')[0]
        .slice(0, 200);

/**
 * Le faux fournisseur rendu comme le sien : autant de catégories, les titres répartis dedans, un résumé long. Après interceptXtreamRequests.
 * `fois` : chaque titre autant de fois, sous un autre numéro et un autre nom.
 */
async function commeSonCompte(page: Page, fois = 1): Promise<void> {
    await page.route('**/localhost:3000/xtream**', async (route) => {
        const demande = new URL(route.request().url());
        const action = demande.searchParams.get('action') ?? '';
        const lu = /^get_(vod|live|series)(_categories|_streams|_info)?$/.exec(
            action
        );
        if (!lu || action === 'get_series_info') return route.fallback();
        const sorte = lu[1] as keyof typeof CATEGORIES;
        const combien = CATEGORIES[sorte];
        const premier = { vod: 100_000, live: 200_000, series: 300_000 }[sorte];
        const vers = new URL(`${MOCK_SERVER}/xtream`);
        demande.searchParams.forEach((valeur, cle) => {
            if (cle !== 'targetId' && cle !== 'category_id')
                vers.searchParams.set(cle, valeur);
        });
        const response = await route.fetch({ url: vers.toString() });
        const corps = await response.json();
        if (action === 'get_vod_info') {
            corps.payload.info = {
                ...corps.payload.info,
                plot: RESUME_LONG,
                description: RESUME_LONG,
            };
        } else if (lu[2] === '_categories') {
            const modele = corps.payload as Array<Record<string, unknown>>;
            corps.payload = Array.from({ length: combien }, (_, i) => ({
                ...modele[i % modele.length],
                category_id: String(premier + i),
                category_name: `${modele[i % modele.length]['category_name']} ${i + 1}`,
            }));
        } else {
            const voulue = demande.searchParams.get('category_id');
            const titres = corps.payload as Array<Record<string, unknown>>;
            const numero = sorte === 'series' ? 'series_id' : 'stream_id';
            const tous = Array.from({ length: fois }, (_, tour) =>
                tour
                    ? titres.map((titre) => ({
                          ...titre,
                          [numero]: Number(titre[numero]) + tour * 10_000_000,
                          name: `${titre['name']} ${tour + 1}`,
                      }))
                    : titres
            );
            corps.payload = ([] as typeof titres)
                .concat(...tous)
                .map((titre, i) => ({
                    ...titre,
                    category_id: String(premier + (i % combien)),
                }))
                .filter((titre) => !voulue || titre.category_id === voulue);
        }
        return route.fulfill({ response, json: corps });
    });
}

/** Des favoris et un film commencé : sans eux, l'Accueil du faux compte ne défile pas (aurora-telephone-voile.e2e.ts:72-144). */
async function semerAccueil(
    page: Page,
    request: APIRequestContext
): Promise<void> {
    const id = decodeURIComponent(
        new URL(page.url()).pathname
            .replace(/\/vod.*$/, '')
            .split('/')
            .pop() ?? ''
    );
    const acces = `username=${COMPTE.username}&password=${COMPTE.password}`;
    const liste = await (
        await request.get(
            `${MOCK_SERVER}/player_api.php?${acces}&action=get_vod_streams`
        )
    ).json();
    await page.evaluate(
        ({ id, films }) => {
            const cle = (f: { stream_id: number }) => `movie:${f.stream_id}`;
            const poser = (nom: string, valeur: unknown) =>
                localStorage.setItem(nom, JSON.stringify({ [id]: valeur }));
            poser('xtream-favorites', films.map(cle));
            poser(
                'xtream-collection-items',
                Object.fromEntries(
                    films.map((f, rang) => [
                        cle(f),
                        {
                            id: f.stream_id,
                            xtream_id: f.stream_id,
                            type: 'movie',
                            title: f.name,
                            poster_url: '/assets/icons/icon-192x192.png',
                            release_year: '2024',
                            added_at: '2026-12-01',
                            position: rang,
                            catalog_status: 'present',
                        },
                    ])
                )
            );
            poser('xtream-recent-items', [
                { id: cle(films[0]), viewedAt: '2026-12-08' },
            ]);
            poser('xtream-playback-positions', [
                {
                    contentXtreamId: films[0].stream_id,
                    contentType: 'vod',
                    positionSeconds: 1800,
                    durationSeconds: 5400,
                    playlistId: id,
                },
            ]);
        },
        {
            id,
            films: (liste as Array<{ stream_id: number; name: string }>).slice(
                0,
                24
            ),
        }
    );
}

async function enFrancais(page: Page): Promise<void> {
    await page.evaluate((cle) => localStorage.setItem(cle, 'fr'), LANGUE);
}

/** Une seule liaison par page, jamais fermée : en fermer une peut remettre le processeur à pleine vitesse pour toute la page, sans rien dire. */
const LIAISONS = new WeakMap<Page, Promise<CDPSession>>();
function liaison(page: Page): Promise<CDPSession> {
    const deja = LIAISONS.get(page);
    if (deja) return deja;
    const neuve = page.context().newCDPSession(page);
    LIAISONS.set(page, neuve);
    return neuve;
}

/** Une boucle toujours la même, dans la page (ms, la plus courte de cinq) : ce que le processeur donne vraiment. */
async function vitesse(page: Page): Promise<number> {
    return page.evaluate(() => {
        const temps: number[] = [];
        for (let tour = 0; tour < 5; tour++) {
            const t = performance.now();
            let x = 1;
            for (let i = 0; i < 5_000_000; i++) x = (x * 31 + i) % 1_000_003;
            temps.push(performance.now() - t + (x < 0 ? 1 : 0));
        }
        return Math.min(...temps);
    });
}

/** Le processeur ralenti à partir d'ici : l'import et l'arrivée, avant, vont à pleine vitesse. */
async function ralentir(page: Page, fois = FREIN): Promise<void> {
    await (
        await liaison(page)
    ).send('Emulation.setCPUThrottlingRate', { rate: fois });
    await pause(1500);
}

/**
 * En fin d'essai : le processeur est-il encore ralenti ? Sinon, des gestes ont été mesurés à pleine vitesse : le passage est à jeter.
 * La boucle sans le frein se prend ici, juste après l'autre, dans le même état de la machine ; prise à l'arrivée de la page, elle
 * comparait deux moments éloignés de plusieurs minutes (5-MESURE-TEL-FREIN-PERDU-F6).
 */
async function freinTient(
    page: Page,
    c: ReturnType<typeof carnet>,
    essai: string
): Promise<void> {
    const boucle = await vitesse(page);
    await ralentir(page, 1);
    const libre = await vitesse(page);
    const rapport = Math.round((boucle / libre) * 10) / 10;
    // La boucle ralentie, en ms : aucun code de l'app dedans, le témoin du juge (telephone-passages.cjs).
    const r: Resultat = { rapport, boucle: Math.round(boucle) };
    if (rapport < FREIN * 0.6)
        r.erreur = `le processeur n’est plus ralenti (${rapport} fois au lieu de ${FREIN} : ${Math.round(boucle)} ms freiné, ${Math.round(libre)} ms libre)`;
    await c.noter(page, `frein-${essai}`, null, 1, r);
}

/** Le geste de la 1, et le panneau qu'il fait glisser, partis ensemble. */
async function unGeste(page: Page, e: Geste): Promise<Resultat> {
    if (e.defiler) {
        await page.evaluate(
            (s) =>
                document.querySelector(s)?.scrollIntoView({ block: 'center' }),
            e.sur
        );
        await pause(700);
    }
    return page.evaluate(async (e) => {
        const sonde = (
            window as unknown as {
                __sonde: Record<string, (x: unknown) => Promise<unknown>>;
            }
        ).__sonde;
        const glisse = e.panneau
            ? sonde['quandPose']({
                  panneau: e.panneau,
                  parti: !!e.parti || !!e.panneauPart,
              })
            : null;
        const r = (await sonde['geste'](e)) as Record<string, unknown>;
        if (glisse) {
            r['pose'] = r['erreur'] ? null : await glisse;
            if (r['pose'] === null && !r['erreur'])
                r['erreur'] = 'le panneau n’a pas glissé jusqu’au bout';
        }
        return r;
    }, e) as Promise<Resultat>;
}

/** La loupe touchée, un titre collé dès que son champ est là : jusqu'au premier groupe de résultats, compté. */
async function collerAussitot(page: Page, titre: string): Promise<Resultat> {
    return page.evaluate(async (titre) => {
        const debut = performance.now();
        document.querySelector<HTMLElement>('.app-rail .search-loupe')?.click();
        let colle = false;
        while (performance.now() - debut < 60_000) {
            const champ = document.querySelector<HTMLInputElement>(
                '#workspace-shell-search-input'
            );
            if (!colle && champ?.getClientRects().length) {
                champ.value = titre;
                champ.dispatchEvent(new Event('input', { bubbles: true }));
                colle = true;
            }
            if (document.querySelector('[data-test-id="search-phone-count"]'))
                return { contenu: Math.round(performance.now() - debut) };
            await new Promise((dessinee) => requestAnimationFrame(dessinee));
        }
        return { erreur: colle ? 'rien de trouvé' : 'le champ n’est pas venu' };
    }, titre);
}

/**
 * Un vrai doigt (CDP) : quatre glissés de 600 px en 250 ms, au milieu de la page, entre la barre du haut et celle du bas ; huit pour
 * remonter. Point par point : `Input.synthesizeScrollGesture` ne fait rien descendre sur GitHub. Le doigt s'arrête avant de se lever : la
 * page ne court pas sur sa lancée.
 */
async function unDefilement(
    page: Page,
    vers: 'bas' | 'haut'
): Promise<Resultat> {
    const haut = vers === 'haut';
    const refus = await page.evaluate(
        (versLeHaut) =>
            (
                window as unknown as {
                    __sonde: { armer: (x: unknown) => string | null };
                }
            ).__sonde.armer({ versLeHaut }),
        haut
    );
    if (refus) return { erreur: refus };
    const cdp = await liaison(page);
    const doigt = (type: 'touchStart' | 'touchMove' | 'touchEnd', y?: number) =>
        cdp.send('Input.dispatchTouchEvent', {
            type,
            touchPoints: y === undefined ? [] : [{ x: DEBOUT.width / 2, y }],
        });
    const [debut, pas] = haut ? [140, 40] : [740, -40];
    for (let glisse = 0; glisse < (haut ? 8 : 4); glisse++) {
        await doigt('touchStart', debut);
        for (let n = 1; n <= 15; n++) {
            await pause(16);
            await doigt('touchMove', debut + n * pas);
        }
        await pause(80);
        await doigt('touchEnd');
        await pause(60);
    }
    await pause(500);
    return page.evaluate(() =>
        (
            window as unknown as { __finirDefilement: () => Resultat }
        ).__finirDefilement()
    );
}

/** Les tests d'un même passage : chacun écrit ses lignes, et tombe à la fin s'il lui en manque une. */
function carnet(n: number, mode: string) {
    const rates: string[] = [];
    return {
        rates,
        async noter(
            page: Page,
            geste: string,
            ligne: number | null,
            tour: number,
            r: Resultat
        ): Promise<void> {
            const { ecran: _nom, ...reste } = r;
            appendFileSync(
                join(SORTIE, 'brut.ndjson'),
                JSON.stringify({
                    passage: n,
                    mode,
                    frein: FREIN,
                    geste,
                    ligne,
                    tour,
                    ...reste,
                }) + '\n'
            );
            if (r.erreur) rates.push(`${geste}, tour ${tour} : ${r.erreur}`);
            if (n === 1 && tour === 1 && mode === 'normal') {
                await page
                    .screenshot({
                        path: join(SORTIE, 'images', `${geste}.png`),
                    })
                    .catch(() => undefined);
            }
            await pause(700);
        },
    };
}

async function jouer(
    page: Page,
    etapes: Etape[],
    c: ReturnType<typeof carnet>
): Promise<void> {
    for (const tour of [1, 2]) {
        for (const e of etapes) {
            if ('va' in e) {
                const rate = await (async () => {
                    await page.locator(e.va).first().tap({ timeout: 20_000 });
                    await page
                        .locator(e.jusqua)
                        .first()
                        .waitFor({ state: 'visible', timeout: 20_000 });
                    return null;
                })().catch(phrase);
                if (rate)
                    await c.noter(page, `aller ${e.va}`, null, tour, {
                        erreur: rate,
                    });
                await pause(1200);
            } else if ('pret' in e) {
                // Hors du temps : un bouton encore gris ne se mesure pas.
                const rate = await expect(page.locator(e.pret))
                    .toBeEnabled({ timeout: 20_000 })
                    .then(() => null, phrase);
                if (rate)
                    await c.noter(page, `aller ${e.pret}`, null, tour, {
                        erreur: rate,
                    });
            } else if ('defile' in e) {
                await c.noter(
                    page,
                    e.defile,
                    e.ligne,
                    tour,
                    await unDefilement(page, e.vers).catch((x) => ({
                        erreur: phrase(x),
                    }))
                );
            } else {
                await c.noter(
                    page,
                    e.geste,
                    e.ligne,
                    tour,
                    await unGeste(page, e).catch((x) => ({ erreur: phrase(x) }))
                );
            }
        }
    }
}

// ---------------------------------------------------------------------------
// LA 5, 1er janv. 2027 (RECHERCHE.md, V24) : tout ce qui précède vient de aurora-telephone-gestes-vitesse.e2e.ts, tel quel (faire.cjs). Ici, le
// petit lecteur déplacé au doigt pendant un film joué par Android : le « trou » de la page (phone-video-window.ts, follow) écrit à chaque image
// de trois façons, l'une après l'autre, sur les mêmes places. Aucun film : la boîte et la feuille de style sont refaites ici, mot pour mot.
// ---------------------------------------------------------------------------
import { writeFileSync } from 'node:fs';

const TOURS = Number(process.env['SONDE_TOURS'] ?? 3);

/** Dans la page : ce que coûte une image du glisser, calculée d'un trait, puis les images vraiment montrées. */
async function trouDansLaPage(): Promise<Record<string, unknown>[]> {
    const racine = document.documentElement;
    const app = document.querySelector<HTMLElement>('app-root');
    if (!app) return [{ erreur: 'pas de app-root' }];
    // phone-video-window.ts, l. 22 à 36, ce qui vaut pour le petit lecteur.
    const feuille = document.createElement('style');
    feuille.textContent = `
html[data-phone-film],
html[data-phone-film] body { background: transparent !important; }
html[data-phone-film='mini']:not([data-trou]) app-root { clip-path: var(--phone-film-hole); }
html[data-phone-film='mini'] app-root::before {
    content: '';
    position: fixed;
    inset: 0;
    z-index: -1;
    background: var(--mat-sys-surface);
}
/* Le remède essayé : la variable ne descend pas dans la page. */
@property --trou-propre { syntax: '*'; inherits: false; }
html[data-phone-film='mini'][data-trou='page'] app-root { clip-path: var(--trou-propre); }`;
    document.head.append(feuille);
    const parc = document.createElement('div');
    const boite = document.createElement('section');
    boite.style.cssText =
        'position:fixed;left:20px;top:100px;width:220px;height:124px;border-radius:14px;z-index:1000;background:#0008';
    parc.append(boite);
    document.body.append(parc);
    // holeIn, l. 45 à 57.
    const trou = () => {
        const page = app.getBoundingClientRect();
        const box = boite.getBoundingClientRect();
        const radius =
            parseFloat(getComputedStyle(boite).borderTopLeftRadius) || 0;
        const r = Math.min(radius, box.width / 2, box.height / 2);
        const across = box.width - 2 * r;
        const down = box.height - 2 * r;
        const corner = (x: number, y: number) =>
            `a${r} ${r} 0 0 1 ${x} ${y}`;
        return (
            `path(evenodd, "M-9999 -9999H99999V99999H-9999Z` +
            `M${box.left - page.left + r} ${box.top - page.top}` +
            `h${across}${corner(r, r)}v${down}${corner(-r, r)}` +
            `h${-across}${corner(-r, -r)}v${-down}${corner(r, -r)}Z")`
        );
    };
    const FACONS: Record<string, { mettre: () => void; ecrire: () => void }> = {
        racine: {
            mettre: () => racine.setAttribute('data-phone-film', 'mini'),
            ecrire: () =>
                racine.style.setProperty('--phone-film-hole', trou()),
        },
        page: {
            mettre: () => {
                racine.setAttribute('data-phone-film', 'mini');
                racine.setAttribute('data-trou', 'page');
            },
            ecrire: () => app.style.setProperty('--trou-propre', trou()),
        },
        // Le remède codé (06:27) : aucune variable, la découpe en ligne.
        directe: {
            mettre: () => {
                racine.setAttribute('data-phone-film', 'mini');
                racine.setAttribute('data-trou', 'directe');
            },
            ecrire: () => app.style.setProperty('clip-path', trou()),
        },
        sans: { mettre: () => undefined, ecrire: () => undefined },
    };
    const oter = () => {
        racine.removeAttribute('data-phone-film');
        racine.removeAttribute('data-trou');
        racine.style.removeProperty('--phone-film-hole');
        app.style.removeProperty('--trou-propre');
        app.style.removeProperty('clip-path');
    };
    const image = () => new Promise<number>((f) => requestAnimationFrame(f));
    const poser = (i: number) => {
        boite.style.left = `${20 + ((i * 7) % 130)}px`;
        boite.style.top = `${100 + ((i * 5) % 400)}px`;
    };
    const milieu = (l: number[]) =>
        [...l].sort((a, b) => a - b)[Math.floor((l.length - 1) / 2)];
    const arrondi = (n: number) => Math.round(n * 100) / 100;
    const lus: Record<string, unknown>[] = [];
    const noms = Object.keys(FACONS);
    for (let tour = 0; tour < noms.length; tour++)
        // Chaque façon passe à son tour la première.
        for (let k = 0; k < noms.length; k++) {
            const nom = noms[(tour + k) % noms.length];
            const { mettre, ecrire } = FACONS[nom];
            mettre();
            ecrire();
            await image();
            await image();
            // 1. Le calcul seul : écrire, puis remettre la page en place, tout de suite.
            const couts: number[] = [];
            for (let i = 0; i < 40; i++) {
                const t = performance.now();
                poser(i);
                ecrire();
                void getComputedStyle(app).clipPath;
                void app.getBoundingClientRect();
                couts.push(performance.now() - t);
            }
            const perce = getComputedStyle(app).clipPath.startsWith('path(');
            if (perce !== (nom !== 'sans'))
                return [{ erreur: `${nom} : le trou est-il là ? ${perce}` }];
            await image();
            // 2. Les images montrées, une place par image.
            const ecarts: number[] = [];
            let avant = await image();
            for (let i = 0; i < 90; i++) {
                poser(i);
                ecrire();
                const t = await image();
                ecarts.push(t - avant);
                avant = t;
            }
            lus.push({
                facon: nom,
                cout: arrondi(milieu(couts)),
                pire: arrondi(Math.max(...couts)),
                image: arrondi(milieu(ecarts)),
                // Le trou est-il bien là ? Sans lui, le chiffre ne dit rien.
                perce,
                longue: arrondi(Math.max(...ecarts)),
                manquees: ecarts.filter((e) => e > 25).length,
                elements: app.querySelectorAll('*').length,
            });
            oter();
            await image();
            await image();
        }
    feuille.remove();
    parc.remove();
    return lus;
}

test.use({
    serviceWorkers: 'block',
    testIdAttribute: 'data-test-id',
    viewport: DEBOUT,
    hasTouch: true,
    isMobile: true,
});

test.beforeEach(async ({ page }) => {
    mkdirSync(SORTIE, { recursive: true });
    await page.route(/^https:\/\//, (route) =>
        /picsum\.photos/.test(route.request().url())
            ? route.fulfill({ contentType: 'image/svg+xml', body: IMAGE })
            : route.abort()
    );
    await configureMockProviderBackend(page);
});

if (!SONDE || !SORTIE)
    test.skip('une mesure : f5-tel-trou.e2e.ts la lance', () => undefined);
else
    test('le trou du petit lecteur', async ({ page, request }) => {
        test.setTimeout(600_000);
        await request.post(
            `${MOCK_SERVER}/reset?username=${COMPTE.username}&password=${COMPTE.password}`
        );
        await page.goto('/');
        await interceptXtreamRequests(page);
        await commeSonCompte(page);
        await addXtreamPortal(page, COMPTE);
        await importFini(page);
        await semerAccueil(page, request);
        await enFrancais(page);
        await page.reload();
        await expect(page.locator(TOUTES)).toBeVisible({ timeout: 60_000 });
        await importFini(page);
        const temps: Record<string, unknown>[] = [];
        for (const [ecran, onglet, vu] of [
            ['accueil', T('bottom-tab-home'), '.rails-page'],
            [
                'films',
                T('bottom-tab-movies'),
                'app-grid-list:not(#live-channel-tiles) mat-card',
            ],
        ]) {
            await ralentir(page, 1);
            await page.locator(onglet).tap();
            await expect(page.locator(vu).first()).toBeVisible({
                timeout: 30_000,
            });
            // Le temps que l'app finisse ses avances.
            await pause(5000);
            await ralentir(page);
            for (let tour = 1; tour <= TOURS; tour++)
                for (const l of await page.evaluate(trouDansLaPage))
                    temps.push({
                        ...l,
                        geste: `${ecran} ${l['facon'] ?? ''}`.trim(),
                        ecran,
                        tour,
                        la: ecran,
                    });
        }
        const boucle = await vitesse(page);
        await ralentir(page, 1);
        const libre = await vitesse(page);
        writeFileSync(
            join(SORTIE, 'temps.json'),
            JSON.stringify({
                temps,
                frein: Math.round((boucle / libre) * 10) / 10,
                boucle: Math.round(boucle),
                libre: Math.round(libre),
            })
        );
        expect(temps.filter((t) => t['erreur'])).toEqual([]);
    });
