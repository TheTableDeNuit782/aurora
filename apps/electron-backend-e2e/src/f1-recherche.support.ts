// THROWAWAY (window 1, 28 Dec 2026), never on master. On Hugo's PC the first
// search of a launch waits for the graphics card: 115 ms in one go without
// animations, 35 with them, before any result is drawn. Which drawing of the
// Search page asks for which program? Here the page's own pieces are copied,
// each with the look it has, then painted at rest one at a time; ANGLE writes
// the text of every program it is given (dumpShaderSource).
import { mkdirSync } from 'node:fs';
import type { APIRequestContext, CDPSession, Page } from '@playwright/test';
import sharp from 'sharp';
import {
    addXtreamPortal,
    closeElectronAppAndConfirmExit,
    defaultXtreamPassword,
    defaultXtreamUsername,
    expect,
    launchElectronApp,
    resetMockServers,
    test,
    waitForXtreamWorkspaceReady,
    xtreamMockServer,
} from './electron-test-fixtures';
import {
    CARD,
    CATEGORIES,
    court,
    neufs,
    type Programme,
    serrer,
    type TraceEvent,
} from './f8-formes-affiches.support';
import { ecrire, milieu, pause } from './f8-mesures.support';

const TOURS = 4;
const CHAMP = '#workspace-shell-search-input';
const PAGE = 'app-search-layout';
const CARTE = `${PAGE} .results-container app-content-card .content-card`;
const FACONS = [
    'telle quelle',
    'sans rond',
    'couche',
    'sans rond ni ombre',
    'sans rond, dessins au repos',
] as const;
type Facon = (typeof FACONS)[number];
const SANS_ROND = 'app-search-layout .loading-state{visibility:hidden!important}';
const SANS_OMBRE = 'app-search-layout .header{box-shadow:none!important}';
/** What each way adds to the app's own rules, and nothing else. */
const FEUILLES: Readonly<Record<Facon, string>> = {
    'telle quelle': '',
    'sans rond': SANS_ROND,
    couche: 'app-search-layout mat-spinner{will-change:transform!important}',
    'sans rond ni ombre': SANS_ROND + SANS_OMBRE,
    'sans rond, dessins au repos': SANS_ROND,
};

/** Copied at the first picture that has them: they do not stay. */
const SUR_LE_VIF: Readonly<Record<string, string>> = {
    'le rond d’attente': `${PAGE} mat-spinner`,
    'la page, sa 1re image': PAGE,
};
/** Copied once all is still. */
const AU_CALME: Readonly<Record<string, string>> = {
    'une case vide': `${PAGE} mat-checkbox:not(.mat-mdc-checkbox-checked)`,
    'une case cochée': `${PAGE} mat-checkbox.mat-mdc-checkbox-checked`,
    'l’en-tête': `${PAGE} .header`,
    'une carte': CARTE,
    'la page, ses résultats': PAGE,
};
/** From the smallest to the whole page: what a small one gives is its own. */
const ORDRE = ['l’en-tête', 'une carte'];

interface Morceau {
    readonly html: string;
    readonly place: readonly [
        left: number,
        top: number,
        large: number,
        haut: number,
    ];
}

/** A word of the account's first film: searched, it finds films. */
async function unMot(request: APIRequestContext): Promise<string> {
    const reponse = await request.get(`${xtreamMockServer}/player_api.php`, {
        params: {
            username: defaultXtreamUsername,
            password: defaultXtreamPassword,
            action: 'get_vod_streams',
        },
    });
    const [film] = (await reponse.json()) as { name: string }[];
    const mot = film.name
        .split(/\s+/)
        .find((part) => /^[\p{L}\p{N}]{4,}$/u.test(part));
    if (!mot) throw new Error('No searchable word in the mock film');
    return mot;
}

