import type { Locator, Page } from '@playwright/test';
import {
    addXtreamPortal,
    closeElectronApp,
    expect,
    launchElectronApp,
    openSettings,
    openSettingsSection,
    resetMockServers,
    saveSettings,
    test,
    waitForXtreamWorkspaceReady,
} from './electron-test-fixtures';

// ---------------------------------------------------------------------------
// C61 2 B (Hugo, 18 Nov 2026 at 12:55: « C61 1 B /2 B /3 A »): the old
// toolbar's four cover sizes (`films.md` § 1, § 2.2 point 6, § 5.4) — a pill
// 2px inside, 25px buttons each drawing a little cover (8 × 5 to 16 × 11),
// hidden in the list view. It sets IPTVnator's cover-size setting, the one
// Settings shows, with the old « très petites » (112px cards) added.
// ---------------------------------------------------------------------------

async function box(locator: Locator) {
    const found = await locator.boundingBox();
    expect(found).not.toBeNull();
    return found as NonNullable<typeof found>;
}

const railWidth = (page: Page) =>
    page.evaluate(() =>
        getComputedStyle(document.documentElement)
            .getPropertyValue('--cover-rail-width')
            .trim()
    );

/**
 * C123 2: the title at the top — the first card whose bottom passes under
 * the bar and the header (the grid's `scroll-padding-top` and the cards'
 * `scroll-margin-top`, where focus scrolling stops a card) —; the kept
 * card: in that card's row (fewer columns move it along its row), its top
 * on that line (±2px, and its px from it), wholly in sight under the
 * sticky header; and whether that line is the header's real bottom (a fixed
 * 72px left the top row's first pixels under a header grown a row).
 */
const titleAtTop = (grid: Locator, kept: string | undefined) =>
    grid.evaluate((host, keptKey) => {
        const cards = [
            ...host.querySelectorAll<HTMLElement>(
                ':scope > .grid-list__grid > mat-card'
            ),
        ];
        // The bar (the grid's padding), then the header (each card's margin,
        // 4-FILMS-TAB-EN-TETE-SAUTE-F4).
        const margin = cards[0]
            ? Number.parseFloat(getComputedStyle(cards[0]).scrollMarginTop) || 0
            : 0;
        const line =
            host.getBoundingClientRect().top +
            host.clientTop +
            (Number.parseFloat(getComputedStyle(host).scrollPaddingTop) || 0) +
            margin;
        const first = cards.find(
            (candidate) => candidate.getBoundingClientRect().bottom > line + 1
        );
        const card = cards.find(
            (candidate) => candidate.dataset['catalogFocusKey'] === keptKey
        );
        const header = host
            .querySelector('.catalog-showcase-header')
            ?.getBoundingClientRect();
        const top = card?.getBoundingClientRect().top ?? Number.NaN;
        const firstTop = first?.getBoundingClientRect().top ?? Number.NaN;
        return {
            key: first?.dataset['catalogFocusKey'] ?? null,
            inTopRow: Math.abs(top - firstTop) < 8,
            onLine: Math.abs(top - line) <= 2,
            top,
            fromLine: top - line,
            inSight: !header || top >= header.bottom - 1,
            lineUnderHeader: !header || Math.abs(line - header.bottom) <= 1,
        };
    }, kept);

const frames = (page: Page) =>
    page.evaluate(
        () =>
            new Promise<void>((done) =>
                requestAnimationFrame(() => requestAnimationFrame(() => done()))
            )
    );

const coverSizeOnPage = (page: Page) =>
    page.evaluate(() => document.documentElement.dataset['coverSize']);

/**
 * 150 cards in Films: 50 first, 50 more near the end, so the smallest covers
 * still scroll far enough to bring the title back, and a 4th row stands under
 * the header with the page still scrolling past it.
 */
async function load150Cards(grid: Locator): Promise<void> {
    await expect(grid.locator('mat-card').first()).toBeVisible({
        timeout: 30_000,
    });
    // By its height: only the rows near the screen are in the page
    // (5-FICHE-QUITTEE-LISTE-REVIENT-F3).
    await expect
        .poll(
            () =>
                grid.evaluate((host, selector) => {
                    host.scrollTo({ top: host.scrollHeight });
                    const tops = [
                        ...host.querySelectorAll<HTMLElement>(selector),
                    ].map((card) => card.getBoundingClientRect().top);
                    const columns = tops.filter(
                        (top) => Math.abs(top - tops[0]) < 8
                    ).length;
                    const height =
                        host.querySelector(':scope > .grid-list__grid')
                            ?.clientHeight ?? 0;
                    // Its rows, rounded: some are a line of title lower.
                    return (
                        Math.round(height / (tops[columns] - tops[0])) * columns
                    );
                }, CARDS),
            { timeout: 30_000 }
        )
        .toBeGreaterThanOrEqual(150);
}

