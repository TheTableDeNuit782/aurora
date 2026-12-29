import { expect, test } from './fixtures';
import {
    addXtreamPortal,
    interceptXtreamRequests,
    MOCK_SERVER,
    routeMovieClip,
    selectWebPlayer,
} from './xtream-series-playback.fixture';

// ---------------------------------------------------------------------------
// Where the player lands when « Lire » is pressed on a film's sheet (window 4,
// 29 Dec 2026, C731, task 207), in his own window (974 x 1032, so a page of
// 958 x 993) and in the one of the measures (1264 x 681): the head of the
// sheet folds in 300 ms and the player is put UNDER it, so a head taller than
// the window hides the first picture. The summary is never cut: its length
// makes the head's height. Played once, never committed.
// ---------------------------------------------------------------------------

test.use({ serviceWorkers: 'block' });

const WINDOWS = [
    { width: 958, height: 993 },
    { width: 1264, height: 681 },
];
/** Letters of the summary. */
const PLOTS = [0, 300, 600, 1000, 1600];
const SENTENCE =
    'Une phrase inventée pour la mesure, longue comme celles d’un vrai résumé. ';

test('la hauteur de la tête d’une fiche, et le lecteur au clic', async ({
    page,
    request,
}) => {
    test.setTimeout(300_000);
    const account = 'username=minimal&password=minimal';
    await request.post(`${MOCK_SERVER}/reset?${account}`);
    const api = `${MOCK_SERVER}/player_api.php?${account}&action=`;
    const [movie] = await (await request.get(`${api}get_vod_streams`)).json();
    const details = await (
        await request.get(`${api}get_vod_info&vod_id=${movie.stream_id}`)
    ).json();
    let plot = '';
    await page.route('**/assets/app-config.js', (route) =>
        route.fulfill({
            contentType: 'application/javascript',
            body: 'window.__IPTVNATOR_CONFIG__ = { BACKEND_URL: "http://localhost:3000" };',
        })
    );
    await page.route('http://localhost:3000/v1/instance', (route) =>
        route.fulfill({
            json: {
                service: 'iptvnator',
                apiVersion: 1,
                storage: 'none',
                capabilities: [],
            },
        })
    );
    await page.goto('/');
    await interceptXtreamRequests(page);
    await routeMovieClip(page);
    await page.route('https://**', (route) => route.abort());
    await page.route('**/localhost:3000/xtream**', async (route) => {
        const action = new URL(route.request().url()).searchParams.get(
            'action'
        );
        if (action === 'get_vod_info')
            return route.fulfill({
                json: {
                    action,
                    payload: {
                        ...details,
                        info: {
                            ...details.info,
                            actors: 'Mara Venn, Elias Shore, Tomas Bell, Ines Calder, Rafe Ondine, Alma Brune, Hector Vale',
                            cast: 'Mara Venn, Elias Shore, Tomas Bell, Ines Calder, Rafe Ondine, Alma Brune, Hector Vale',
                            country: 'France',
                            description: plot,
                            director: 'Nadia Rook',
                            duration_secs: 7200,
                            genre: 'Drame, Policier, Thriller',
                            name: movie.name,
                            plot,
                            rating: '7.1',
                            releasedate: '2021-01-01',
                        },
                        movie_data: {
                            ...details.movie_data,
                            container_extension: 'mp4',
                            direct_source: '',
                        },
                    },
                },
            });
        if (action === 'get_vod_streams')
            return route.fulfill({
                json: {
                    action,
                    payload: [{ ...movie, container_extension: 'mp4' }],
                },
            });
        return route.fallback();
    });
    await selectWebPlayer(page, 'HTML5 video player');
    await page.goto('/');
    await addXtreamPortal(page, { username: 'minimal', password: 'minimal' });
    await page
        .locator(`.category-item[data-category-id="${movie.category_id}"]`)
        .click();
    await page
        .locator('app-grid-list mat-card')
        .filter({ hasText: movie.name })
        .first()
        .click();
    await page.waitForURL(/\/vod\/[^/]+\/[^/]+$/);
    const sheet = page.url();
    await page.evaluate(() =>
        localStorage.setItem('iptvnator:preferred-language', 'fr')
    );

    const lines: string[] = [];
    for (const size of WINDOWS)
        for (const letters of PLOTS) {
            plot = SENTENCE.repeat(30).slice(0, letters).trim();
            await page.setViewportSize(size);
            await page.goto('about:blank');
            await page.goto(sheet);
            const play = page.locator('[data-testid="vod-primary-action"]');
            await expect(play).toBeEnabled({ timeout: 30_000 });
            await page.waitForTimeout(1500);
            const seen = await page.evaluate(async () => {
                const hero = document.querySelector('.shell__hero');
                const buttons = document.querySelector('.action-buttons');
                const click = document.querySelector<HTMLElement>(
                    '[data-testid="vod-primary-action"]'
                );
                if (!hero || !buttons || !click) return 'tête introuvable';
                // The app on his PC has seven buttons (« Sur la TV »,
                // « Télécharger »): the page of a browser has fewer.
                const shown = () =>
                    [...buttons.children].filter(
                        (one) => one.getBoundingClientRect().width > 0
                    );
                const own = shown().length;
                while (shown().length < 7) {
                    const last = shown()[1] ?? shown()[0];
                    buttons.append(last.cloneNode(true));
                }
                const frame = () =>
                    new Promise<number>((done) => requestAnimationFrame(done));
                await frame();
                const head = Math.round(hero.getBoundingClientRect().bottom);
                const steps: string[] = [];
                let inside = -1;
                const from = performance.now();
                click.click();
                while (performance.now() - from < 600) {
                    await frame();
                    const player = document.querySelector(
                        'app-portal-inline-player'
                    );
                    if (!player) continue;
                    const at = Math.round(performance.now() - from);
                    const top = Math.round(player.getBoundingClientRect().top);
                    if (inside < 0 && top < innerHeight) inside = at;
                    if (steps.length < 12) steps.push(`${at}:${top}`);
                }
                return `bas de la tête ${head} pour ${innerHeight} ; ${own} boutons ; lecteur dans l’écran à ${inside} ms ; ${steps.join(' ')}`;
            });
            lines.push(`${size.width}x${size.height}, résumé ${letters} : ${seen}`);
            if (letters === 600)
                await page.screenshot({
                    path: test.info().outputPath(`hauteur-${size.width}.png`),
                });
        }
    // The numbers come back as a picture, looked at, never decoded.
    await page.goto('about:blank');
    await page.setViewportSize({ width: 1500, height: 700 });
    await page.setContent(
        `<pre style="font: 15px/1.6 monospace; white-space: pre-wrap; background: #fff; color: #000; padding: 12px">${lines.join('\n')}</pre>`
    );
    await page.screenshot({
        path: test.info().outputPath('hauteur-temps.png'),
    });
    expect(lines).toHaveLength(WINDOWS.length * PLOTS.length);
});