const images = new Map<string, Promise<Buffer>>();
/** Posters as his: lossy WebP, 4:2:0, 342 × 513; the others in their size. */
const servir = (page: Page) =>
    page.route(
        (url) => url.hostname === 'picsum.photos',
        async (route) => {
            const lu = new URL(route.request().url()).pathname.match(
                /\/seed\/([^/]+)\/(\d+)\/(\d+)/
            );
            if (!lu) return route.fulfill({ body: '', status: 404 });
            const [, graine, l, h] = lu;
            const debout = Number(h) > Number(l);
            const [large, haut] = debout ? [342, 513] : [Number(l), Number(h)];
            const cle = `${graine}/${large}/${haut}`;
            let faite = images.get(cle);
            if (!faite) {
                let n = 0;
                for (const c of graine) n = (n * 31 + c.charCodeAt(0)) >>> 0;
                faite = sharp(
                    Buffer.from(
                        `<svg xmlns="http://www.w3.org/2000/svg" width="${large}" height="${haut}"><rect width="100%" height="100%" fill="hsl(${n % 360},60%,40%)"/><circle cx="${n % large}" cy="40%" r="28%" fill="hsl(${(n + 180) % 360},70%,60%)"/></svg>`
                    )
                )
                    .flatten()
                    .webp({ quality: 82 })
                    .toBuffer();
                images.set(cle, faite);
            }
            return route.fulfill({
                body: await faite,
                contentType: 'image/webp',
                status: 200,
            });
        }
    );

/**
 * In the page, `__f1copie(selector)`: the first one on screen, copied with its
 * place. Every element is a plain box with the look the browser computed for
 * it, so no rule of the app is needed to draw it again in another launch.
 */
const poserLeCopieur = (page: Page) =>
    page.evaluate(() => {
        const SVG = 'http://www.w3.org/2000/svg';
        const temoins = document.createElement('div');
        temoins.style.cssText =
            'position:fixed;left:-9999px;top:0;width:0;height:0;overflow:hidden';
        document.body.append(temoins);
        const defauts = new Map<string, Map<string, string>>();
        const lire = (s: CSSStyleDeclaration) => {
            const tout = new Map<string, string>();
            for (const p of Array.from(s)) tout.set(p, s.getPropertyValue(p));
            return tout;
        };
        const defaut = (balise: string, dessin: boolean) => {
            const cle = `${dessin}/${balise}`;
            let un = defauts.get(cle);
            if (!un) {
                const temoin = dessin
                    ? document.createElementNS(SVG, balise)
                    : document.createElement(balise);
                if (!dessin) temoin.setAttribute('style', 'all:initial');
                temoins.append(temoin);
                un = lire(getComputedStyle(temoin));
                temoin.remove();
                defauts.set(cle, un);
            }
            return un;
        };
        /** Read from the parent when left out: always said. */
        const TOUJOURS = [
            'fill',
            'stroke',
            'stroke-width',
            'stroke-dasharray',
            'stroke-dashoffset',
        ];
        const style = (
            s: CSSStyleDeclaration,
            balise: string,
            dessin: boolean
        ) => {
            const nu = defaut(balise, dessin);
            let css = dessin ? '' : 'all:initial;';
            for (const [p, v] of lire(s))
                if (v !== nu.get(p) || (dessin && TOUJOURS.includes(p)))
                    css += `${p}:${v};`;
            css += 'transition:none;animation:none;';
            // What turns or fades is drawn in a layer of its own.
            if (s.animationName !== 'none') css += 'will-change:transform;';
            return css;
        };
        const copier = (e: Element): Element => {
            const dessin = e.namespaceURI === SVG;
            const balise = dessin
                ? e.localName
                : e instanceof HTMLImageElement
                  ? 'img'
                  : 'div';
            const n = dessin
                ? document.createElementNS(SVG, balise)
                : document.createElement(balise);
            if (dessin)
                for (const a of Array.from(e.attributes))
                    if (!/^(class|id|style|_ng.*)$/.test(a.name))
                        n.setAttribute(a.name, a.value);
            if (e instanceof HTMLImageElement)
                n.setAttribute('src', e.currentSrc);
            n.setAttribute(
                'style',
                style(getComputedStyle(e), balise, dessin)
            );
            const autour = (quel: '::before' | '::after') => {
                if (dessin) return;
                const s = getComputedStyle(e, quel);
                if (s.content === 'none' || s.content === 'normal') return;
                const un = document.createElement('div');
                un.setAttribute('style', style(s, 'div', false));
                un.style.removeProperty('content');
                un.textContent = /^"(.*)"$/.exec(s.content)?.[1] ?? '';
                n.append(un);
            };
            autour('::before');
            for (const d of Array.from(e.childNodes))
                if (d instanceof Element) n.append(copier(d));
                else if (d instanceof Text) n.append(d.data);
            autour('::after');
            return n;
        };
        Object.assign(globalThis, {
            __f1copie: (cible: string) => {
                for (const e of Array.from(document.querySelectorAll(cible))) {
                    const r = e.getBoundingClientRect();
                    if (r.width <= 0 || r.height <= 0 || r.top >= innerHeight)
                        continue;
                    const n = copier(e) as HTMLElement;
                    n.style.margin = '0';
                    n.style.position = 'relative';
                    n.style.inset = 'auto';
                    return {
                        html: n.outerHTML,
                        place: [r.left, r.top, r.width, r.height],
                    };
                }
                return null;
            },
        });
    });