/**
 * The first card of that row, 40px of it hidden under the header, its
 * title still the one at the top: its key and the row's columns. Reached as
 * a hand does, near it first: the rows above are drawn there, their guessed
 * height gone, before the place is read. With `untilScrollEnd`, once that
 * scroll has ended — where the page notes the title at its top
 * (4-12-RETOUR-REGLAGES-F4) —, or 5s without it.
 */
const halfHideRow = (grid: Locator, row: number, untilScrollEnd = false) =>
    grid.evaluate(
        async (host, { rowsAbove, waitForEnd }) => {
            const drawn = () => [
                ...host.querySelectorAll<HTMLElement>(
                    ':scope > .grid-list__grid > mat-card'
                ),
            ];
            const twoFrames = () =>
                new Promise((done) =>
                    requestAnimationFrame(() => requestAnimationFrame(done))
                );
            // From the first title down, their keys in order: only the rows
            // near the screen are in the page.
            host.scrollTo({ top: 0, behavior: 'instant' });
            await twoFrames();
            const cards = drawn();
            // The bar (the grid's padding), then the header (each card's
            // margin, 4-FILMS-TAB-EN-TETE-SAUTE-F4).
            const line =
                host.getBoundingClientRect().top +
                host.clientTop +
                (Number.parseFloat(getComputedStyle(host).scrollPaddingTop) ||
                    0) +
                (Number.parseFloat(
                    getComputedStyle(cards[0]).scrollMarginTop
                ) || 0);
            const firstTop = cards[0].getBoundingClientRect().top;
            const columns = cards.filter(
                (card) =>
                    Math.abs(card.getBoundingClientRect().top - firstTop) < 1
            ).length;
            const keys: (string | undefined)[] = [];
            const wanted = rowsAbove * columns;
            for (let known = -1; keys.length <= wanted;) {
                for (const { dataset } of drawn()) {
                    const key = dataset['catalogFocusKey'];
                    if (!keys.includes(key)) keys.push(key);
                }
                if (keys.length === known) break;
                known = keys.length;
                if (known > wanted) break;
                host.scrollTop += host.clientHeight / 2;
                await twoFrames();
            }
            const card = drawn().find(
                ({ dataset }) => dataset['catalogFocusKey'] === keys[wanted]
            );
            if (!card) throw new Error('that row is not in the list');
            // `above` px of the card over the line; whether the scroll ended.
            const scrollTo = (above: number, within: number) =>
                new Promise<boolean>((done) => {
                    host.addEventListener('scrollend', () => done(true), {
                        once: true,
                    });
                    setTimeout(() => done(false), within);
                    host.scrollTop +=
                        card.getBoundingClientRect().top - line + above;
                });
            await scrollTo(-200, 1_000);
            await twoFrames();
            const ended = scrollTo(40, 5_000);
            return {
                key: card.dataset['catalogFocusKey'],
                columns,
                scrollEnded: waitForEnd && (await ended),
            };
        },
        { rowsAbove: row - 1, waitForEnd: untilScrollEnd }
    );

/**
 * A click where the button is drawn, as a hand does. Playwright's click()
 * first scrolls its target into view, and a button of the sticky header lay
 * under the grid's scroll-padding: that scroll moved the grid 421px before
 * the click ever came (4-12, 12 Dec 2026), never what the mouse does. The
 * padding is the bar's alone since (4-FILMS-TAB-EN-TETE-SAUTE-F4), the hand's
 * click stays the honest one.
 */
async function clickWhereDrawn(page: Page, target: Locator) {
    const { x, y, width, height } = await box(target);
    const point = { x: x + width / 2, y: y + height / 2 };
    expect(
        await target.evaluate(
            (element, at) =>
                element.contains(document.elementFromPoint(at.x, at.y)),
            point
        )
    ).toBe(true);
    await page.mouse.click(point.x, point.y);
}

