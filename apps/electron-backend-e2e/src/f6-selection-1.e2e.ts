import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
    addXtreamPortal,
    closeElectronApp,
    channelItemByTitle,
    contentCardByTitle,
    expect,
    expectRefreshInPlace,
    launchElectronApp,
    openGlobalFavorites,
    openGlobalRecent,
    openInApp,
    openSourceEditor,
    openSources,
    refreshSource,
    restartElectronApp,
    saveSourceDialog,
    switchUnifiedCollectionScope,
    switchUnifiedCollectionContent,
    test,
} from './electron-test-fixtures';
import { createLocalMediaServer } from './local-media-server';
import { startDownload } from './downloads.e2e-support';
import {
    closeInlinePlayer,
    routePlayableStreams,
    startAndConfirmPlayback,
} from './playable-stream-fixture';
import {
    catalogActions,
    persistedHistoryCount,
    recordCatalogRequests,
} from './xtream-selection.e2e-support';
import { openDownloadsDisk } from './downloads-disk.helpers';

const sourceName = 'Preserved Xtream';
const liveSeriesName = 'Preserved Live and Series';
const clip = readFileSync(
    join(__dirname, '../../web-e2e/src/fixtures/playback/episode.webm')
);

// UNE SONDE JETABLE, jamais commitée (la 6, 31 déc. 2026).
test.describe.configure({ retries: 0 });

type Ligne = { title?: string; xtream_id?: number; viewed_at?: string };

/** Ce que la base rend de l'historique, et la place du film gardé. */
async function enBase(
    page: import('@playwright/test').Page,
    saved: { playlistId: string; xtreamId: number }
): Promise<string> {
    return page.evaluate(async ({ playlistId, xtreamId }) => {
        const api = window.electron as unknown as Record<
            string,
            (id?: string) => Promise<Ligne[]>
        >;
        const dire = (nom: string, rows: Ligne[]) => {
            const at = rows.findIndex((row) => row.xtream_id === xtreamId);
            const heures = new Set(rows.map((row) => row.viewed_at)).size;
            return `${nom} : ${rows.length} lignes, ${heures} heure(s) différente(s), le film au rang ${at + 1} (${rows[at]?.viewed_at ?? 'absent'}), la 1re ${rows[0]?.title} (${rows[0]?.viewed_at}), la dernière ${rows[rows.length - 1]?.title} (${rows[rows.length - 1]?.viewed_at})`;
        };
        return [
            dire('toutes les listes', await api['dbGetRecentlyViewed']()),
            dire('cette liste', await api['dbGetRecentItems'](playlistId)),
            dire('ses favoris', await api['dbGetFavorites'](playlistId)),
        ].join('\n');
    }, saved);
}

/** Ce que la page montre à cet instant. */
async function aLEcran(page: import('@playwright/test').Page): Promise<string> {
    return page.evaluate(() => {
        const textes = (quoi: string) =>
            [...document.querySelectorAll(quoi)].map((n) =>
                (n.textContent ?? '').replace(/\s+/g, ' ').trim()
            );
        const cartes = textes('app-content-card h3');
        const lignes = textes('li.hist-row .hist-title');
        return [
            `adresse : ${location.pathname}${location.search}${location.hash}`,
            `${cartes.length} cartes : ${cartes.slice(0, 5).join(' | ')}`,
            `${lignes.length} lignes d'historique : ${lignes.slice(0, 5).join(' | ')}`,
            `pastilles : ${[...document.querySelectorAll('[data-pill]')].map((n) => `${n.getAttribute('data-pill')}=${n.getAttribute('aria-pressed')}`).join(' ')}`,
            `interrupteur : ${textes('.scope-toggle').join(' | ') || 'aucun'}`,
            `texte : ${(document.querySelector('main') ?? document.body).innerText.replace(/\s+/g, ' ').slice(0, 700)}`,
        ].join('\n');
    });
}

function annoncer(titre: string, texte: string): void {
    const propre = texte
        .slice(0, 3400)
        .replaceAll('%', '%25')
        .replaceAll('\r', '')
        .replaceAll('\n', '%0A');
    console.log(`\n::notice title=${titre}::${propre}`);
}