interface AvecCopieur {
    __f1copie(cible: string): Morceau | null;
    __f1vif: Record<string, Morceau>;
}

interface Recherche {
    /** « Entrée », on the wall clock. */
    readonly depart: number;
    readonly resultat: number | null;
    /** What the way did to the wheel, read at its first picture. */
    readonly rond: string;
    readonly images: readonly number[];
}

/** As `measure-pages.cjs` does it: the word there already, then « Entrée ». */
async function chercher(
    page: Page,
    mot: string,
    vif: Readonly<Record<string, string>> = {}
): Promise<Recherche> {
    const champ = page.locator(CHAMP);
    await champ.focus();
    await champ.fill(mot);
    await pause(300);
    return page.evaluate(
        ([entree, carte, aCopier]) =>
            new Promise<Recherche>((fin, rate) => {
                const element = document.querySelector(entree);
                if (!element) return rate(new Error('no search field'));
                const voir = () =>
                    Array.from(document.querySelectorAll(carte)).some((e) => {
                        const r = e.getBoundingClientRect();
                        return (
                            r.width > 0 && r.height > 0 && r.top < innerHeight
                        );
                    });
                if (voir()) return rate(new Error('a result already there'));
                const ici = globalThis as unknown as AvecCopieur;
                ici.__f1vif = {};
                const t0 = performance.now();
                const images: number[] = [];
                let resultat: number | null = null;
                let rond = 'jamais là';
                const tour = () => {
                    const t = performance.now() - t0;
                    images.push(t);
                    if (rond === 'jamais là') {
                        const attente = document.querySelector(
                            'app-search-layout mat-spinner'
                        );
                        if (attente) {
                            const s = getComputedStyle(attente);
                            rond = `${s.visibility}, ${s.willChange}, là à ${t.toFixed(0)}`;
                        }
                    }
                    for (const [nom, cible] of Object.entries(aCopier)) {
                        if (ici.__f1vif[nom]) continue;
                        const un = ici.__f1copie(cible);
                        if (un) ici.__f1vif[nom] = un;
                    }
                    if (resultat === null && voir()) resultat = t;
                    if (t - (resultat ?? 13_800) > 1200)
                        fin({
                            depart: performance.timeOrigin + t0,
                            images,
                            resultat,
                            rond,
                        });
                    else requestAnimationFrame(tour);
                };
                element.dispatchEvent(
                    new KeyboardEvent('keydown', {
                        key: 'Enter',
                        code: 'Enter',
                        keyCode: 13,
                        bubbles: true,
                        cancelable: true,
                    })
                );
                requestAnimationFrame(tour);
                return undefined;
            }),
        [CHAMP, CARTE, vif] as const
    );
}

/** The way's own rules, on top of the app's: a sheet, which no policy stops. */
const habiller = (page: Page, css: string) =>
    page.evaluate((regles) => {
        const feuille = new CSSStyleSheet();
        feuille.replaceSync(regles);
        document.adoptedStyleSheets = [
            ...document.adoptedStyleSheets,
            feuille,
        ];
    }, css);

