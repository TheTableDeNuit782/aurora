import type { APIRequestContext, Page } from '@playwright/test';
import {
    addXtreamPortal,
    closeElectronApp,
    expect,
    launchElectronApp,
    resetMockServers,
    test,
    waitForXtreamWorkspaceReady,
    xtreamMockServer,
} from './electron-test-fixtures';
import { streamsAsked } from './support/streams-asked';
import { configureLiveFormat } from './xtream-live-format.fixture';

// ---------------------------------------------------------------------------
// 3R-JUMELLES-MORTES-WARN (the 5th window, 5 Dec 2026): « FR: SOCCER PPV
// 132 » is sent twice under one name on Hugo's account, and both answer 200
// without a byte. The app tried one, then the other, and each click lost 22 s
// again. The `mortes` portal sends « FR - BEIN SPORTS 1 HD » twice, both
// without a byte (10000 and 10001, live-versions-fixture.spec.ts): one click
// tries each once, the next one the channel alone — the twin that just failed
// is not asked again. Nothing marks the tile (3R-ENLEVER-NE-REPONDENT-PAS-F4,
// Hugo, 18 Dec 2026 at 23:19), and no other channel is ever asked.
// ---------------------------------------------------------------------------

const tile = (page: Page, word: string) =>
    page.locator(
        `app-grid-list.live-all-items-grid mat-card.grid-card--tile[aria-label*="${word}"]`
    );

/** One request of a silent channel (`silent-live.ts` of the Xtream mock). */
interface SilentAsk {
    readonly at: number;
    readonly id: number;
    readonly what: 'playlist' | 'segment' | 'stream';
    readonly heldMs: number | null;
}

const silentAsked = async (request: APIRequestContext, id: number) => {
    const response = await request.get(`${xtreamMockServer}/silent-live/asked`);
    const { asked } = (await response.json()) as { asked: SilentAsk[] };
    return asked.filter((ask) => ask.id === id);
};

test.describe('Aurora: a channel whose versions all send nothing (3R-JUMELLES-MORTES-WARN)', () => {
    test('tries each version once, then says it; a second click never asks the dead twin again', async ({
        dataDir,
        request,
    }, testInfo) => {
        test.setTimeout(300_000);
        await resetMockServers(request, ['xtream']);
        const app = await launchElectronApp(dataDir);
        const page = app.mainWindow;
        const failure = page.getByTestId('playback-diagnostic-banner');
        const askedOf = async (id: number) =>
            (await streamsAsked(request, 'mortes')).filter(
                (asked) => asked === id
            ).length;
        try {
            await page.setViewportSize({ width: 1600, height: 900 });
            // The built-in player, its format left on « auto », as Hugo's:
            // the `.m3u8` first, whose empty 200 the player reads as a
            // failure « HTTP 200 » — its server answered (3R-WARN-DES-ECHEC).
            await configureLiveFormat(page, 'html5');
            await addXtreamPortal(page, {
                username: 'mortes',
                password: 'mortes',
            });
            await waitForXtreamWorkspaceReady(page);
            await page.getByTestId('bar-tab-live').click();
            await expect(tile(page, 'BEIN SPORTS 1').first()).toBeVisible({
                timeout: 60_000,
            });
            expect(await streamsAsked(request, 'mortes')).toEqual([]);

            // One click: the first version, then the other one, then the
            // player says so.
            await tile(page, 'BEIN SPORTS 1').first().click();
            await expect
                .poll(() => askedOf(10001), { timeout: 90_000 })
                .toBeGreaterThan(0);
            await expect(failure).toBeVisible({ timeout: 60_000 });
            expect(await askedOf(10000)).toBeGreaterThan(0);
            await page.mouse.move(0, 0);
            await page.screenshot({
                path: testInfo.outputPath('direct-jumelles-mortes.png'),
            });

            // « Précédent » gives the grid back, its tile as before.
            await page.keyboard.press('Alt+ArrowLeft');
            await expect(failure).toHaveCount(0);
            await expect(tile(page, 'BEIN SPORTS 1').first()).toBeVisible({
                timeout: 30_000,
            });

            // A second click: the channel alone, its twin known dead.
            const first = await askedOf(10000);
            const second = await askedOf(10001);
            await tile(page, 'BEIN SPORTS 1').first().click();
            await expect
                .poll(() => askedOf(10000), { timeout: 60_000 })
                .toBeGreaterThan(first);
            await expect(failure).toBeVisible({ timeout: 60_000 });
            expect(await askedOf(10001)).toBe(second);
            // Only these two, ever: the channels that play were not asked.
            expect(
                [...new Set(await streamsAsked(request, 'mortes'))].sort()
            ).toEqual([10000, 10001]);
        } finally {
            await closeElectronApp(app);
        }
    });
});

// PROVISOIRE, jamais à commiter : ce que master fait devant chaque chaîne muette, 80 s chacune.
test.describe('Aurora: chaîne muette, relevé', () => {
    test('relève', async ({ dataDir, request }, testInfo) => {
        test.setTimeout(900_000);
        await resetMockServers(request, ['xtream']);
        const app = await launchElectronApp(dataDir);
        const page = app.mainWindow;
        const failure = page.getByTestId('playback-diagnostic-banner');
        try {
            await page.setViewportSize({ width: 1600, height: 900 });
            // « auto », as Hugo's: the `.m3u8` first, the `.ts` once refused.
            await configureLiveFormat(page, 'html5');
            await addXtreamPortal(page, {
                username: 'muettes',
                password: 'muettes',
            });
            await waitForXtreamWorkspaceReady(page);
            await page.getByTestId('bar-tab-live').click();

            const report: string[] = [];
            for (const [word, silent, other] of [
                ['TF1', 10000, 10001],
                ['FRANCE 2', 10002, 10003],
                ['M6', 10004, 10005],
                ['ARTE', 10006, 10007],
                ['CANAL+', 10008, -1],
            ] as const) {
                await expect(tile(page, word).first()).toBeVisible({
                    timeout: 60_000,
                });
                const clicked = Date.now();
                const since = (at: number) =>
                    ((at - clicked) / 1000).toFixed(1);
                await tile(page, word).first().click();
                const told: string[] = [];
                let last = '';
                let relayed = false;
                while (Date.now() - clicked < 80_000 && !relayed) {
                    const asked = await streamsAsked(request, 'muettes');
                    const state = [
                        (await page.getByText('slow to answer').count()) > 0
                            ? 'mot'
                            : '',
                        (await failure.count()) > 0 ? 'panneau' : '',
                        asked.includes(other) ? 'relève' : '',
                    ].join(',');
                    if (state !== last)
                        told.push(`${since(Date.now())} s ${state}`);
                    last = state;
                    relayed = asked.includes(other);
                    await page.waitForTimeout(250);
                }
                await page.screenshot({
                    path: testInfo.outputPath(`muette-${silent}.png`),
                });
                const origin = (await streamsAsked(request, 'muettes')).filter(
                    (id) => id === silent
                ).length;
                const asks = (await silentAsked(request, silent)).map(
                    (ask) =>
                        `${since(ask.at)}${ask.what[0]}${ask.heldMs === null ? '…' : ask.heldMs ? `(${(ask.heldMs / 1000).toFixed(1)})` : ''}`
                );
                report.push(
                    `${word} : origine ${origin} fois ; ${told.join(' | ') || 'rien dit'} ; demandes ${asks.join(' ')}`
                );
                await page.keyboard.press('Alt+ArrowLeft');
            }
            expect(report.join('\n')).toBe('LE RELEVÉ, ROUGE VOULU');
        } finally {
            await closeElectronApp(app);
        }
    });
});