// ---------------------------------------------------------------------------
// 4-FILMS-TAB-EN-TETE-SAUTE-F4 (seen on 12 Dec 2026 while proving C123 2):
// Films' sticky header lives inside the scrolling grid, under the bar. The
// grid padded both out of focus scrolling (`scroll-padding-top`), so the
// header's own buttons counted as hidden: Tab from one cover size to the next
// scrolled the grid 421px, and a card focused under the header stopped 9.8px
// behind it. Now the grid pads the bar alone and each card keeps the header's
// height as its own `scroll-margin-top`: the page gives it
// (`--grid-list-card-scroll-margin`, `category-showcase.scss`), the grid's own
// stylesheet applies it (`grid-list.component.scss`) — a page's encapsulated
// selector never reaches the grid's cards.
// ---------------------------------------------------------------------------

const CARDS = ':scope > .grid-list__grid > mat-card';

/** The grid's scroll offset and the sticky header's bottom, in px. */
const place = (grid: Locator) =>
    grid.evaluate((host) => {
        const header = host.querySelector<HTMLElement>(
            '.catalog-showcase-header'
        );
        return {
            scrollTop: host.scrollTop,
            headerBottom: header ? header.getBoundingClientRect().bottom : null,
        };
    });

/**
 * Ten drawn frames, not a guessed time: a focus scroll lands before the next
 * one, a smooth one moves from it — either way, ten frames on it shows.
 */
const tenFrames = (page: Page) =>
    page.evaluate(
        () =>
            new Promise<void>((done) => {
                let left = 10;
                const next = () => {
                    left -= 1;
                    if (left > 0) requestAnimationFrame(next);
                    else done();
                };
                requestAnimationFrame(next);
            })
    );

/**
 * The first card of the 4th row 40px under the header's bottom. Twice: from
 * the top of the page the header is not stuck yet, the first pass sticks it.
 */
const halfHideFourthRow = (grid: Locator) =>
    grid.evaluate((host, selector) => {
        const cards = [...host.querySelectorAll<HTMLElement>(selector)];
        const firstTop = cards[0].getBoundingClientRect().top;
        const columns = cards.filter(
            (card) => Math.abs(card.getBoundingClientRect().top - firstTop) < 1
        ).length;
        const card = cards[3 * columns];
        for (let pass = 0; pass < 2; pass++) {
            const header = host.querySelector<HTMLElement>(
                '.catalog-showcase-header'
            );
            const line = header
                ? header.getBoundingClientRect().bottom
                : host.getBoundingClientRect().top;
            host.scrollTop += card.getBoundingClientRect().top - line + 40;
        }
        return host.scrollTop;
    }, CARDS);