/** Two pictures of the same page: how many pixels differ, and by how much. */
async function comparer(un: Buffer, deux: Buffer): Promise<string> {
    const [a, b] = await Promise.all(
        [un, deux].map((image) =>
            sharp(image).removeAlpha().raw().toBuffer()
        )
    );
    let points = 0;
    let pire = 0;
    for (let n = 0; n < a.length; n += 3) {
        let ecart = 0;
        for (let c = n; c < n + 3; c++)
            ecart = Math.max(ecart, Math.abs(a[c] - b[c]));
        if (ecart) points++;
        pire = Math.max(pire, ecart);
    }
    return `${points} points changés, de ${pire} sur 255 au plus`;
}

/** Five screens and back, 1.5 s each, as the PC's probe does before it. */
async function faireLeTour(page: Page): Promise<void> {
    for (const cle of ['favorites', 'history', 'downloads', 'accounts']) {
        const onglet = page.getByTestId(`bar-tab-${cle}`);
        if (await onglet.isVisible()) await onglet.click();
        else {
            await page.getByTestId('rail-more').click();
            await page.getByTestId(`rail-more-tab-${cle}`).click();
        }
        await pause(1500);
    }
    await page.getByTestId('bar-settings').click();
    await pause(1500);
    await page.getByTestId('bar-brand').click();
    await pause(1500);
}

/**
 * A piece at its own place, as `poster-paint-ahead.ts` paints: over everything,
 * too faint to be seen. `traits`: beside six stroked concave paths, from which
 * Chromium paints the whole layer with its other painter.
 */
const peindre = (page: Page, morceau: Morceau, traits: boolean, vue = false) =>
    page.evaluate(
        async ([{ html, place }, avecTraits, visible]) => {
            const boite = document.createElement('div');
            boite.id = 'f1-boite';
            boite.style.cssText = `position:fixed;inset:0;z-index:2147483647;pointer-events:none;will-change:opacity;contain:layout paint;opacity:${visible ? 1 : 0.001}`;
            if (visible) boite.style.background = '#0b0b10';
            const cadre = document.createElement('div');
            const [left, top, large, haut] = place;
            cadre.style.cssText = `position:absolute;left:${left}px;top:${top}px;width:${large}px;height:${haut}px`;
            cadre.innerHTML = html;
            boite.append(cadre);
            if (avecTraits) {
                const NS = 'http://www.w3.org/2000/svg';
                const dessin = document.createElementNS(NS, 'svg');
                dessin.setAttribute('viewBox', '0 0 8 8');
                dessin.style.cssText =
                    'position:absolute;right:0;bottom:0;width:8px;height:8px';
                for (let n = 0; n < 6; n++) {
                    const trait = document.createElementNS(NS, 'path');
                    trait.setAttribute('d', 'M1 1H7L4 4L7 7H1');
                    trait.setAttribute('fill', 'none');
                    trait.setAttribute('stroke', '#fff');
                    dessin.append(trait);
                }
                boite.append(dessin);
            }
            await Promise.all(
                Array.from(boite.querySelectorAll('img')).map((img) =>
                    img.decode().catch(() => undefined)
                )
            );
            await new Promise((ok) => requestIdleCallback(ok));
            const image = () =>
                new Promise<number>((ok) => requestAnimationFrame(ok));
            let avant = await image();
            document.body.append(boite);
            let pire = 0;
            for (let n = 0; n < 24; n++) {
                const t = await image();
                pire = Math.max(pire, t - avant);
                avant = t;
            }
            if (!visible) boite.remove();
            return pire;
        },
        [morceau, traits, vue] as const
    );