for (let tour = 1; tour <= 8; tour++)
test(`tour ${tour}`, async ({
    dataDir,
}) => {
    test.setTimeout(210000);
    const dit: string[] = [];
    let rate = '';
    const recorder = await recordCatalogRequests();
    const liveSeries = await recordCatalogRequests();
    const media = await createLocalMediaServer({
        body: clip,
        resourcePath: '/movie.webm',
        contentType: 'video/webm',
    });
    let app = await launchElectronApp(dataDir);
    let page = app.mainWindow;
    try {
        await addXtreamPortal(page, {
            name: sourceName,
            serverUrl: recorder.url,
            contentTypes: ['movie'],
        });
        await expect
            .poll(() =>
                page.evaluate(async (name) => {
                    const playlist = (
                        await window.electron.dbGetAppPlaylists()
                    ).find((row) => row.title === name);
                    return playlist
                        ? window.electron.dbGetAppState(
                              `xtream-import-status:${playlist._id}:movie`
                          )
                        : null;
                }, sourceName)
            )
            .toBe('completed');
        await expect(
            page.locator(
                '.workspace-loading-overlay, [data-test-id="aurora-loading-screen"]'
            )
        ).not.toBeVisible();

        const saved = await page.evaluate(async (name) => {
            const playlist = (await window.electron.dbGetAppPlaylists()).find(
                (row) => row.title === name
            );
            if (!playlist) throw new Error('Missing isolated source');
            const movies = (
                await window.electron.dbGetContent(playlist._id, 'movie')
            ).slice(0, 105);
            if (movies.length !== 105)
                throw new Error('Fixture needs more than 100 movies');
            for (const movie of movies)
                await window.electron.dbAddRecentItem(movie.id, playlist._id);
            const movie = movies[104];
            await window.electron.dbAddFavorite(movie.id, playlist._id);
            await window.electron.dbSavePlaybackPosition(playlist._id, {
                contentXtreamId: movie.xtream_id,
                contentType: 'vod',
                positionSeconds: 9,
                durationSeconds: 30,
            });
            return {
                playlistId: playlist._id,
                xtreamId: movie.xtream_id,
                title: movie.title,
                downloadXtreamId: movies[0].xtream_id,
            };
        }, sourceName);
        expect(
            await persistedHistoryCount(app, dataDir, saved.playlistId)
        ).toBe(105);
        expect(
            await page.evaluate(
                (id) =>
                    window.electron
                        .dbGetRecentItems(id)
                        .then((rows) => rows.length),
                saved.playlistId
            )
        ).toBe(100);

        const folder = join(dataDir, 'preserved-downloads');
        mkdirSync(folder, { recursive: true });
        await app.electronApp.evaluate(({ dialog }, folder) => {
            dialog.showOpenDialog = async () =>
                ({ canceled: false, filePaths: [folder] }) as Awaited<
                    ReturnType<typeof dialog.showOpenDialog>
                >;
        }, folder);
        await page.evaluate(() => window.electron.downloadsSelectFolder());
        const downloadId = await startDownload(page, {
            playlistId: saved.playlistId,
            xtreamId: saved.downloadXtreamId,
            contentType: 'vod',
            title: 'Preserved offline movie',
            url: media.url,
            downloadFolder: folder,
        });
        await expect
            .poll(() =>
                page.evaluate(
                    async (id) =>
                        (await window.electron.downloadsGetList()).find(
                            (row) => row.id === id
                        )?.status,
                    downloadId
                )
            )
            .toBe('completed');
        const download = await page.evaluate(
            async (id) =>
                (await window.electron.downloadsGetList()).find(
                    (row) => row.id === id
                ),
            downloadId
        );
        const filePath = download?.filePath;
        if (!filePath) throw new Error('Download has no finalized path');
        expect(readFileSync(filePath)).toEqual(clip);

        await openSources(page);
        let dialog = await openSourceEditor(page, sourceName);
        await dialog
            .getByTestId('xtream-load-movie')
            .getByRole('checkbox')
            .uncheck();
        recorder.actions.length = 0;
        await saveSourceDialog(page, dialog);
        // Nothing ticked: one message says so, nothing is asked (C597 B).
        await expectRefreshInPlace(
            page,
            sourceName,
            () => refreshSource(page, sourceName),
            'nothing-selected'
        );
        await openInApp(page, `/workspace/xtreams/${saved.playlistId}/vod`);
        await expect(
            page.locator(
                '.workspace-loading-overlay, [data-test-id="aurora-loading-screen"]'
            )
        ).not.toBeVisible();
        expect(
            await persistedHistoryCount(app, dataDir, saved.playlistId)
        ).toBe(105);
        expect(catalogActions(recorder.actions)).toEqual([]);
        // Nothing was parked, so nothing waits for a restoration at this
        // test's planned graceful restart.
        await expect
            .poll(() =>
                page.evaluate(
                    (id) => localStorage.getItem(`xtream-restore-${id}`),
                    saved.playlistId
                )
            )
            .toBeNull();
        await expect
            .poll(() =>
                page.evaluate(
                    async (id) =>
                        (await window.electron.dbGetAppState(
                            `xtream-history-recovery:${id}`
                        )) || null,
                    saved.playlistId
                )
            )
            .toBeNull();

        app = await restartElectronApp(app, dataDir);
        page = app.mainWindow;
        await routePlayableStreams(page, [recorder.url]);
        expect(
            await persistedHistoryCount(app, dataDir, saved.playlistId)
        ).toBe(105);
        const position = await page.evaluate(
            ({ playlistId, xtreamId }) =>
                window.electron.dbGetPlaybackPosition(
                    playlistId,
                    xtreamId,
                    'vod'
                ),
            saved
        );
        expect(position).toEqual(
            expect.objectContaining({ positionSeconds: 9, durationSeconds: 30 })
        );
        expect(readFileSync(filePath)).toEqual(clip);

        // A disabled badge is informational: both collections must still start real media.
        for (const origin of ['favorites', 'history']) {
            if (origin === 'favorites') await openGlobalFavorites(page);
            else await openGlobalRecent(page);
            await switchUnifiedCollectionScope(page, 'All playlists');
            const avant = await enBase(page, saved);
            const parti = Date.now();
            const card = contentCardByTitle(page, saved.title).first();
            try {
                await expect(card).toContainText('Disabled');
                dit.push(
                    `${origin} : la carte en ${Date.now() - parti} ms ; ${avant.split('\n')[0]}`
                );
            } catch (error) {
                rate = origin;
                dit.push(
                    `${origin} : PAS DE CARTE pour « ${saved.title} » (${saved.xtreamId}) en ${Date.now() - parti} ms`,
                    `la base avant :\n${avant}`,
                    `la page :\n${await aLEcran(page)}`,
                    `la base après :\n${await enBase(page, saved)}`
                );
                await page.waitForTimeout(5000);
                dit.push(`cinq secondes plus tard :\n${await aLEcran(page)}`);
                throw error;
            }
            await card.click();
            await expect(page.locator('app-content-hero')).toContainText(
                saved.title
            );
            await startAndConfirmPlayback(
                page,
                () =>
                    page
                        .getByRole('button', { name: /^Continue/ })
                        .first()
                        .click(),
                origin === 'favorites' ? 2.5 : 0.75
            );
            expect(
                await page
                    .locator('app-portal-inline-player video')
                    .first()
                    .evaluate((video: HTMLVideoElement) => video.currentTime)
            ).toBeGreaterThanOrEqual(9);
            await closeInlinePlayer(page);
            await page.getByTestId('workspace-header-back').click();
        }
    } catch (error) {
        if (!rate) dit.push(`tombé AILLEURS : ${String(error).slice(0, 900)}`);
        throw error;
    } finally {
        annoncer(
            `Tour ${tour} ${rate ? `TOMBE (${rate})` : 'fini'}`,
            dit.join('\n')
        );
        await closeElectronApp(app);
        await recorder.close();
        await liveSeries.close();
        await media.close();
    }
});