/* eslint-disable */
// LA SONDE DES 17 PX (la 3, 25 déc. 2026), jamais commitée : rouge exprès, son relevé dans le message.
const COUPEE: boolean = false;
const CHARGE: number = 1;
    test('SONDE17', async ({ dataDir, request }) => {
        test.setTimeout(14 * 60_000);
        const notes: string[] = [];
        let fini = '';
        await resetMockServers(request, ['xtream']);
        const app = await launchElectronApp(dataDir);
        const page = app.mainWindow;
        try {
            await page.setViewportSize({ width: 1600, height: 900 });
            await addXtreamPortal(page);
            await waitForXtreamWorkspaceReady(page);
            await page.getByTestId('bar-tab-movies').click();
            await expect(page).toHaveURL(/\/vod/);

            const grid = page.locator(
                'app-grid-list.category-content-grid--showcase'
            );
            const firstCard = grid.locator('mat-card').first();
            await expect(firstCard).toBeVisible({ timeout: 30_000 });

            // The pill: right after grid / list, 31px high, smallest first.
            const sizes = page.getByTestId('catalog-size-toggle');
            await expect(sizes).toHaveAttribute('aria-label', 'Cover size');
            const viewsBox = await box(page.getByTestId('catalog-view-toggle'));
            const sizesBox = await box(sizes);
            expect(sizesBox.x).toBeGreaterThan(viewsBox.x + viewsBox.width);
            expect(Math.round(sizesBox.height)).toBe(31);
            const buttons = sizes.locator('button');
            await expect(buttons).toHaveCount(4);
            const drawn: number[][] = [];
            for (let index = 0; index < 4; index += 1) {
                const cover = await box(
                    buttons.nth(index).locator('.catalog-toolbar__cover')
                );
                drawn.push([Math.round(cover.height), Math.round(cover.width)]);
                expect(Math.round((await box(buttons.nth(index))).height)).toBe(
                    25
                );
            }
            expect(drawn).toEqual([
                [8, 5],
                [11, 7],
                [13, 9],
                [16, 11],
            ]);
            // The e2e app speaks English: « Vignettes très petites » in French.
            const xsmall = page.getByTestId('catalog-size-xsmall');
            const medium = page.getByTestId('catalog-size-medium');
            await expect(xsmall).toHaveAttribute(
                'aria-label',
                'Extra-small covers'
            );
            await expect(medium).toHaveAttribute('aria-pressed', 'true');
            expect(await railWidth(page)).toBe('172px');
            const mediumWidth = (await box(firstCard)).width;
            expect(mediumWidth).toBeGreaterThanOrEqual(172);

            // « Très petites »: the old 112px cards, more of them a row.
            await xsmall.click();
            await expect(xsmall).toHaveAttribute('aria-pressed', 'true');
            await expect(medium).toHaveAttribute('aria-pressed', 'false');
            await expect
                .poll(() =>
                    page.evaluate(
                        () => document.documentElement.dataset['coverSize']
                    )
                )
                .toBe('xsmall');
            expect(await railWidth(page)).toBe('112px');
            await expect
                .poll(async () => (await box(firstCard)).width)
                .toBeLessThan(mediumWidth * 0.75);
            const smallWidth = (await box(firstCard)).width;
            expect(smallWidth).toBeGreaterThanOrEqual(112);
            expect(smallWidth).toBeLessThan(112 * 1.2);

            // Rows have no covers to size: the pill leaves, then comes back.
            await page.getByTestId('catalog-view-list').click();
            await expect(sizes).toHaveCount(0);
            await page.getByTestId('catalog-view-grid').click();
            await expect(sizes).toBeVisible();

            // Settings shows the size the toolbar chose.
            await openSettings(page);
            await openSettingsSection(page, 'appearance');
            await expect(page.getByTestId('cover-size-xsmall')).toHaveClass(
                /theme-switcher__option--selected/
            );
            await expect(page.getByTestId('cover-size-xsmall')).toContainText(
                'Extra small'
            );

            // C123 2 (Hugo, 24 Nov 2026: « deux oui »): a new size keeps the same
            // title at the top — the first card under the bar and the header, even
            // half hidden there —, its row brought back under them, as the old
            // Aurora's grid did (D1207). At the top of the page nothing moves.
            await test.step('a size chosen on the page keeps the same title at the top (C123 2)', async () => {
                await page.getByTestId('bar-tab-movies').click();
                await expect(page).toHaveURL(/\/vod/);
                await medium.click();
                await expect(medium).toHaveAttribute('aria-pressed', 'true');
                await load150Cards(grid);
                // Medium covers: the first card of the 4th row, 40px of it
                // hidden under the header, its title still the one at the top.
                const anchor = await halfHideRow(grid, 4);
                expect(anchor.columns).toBeGreaterThan(2);
                await frames(page);
                expect(await titleAtTop(grid, anchor.key)).toMatchObject({
                    key: anchor.key,
                    onLine: false,
                    lineUnderHeader: true,
                });

                // Bigger, then the smallest: the same title in the top row (not
                // always its first: the columns change), that row back under the
                // header, still there two frames later.
                const kept = {
                    inTopRow: true,
                    onLine: true,
                    inSight: true,
                    lineUnderHeader: true,
                };
                for (const size of ['large', 'xsmall'] as const) {
                    await clickWhereDrawn(
                        page,
                        page.getByTestId(`catalog-size-${size}`)
                    );
                    await expect.poll(() => coverSizeOnPage(page)).toBe(size);
                    // The pictures, before the verdict: the large one is the
                    // case's (C123 2).
                    await frames(page);
                    await page.screenshot({
                        path: test.info().outputPath(`taille-${size}.png`),
                    });
                    await expect
                        .poll(() => titleAtTop(grid, anchor.key))
                        .toMatchObject(kept);
                    await frames(page);
                    expect(await titleAtTop(grid, anchor.key)).toMatchObject(
                        kept
                    );
                }

                // At the top of the page, nothing moves.
                await grid.evaluate((host) =>
                    host.scrollTo({ top: 0, behavior: 'instant' })
                );
                await frames(page);
                await clickWhereDrawn(
                    page,
                    page.getByTestId('catalog-size-medium')
                );
                await expect.poll(() => coverSizeOnPage(page)).toBe('medium');
                await frames(page);
                expect(await grid.evaluate((host) => host.scrollTop)).toBe(0);
            });

            const reste: string[] = [];
            const allThere = async () => {
                let known = -1;
                await expect
                    .poll(
                        async () => {
                            const before = known;
                            known = await grid.locator('mat-card').count();
                            return known === before;
                        },
                        { intervals: [1_000], timeout: 60_000 }
                    )
                    .toBe(true);
            };
            await allThere();
            const cdp = await app.electronApp.context().newCDPSession(page);
            if (CHARGE > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CHARGE });
            const column = page.locator('aside.context-panel--showcase');
            const handle = column.locator(':scope > .resize-handle');
            const largeur = () => column.evaluate((el) => Number.parseFloat(getComputedStyle(el).width));
            await page.evaluate((coupee) => {
                const w = window as any;
                w.__sonde = [];
                if (!coupee) return;
                const feuille = new CSSStyleSheet();
                feuille.replaceSync('.context-panel.is-resizing { transition: none !important; }');
                document.adoptedStyleSheets = [...document.adoptedStyleSheets, feuille];
            }, COUPEE);
            const by = await grid.evaluate((host) => {
                const list = host.querySelector(':scope > .grid-list__grid') as Element;
                const room = getComputedStyle(list)
                    .gridTemplateColumns.split(' ')
                    .reduce((sum, px) => sum + Number.parseFloat(px) - 172, 0);
                return room > 50 ? 40 : -40;
            });
            const poignee = async () => {
                const at = await box(handle);
                return {
                    x: Math.round(at.x + at.width / 2),
                    y: Math.round(Math.max(at.y + 10, Math.min(at.y + at.height / 2, 880))),
                };
            };
            /** Chaque image PEINTE (p), chaque rappel de l'observateur (o), le lâcher (L) : la largeur, la grille, l'en-tête, la place du film. */
            const ecouter = (key: string | undefined) =>
                grid.evaluate((host, cle) => {
                    const w = window as any;
                    const list = host.querySelector(':scope > .grid-list__grid') as HTMLElement;
                    const aside = document.querySelector('aside.context-panel--showcase') as HTMLElement;
                    const header = host.querySelector('.catalog-showcase-header') as HTMLElement;
                    const chercher = () =>
                        [...list.children].find((el) => (el as HTMLElement).dataset['catalogFocusKey'] === cle) as HTMLElement | undefined;
                    let card = chercher();
                    const place = () => {
                        if (!card?.isConnected) card = chercher();
                        return card ? card.getBoundingClientRect().top : Number.NaN;
                    };
                    const debut = performance.now();
                    const depart = place();
                    const vu = { fini: false, rows: [] as any[] };
                    w.__sonde.length = 0;
                    const prendre = (src: string) => {
                        if (vu.fini) return;
                        const c = getComputedStyle(aside);
                        vu.rows.push({
                            t: Math.round(performance.now() - debut),
                            src,
                            w: Math.round(Number.parseFloat(c.width)),
                            s: Math.round(Number.parseFloat(aside.style.width)),
                            r: aside.classList.contains('is-resizing') ? 1 : 0,
                            a: aside.getAnimations().length,
                            d: c.transitionProperty + ' ' + c.transitionDuration,
                            c: getComputedStyle(list).gridTemplateColumns.split(' ').length,
                            h: Math.round(header.getBoundingClientRect().height),
                            b: Math.round(Number.parseFloat(host.style.getPropertyValue('--catalog-header-block'))),
                            y: Math.round(host.scrollTop),
                            p: Math.round((place() - depart) * 10) / 10,
                            app: w.__sonde.splice(0).join(','),
                        });
                    };
                    new ResizeObserver(() => prendre('o')).observe(list);
                    const apres = new MessageChannel();
                    apres.port1.onmessage = () => prendre('p');
                    const image = () => {
                        if (vu.fini) return;
                        apres.port2.postMessage(0);
                        requestAnimationFrame(image);
                    };
                    requestAnimationFrame(image);
                    addEventListener('mouseup', () => prendre('L'), { capture: true, once: true });
                    w.__vu = vu;
                }, key);
            type Compte = { n: number; saut: number; peint: number; max: number; decale: number; perdu: number; cols: number; retard: number; fin: number };
            const comptes: Record<string, Compte> = {};
            let pendant = '';
            const geste = async (nom: string, voulu: number, key: string | undefined, jouer: () => Promise<void>) => {
                await jouer();
                await expect.poll(largeur, { timeout: 30_000 }).toBe(voulu);
                await page.evaluate(() => new Promise((done) => setTimeout(done, 500)));
                await frames(page);
                const rows: any[] = await page.evaluate(() => {
                    const { __vu } = window as any;
                    __vu.fini = true;
                    return __vu.rows;
                });
                const { inTopRow } = await titleAtTop(grid, key);
                const c = (comptes[nom] ??= { n: 0, saut: 0, peint: 0, max: 0, decale: 0, perdu: 0, cols: 0, retard: 0, fin: 0 });
                const lache = rows.findIndex((r) => r.src === 'L');
                const l = rows[lache];
                const suite = rows.slice(lache + 1);
                const loin = (src: string) => Math.max(0, ...rows.filter((r) => r.src === src).map((r) => Math.abs(r.p) || 0));
                const bouge = suite.filter((r, i) => r.w !== (suite[i - 1] ?? l).w);
                c.n += 1;
                if (loin('o') > 2) c.saut += 1;
                if (loin('p') > 2) c.peint += 1;
                c.max = Math.max(c.max, loin('o'), loin('p'));
                if (Math.abs(rows[rows.length - 1].p) > 2) c.decale += 1;
                if (!inTopRow) c.perdu += 1;
                if (suite.some((r, i) => r.c !== (suite[i - 1] ?? l).c)) c.cols += 1;
                c.retard = Math.max(c.retard, Math.abs(l.w - l.s));
                c.fin = Math.max(c.fin, bouge.length ? bouge[bouge.length - 1].t - l.t : 0);
                pendant ||= rows.find((r) => r.r === 1)?.d ?? '';
                const ou = rows.findIndex((r, i) => i > 0 && Math.abs(r.p - rows[i - 1].p) > 2);
                if (ou > 0) {
                    const lignes = rows
                        .slice(Math.max(0, ou - 2), ou + 3)
                        .map((r) => `${r.t - l.t}${r.src} ${r.w}/${r.s} r${r.r}a${r.a} c${r.c} h${r.h}/${r.b} y${r.y} p${r.p}${r.app ? ` [${r.app.slice(-60)}]` : ''}`);
                    const dit = `${nom}#${c.n} fin p${rows[rows.length - 1].p}${inTopRow ? '' : ' PERDU'} : ${lignes.join(' ; ')}`;
                    if (nom === 'g4') notes.push(dit);
                    else reste.push(dit);
                }
                await allThere();
            };
            const tirer = (way: number, key: string | undefined) => async () => {
                const { x, y } = await poignee();
                await page.mouse.move(x, y);
                await page.mouse.down();
                await frames(page);
                for (const px of [6, -6]) {
                    await grid.evaluate((host, more) => {
                        host.scrollTop += more;
                    }, px);
                    await frames(page);
                }
                await ecouter(key);
                await page.mouse.move(x + way, y, { steps: 40 });
                await frames(page);
                await page.mouse.up();
            };
            const limite = Date.now() + 5 * 60_000;
            let cycle = 0;
            while (cycle < 12 && Date.now() < limite) {
                cycle += 1;
                const { key } = await halfHideRow(grid, 12);
                await allThere();
                await geste('g1', 260 + by, key, tirer(by, key));
                await geste('g2', 260, key, tirer(-by, key));
                await geste('g3', 420, key, tirer(160, key));
                await geste('g4', 260, key, tirer(-160, key));
            }
            for (let fois = 1; fois <= 2; fois++) {
                const { key } = await halfHideRow(grid, 12);
                await allThere();
                await geste('large', 420, key, tirer(160, key));
                await geste('double', 260, key, async () => {
                    const { x, y } = await poignee();
                    await ecouter(key);
                    await page.mouse.dblclick(x, y);
                });
            }
            fini = `${cycle} cycles`;
            notes.unshift(`pendant la prise : ${pendant}`, ...Object.entries(comptes).map(([nom, c]) => `${nom} ${JSON.stringify(c).replace(/["{}]/g, '')}`));
            notes.push(...reste);
        } catch (e) {
            notes.push(`ARRÊTÉ : ${String((e as Error)?.message ?? e).split('\n').slice(0, 5).join(' ').slice(0, 400)}`);
        } finally {
            await closeElectronApp(app);
        }
        const tete = `SONDE17 ${COUPEE ? 'COUPÉE' : 'TELLE QUELLE'} charge ${CHARGE} : ${fini || 'pas fini'}`;
        throw new Error([tete, '- Expected  - 1', '+ Received  + 1', ...notes].join('\n').slice(0, 3_500));
    });