/** The gesture with Chromium's trace around it: which painter drew, how long. */
async function tracer<T>(cdp: CDPSession, geste: () => Promise<T>) {
    const events: TraceEvent[] = [];
    const noter = ({ value }: { value: unknown[] }) => {
        for (const e of value) events.push(e as TraceEvent);
    };
    cdp.on('Tracing.dataCollected', noter);
    await cdp.send('Tracing.start', {
        transferMode: 'ReportEvents',
        traceConfig: {
            recordMode: 'recordAsMuchAsPossible',
            includedCategories: [...CATEGORIES],
        },
    });
    const rendu = await geste();
    const fini = new Promise<void>((ok) =>
        cdp.once('Tracing.tracingComplete', () => ok())
    );
    await cdp.send('Tracing.end');
    await fini;
    cdp.off('Tracing.dataCollected', noter);
    const ops = new Map<string, number>();
    let carte = 0;
    let longue = 0;
    for (const { dur, name, ph } of events) {
        if (ph !== 'X') continue;
        if (/^\w+Op$/.test(name)) ops.set(name, (ops.get(name) ?? 0) + 1);
        if (/^RasterDecoderImpl::Do(Begin|End)?RasterCHROMIUM$/.test(name)) {
            carte += (dur ?? 0) / 1000;
            longue = Math.max(longue, (dur ?? 0) / 1000);
        }
    }
    const dit =
        [...ops]
            .sort(([, a], [, b]) => b - a)
            .slice(0, 8)
            .map(([quoi, n]) => `${quoi} ${n}`)
            .join(', ') || 'rien';
    return { carte, dit, longue, rendu };
}

/** Home as he has it before he types: its posters there, the rest done. */
async function accueilAuRepos(page: Page): Promise<void> {
    await page.setViewportSize({ width: 1264, height: 681 });
    await page
        .waitForFunction(
            () =>
                Array.from(
                    document.querySelectorAll<HTMLImageElement>(
                        '.rails-page img'
                    )
                ).filter((i) => i.complete && i.naturalWidth > 0).length >= 5,
            null,
            { timeout: 15_000 }
        )
        .catch(() => undefined);
    // Films' own drawings are made at rest meanwhile.
    await pause(8000);
}

const peintre = (texte: string) =>
    /arccoord/.test(texte)
        ? ' (six tracés)'
        : /uinnerRect/.test(texte)
          ? ' (découpe)'
          : '';

export async function jouer(
    dataDir: string,
    request: APIRequestContext,
    machine: number
): Promise<void> {
    test.setTimeout(19 * 60_000);
    const depuis = Date.now();
    const calme = machine % 2 === 1;
    /** Machines 1 and 2 as the PC's probe does; 3 and 4 as he does. */
    const tourAvant = machine < 2;
    let ombre = 'pas comparée';
    await resetMockServers(request, ['xtream']);
    const mot = await unMot(request);
    const premiere = await launchElectronApp(dataDir, { args: CARD });
    await addXtreamPortal(premiere.mainWindow);
    await waitForXtreamWorkspaceReady(premiere.mainWindow);
    await closeElectronAppAndConfirmExit(premiere);

    const lancer = async (dossier?: string) => {
        const app = await launchElectronApp(dataDir, {
            args: CARD,
            env: dossier ? { ANGLE_SHADER_DUMP_PATH: dossier } : {},
        });
        await servir(app.mainWindow);
        if (calme)
            await app.mainWindow.emulateMedia({ reducedMotion: 'reduce' });
        await accueilAuRepos(app.mainWindow);
        return app;
    };

    // A launch for the copies alone: they cost time, nothing is timed here.
    const morceaux = new Map<string, Morceau>();
    const photos = await lancer();
    try {
        const page = photos.mainWindow;
        await poserLeCopieur(page);
        await chercher(page, mot, SUR_LE_VIF);
        await pause(1500);
        const lus = await page.evaluate((cibles) => {
            const ici = globalThis as unknown as AvecCopieur;
            const tous: Record<string, Morceau> = { ...ici.__f1vif };
            for (const [nom, cible] of Object.entries(cibles)) {
                const un = ici.__f1copie(cible);
                if (un) tous[nom] = un;
            }
            return tous;
        }, AU_CALME);
        for (const [nom, un] of Object.entries(lus)) morceaux.set(nom, un);
        // The copy must look as the page does, or it proves nothing.
        await page.mouse.move(1, 1);
        await page.screenshot({ path: test.info().outputPath('vraie.png') });
        // The header's shadow, black at 2 %: does anyone see it go?
        const avec = await page.screenshot();
        const temoin = await comparer(avec, await page.screenshot());
        await habiller(page, SANS_OMBRE);
        await pause(300);
        const sans = await comparer(avec, await page.screenshot());
        ombre = `${sans} ; deux images sans rien changer : ${temoin}`;
        const entiere = morceaux.get('la page, ses résultats');
        if (!entiere) throw new Error('the Search page was not copied');
        await peindre(page, entiere, false, true);
        await page.screenshot({ path: test.info().outputPath('copie.png') });
        await page.evaluate(() => document.getElementById('f1-boite')?.remove());
        const vive = morceaux.get('la page, sa 1re image');
        if (vive) {
            await peindre(page, vive, false, true);
            await page.screenshot({
                path: test.info().outputPath('copie-1re.png'),
            });
        }
    } finally {
        await closeElectronAppAndConfirmExit(photos);
    }

    const lignes: string[] = [];
    const textes = new Map<string, Programme>();
    /** Each program: in how many rounds the search asked for it, each way. */
    const demandes = new Map<string, Record<Facon, number>>();
    const heures = new Map<string, string[]>();
    /** Each program that came out at rest: from which drawing, how many rounds. */
    const sortis = new Map<string, Map<string, number>>();
    const temps = new Map<string, number[]>();
    const mettre = (cle: string, n: number) =>
        temps.set(cle, [...(temps.get(cle) ?? []), n]);
    let plusLong = 0;
    let tours = 0;
    for (let tour = 0; tour < TOURS; tour++) {
        const debutDuTour = Date.now();
        if (debutDuTour - depuis + plusLong > 17 * 60_000) break;
        for (const nom of FACONS.map(
            (_, n) => FACONS[(n + tour + machine) % FACONS.length]
        )) {
            const dossier = test
                .info()
                .outputPath(`programmes-${tour}-${FACONS.indexOf(nom)}`);
            mkdirSync(dossier, { recursive: true });
            const app = await lancer(dossier);
            const page = app.mainWindow;
            try {
                await habiller(page, FEUILLES[nom]);
                const vus = new Set<string>();
                const lire = () => {
                    const dessins = neufs(dossier, vus).filter(
                        ({ sommets, texte }) =>
                            !sommets && !texte.startsWith('GL_VERTEX_SHADER')
                    );
                    for (const un of dessins) textes.set(un.cle, un);
                    return dessins;
                };
                lignes.push(
                    `== ${nom}, tour ${tour + 1}`,
                    `l'Accueil au repos : ${lire().length} programmes`
                );
                if (tourAvant) {
                    await faireLeTour(page);
                    lignes.push(`le tour : ${lire().length} programmes`);
                }
                if (nom === 'sans rond, dessins au repos')
                    for (const quoi of ORDRE) {
                        const un = morceaux.get(quoi);
                        if (!un) {
                            if (tour === 0) lignes.push(`${quoi} : PAS VU`);
                            continue;
                        }
                        for (const traits of [false]) {
                            const pire = await peindre(page, un, traits);
                            await pause(300);
                            const dit = `${quoi}${traits ? ', à côté des six tracés' : ''}`;
                            const faits = lire();
                            for (const { cle } of faits) {
                                const d =
                                    sortis.get(cle) ??
                                    new Map<string, number>();
                                d.set(dit, (d.get(dit) ?? 0) + 1);
                                sortis.set(cle, d);
                            }
                            lignes.push(
                                `au repos, ${dit} : ${faits.map(({ cle, texte }) => `${court(cle)}${peintre(texte)}`).join(', ') || 'rien de neuf'} ; pire image ${pire.toFixed(0)} ms`
                            );
                        }
                    }
                await pause(1000);
                lire();
                const cdp = await app.electronApp.context().newCDPSession(page);
                const { carte, dit, longue, rendu } = await tracer(cdp, () =>
                    chercher(page, mot)
                );
                await pause(500);
                const { depart, images: vues, resultat, rond } = rendu;
                const faits = lire();
                for (const { cle, quand } of faits) {
                    const d = demandes.get(cle) ?? {
                        'telle quelle': 0,
                        'sans rond': 0,
                        couche: 0,
                        'sans rond ni ombre': 0,
                        'sans rond, dessins au repos': 0,
                    };
                    d[nom]++;
                    demandes.set(cle, d);
                    if (nom === 'telle quelle')
                        heures.set(cle, [
                            ...(heures.get(cle) ?? []),
                            (quand - depart).toFixed(0),
                        ]);
                }
                const jusque = resultat ?? Infinity;
                const pire = Math.max(
                    0,
                    ...vues.slice(1).map((t, n) => t - vues[n])
                );
                mettre(`le 1er résultat | ${nom}`, resultat ?? -1);
                mettre(`la plus longue image | ${nom}`, pire);
                mettre(`le temps de la carte | ${nom}`, carte);
                mettre(`sa plus longue tâche | ${nom}`, longue);
                mettre(`programmes demandés | ${nom}`, faits.length);
                mettre(
                    `dont avant le 1er résultat | ${nom}`,
                    faits.filter(({ quand }) => quand - depart <= jusque).length
                );
                lignes.push(
                    `la recherche : 1er résultat ${resultat?.toFixed(0) ?? 'JAMAIS'} ms ; le rond : ${rond} ; ${faits
                        .map(
                            ({ cle, quand, texte }) =>
                                `${court(cle)}${peintre(texte)} à ${(quand - depart).toFixed(0)}`
                        )
                        .join(', ') || 'aucun programme'} ; ${dit}`
                );
                expect(vus.size, 'ANGLE wrote its programs').toBeGreaterThan(5);
            } finally {
                await closeElectronAppAndConfirmExit(app);
            }
        }
        tours++;
        plusLong = Math.max(plusLong, Date.now() - debutDuTour);
    }

    const poids = (cle: string) => demandes.get(cle)?.['telle quelle'] ?? 0;
    const cles = [...demandes.keys()].sort((a, b) => poids(b) - poids(a));
    const resume = [
        `LA PREMIÈRE RECHERCHE, ${calme ? 'SANS' : 'AVEC'} ANIMATIONS, ${tourAvant ? 'APRÈS LE TOUR' : 'TOUT DROIT DEPUIS L’ACCUEIL'}, l'app relancée à chaque façon ; ${tours} tours sur ${TOURS}, ${Math.round(plusLong / 1000)} s le plus long ; le mot « ${mot} »`,
        `copiés : ${ORDRE.map((un) => `${un}${morceaux.has(un) ? '' : ' (PAS VU)'}`).join(', ')}`,
        `l'ombre de l'en-tête ôtée : ${ombre}`,
        'CHAQUE PROGRAMME QUE LA RECHERCHE DEMANDE, en tours : telle quelle / sans rond / couche / sans rond ni ombre / sans rond, dessins au repos ; son heure après « Entrée » (telle quelle) ; le dessin qui le sort au repos :',
        ...cles.map((cle) => {
            const d = demandes.get(cle);
            const texte = textes.get(cle)?.texte ?? '';
            const d2 = [...(sortis.get(cle) ?? [])]
                .map(([quoi, n]) => `${quoi} ${n}`)
                .join(' + ');
            return `${court(cle)}${peintre(texte)} : ${FACONS.map((f) => d?.[f] ?? 0).join(' / ')} ; ${(heures.get(cle) ?? []).join(', ') || '—'} ; ${d2 || 'AUCUN DESSIN'}`;
        }),
        'LES TEMPS (ms de cette machine), au milieu :',
        ...[...temps].map(
            ([cle, n]) =>
                `${cle} : ${milieu(n).toFixed(0)} (${n.map((x) => x.toFixed(0)).join(', ')})`
        ),
    ];
    console.log([...resume, ...lignes].join('\n'));
    await ecrire(test.info().outputPath('resume.png'), [...resume, ...lignes]);
    const dits = cles.map(
        (cle) => `### ${court(cle)}\n${serrer(textes.get(cle)?.texte ?? '')}`
    );
    console.log(dits.join('\n'));
    await ecrire(test.info().outputPath('textes.png'), dits);
}
