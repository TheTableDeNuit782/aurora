import type { Page } from '@playwright/test';
import ffmpegPath from 'ffmpeg-static';
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import {
    channelItemByTitle,
    closeElectronApp,
    expect,
    launchElectronApp,
    openSettings,
    openSettingsSection,
    openSources,
    openSourceEditor,
    updateSourceDialog,
    saveSettings,
    saveSourceDialog,
    test,
} from './electron-test-fixtures';
import { noonTimezone } from './epg-guide.helpers';
import { closeDesktopMini } from './playable-stream-fixture';
import { enterAccount } from './support/open-active-account';
import {
    addLiveFormatPortal,
    configureLiveFormat,
    expectLiveFormatPlaying,
    liveChannels,
    liveFormatMock,
    observeLiveFormatMedia,
    startDolbyPortal,
} from './xtream-live-format.fixture';

// One app for both choices of Settings → Playback, the hand-picked TS first:
// after Auto, a channel already played from its TS could play it again
// whatever the setting says.
test('@electron @xtream live format, chosen TS then Auto: TS alone, then a failing segment to playable TS; a Dolby channel is heard, its archive too', async ({
    dataDir,
}) => {
    test.setTimeout(240_000);
    const dolby = await startDolbyPortal();
    const app = await launchElectronApp(dataDir, {
        args: ['--autoplay-policy=no-user-gesture-required'],
        // Its past programme is there to be clicked, whatever the hour.
        env: { TZ: noonTimezone() },
    });
    try {
        const page = app.mainWindow;
        const media = observeLiveFormatMedia(page);

        // The manual TS workaround: no .m3u8 asked at all, the TS once.
        await configureLiveFormat(page, 'html5', 'ts');
        await addLiveFormatPortal(page);
        await liveChannels(page).first().click();
        await expectLiveFormatPlaying(page, 'html5');
        expect(media.some((r) => r.file.endsWith('.m3u8'))).toBe(false);
        expect(media.filter((r) => r.file === '10000.ts')).toHaveLength(1);

        // Back to Auto, saved. The channel goes with its page: a mini still
        // playing it would answer for the next one.
        await openSettings(page);
        await closeDesktopMini(page);
        await openSettingsSection(page, 'playback');
        await page.getByTestId('select-stream-format').click();
        await page.getByRole('option', { name: 'auto', exact: true }).click();
        await saveSettings(page);
        await openSources(page);
        const dialog = await openSourceEditor(page, 'Synthetic live');
        await updateSourceDialog(dialog, {
            userAgent: 'IPTVnator-1513-fixture',
        });
        await saveSourceDialog(page, dialog);
        media.length = 0;
        // S2-6: no row under the account's poster — it is chosen by its
        // card on « Comptes », then the bar's Live TV opens it.
        await enterAccount(page, { title: 'Synthetic live', tab: 'live' });
        await page.locator('.context-panel .category-item').first().click();
        const [tsResponse] = await Promise.all([
            page.waitForResponse(
                (response) => response.url().endsWith('/10000.ts'),
                { timeout: 60_000 }
            ),
            liveChannels(page).first().click(),
            expectLiveFormatPlaying(page, 'html5'),
        ]);
        expect(await tsResponse.headerValue('x-fixture-user-agent')).toBe(
            'IPTVnator-1513-fixture'
        );

        expect(media).toContainEqual({ file: '10000.m3u8', status: 200 });
        expect(media).toContainEqual({
            file: 'denied-segment.ts',
            status: 403,
        });
        expect(media.filter((r) => r.file === '10000.ts')).toEqual([
            { file: '10000.ts', status: 200 },
        ]);

        // DEFAUT-CHAINE-SON-AC3-F7: this channel played without its sound.
        // The app's ffmpeg reads it, the account's one place never taken
        // twice.
        await openSettings(page);
        await closeDesktopMini(page);
        await addLiveFormatPortal(page, {
            title: 'Dolby live',
            serverUrl: dolby.origin,
        });
        await liveChannels(page).first().click();
        const video = await expectLiveFormatPlaying(page, 'html5');
        const soundBytes = () =>
            video.evaluate(
                (
                    v: HTMLVideoElement & {
                        webkitAudioDecodedByteCount?: number;
                    }
                ) => v.webkitAudioDecodedByteCount ?? 0
            );
        await expect.poll(soundBytes, { timeout: 30_000 }).toBeGreaterThan(0);
        expect(dolby.pieces()).toBe(0);
        expect(dolby.together()).toEqual([]);

        // DEFAUT-CHAINE-SON-AC3-PAR-LA-LISTE-F7: the next one has a list that
        // plays, without its sound too. Its first piece says so, once the
        // channel before is gone: its TS is read instead, never with it.
        await liveChannels(page).nth(1).click();
        await expect.poll(dolby.pieces, { timeout: 30_000 }).toBeGreaterThan(0);
        await expect.poll(soundBytes, { timeout: 30_000 }).toBeGreaterThan(0);
        expect(dolby.together()).toEqual([]);

        // LATM: its TS again, which plays it without the relay.
        const pieces = dolby.pieces();
        await liveChannels(page).nth(2).click();
        await expect
            .poll(dolby.pieces, { timeout: 30_000 })
            .toBeGreaterThan(pieces);
        await expect.poll(soundBytes, { timeout: 30_000 }).toBeGreaterThan(0);
        expect(dolby.together()).toEqual([]);

        // DEFAUT-REPLAY-SON-AC3-F7: a programme watched again played its
        // picture alone. The films' relay reads it, once the connection that
        // told so is over.
        await openSettings(page);
        await closeDesktopMini(page);
        await addLiveFormatPortal(page, {
            title: 'Dolby archive',
            serverUrl: dolby.origin,
            account: 'epg',
        });
        await channelItemByTitle(page, 'Timezone News').first().click();
        await expectLiveFormatPlaying(page, 'html5');
        await page
            .locator('app-epg-timeline .epg-timeline__block')
            .filter({ hasText: 'Earlier Bulletin' })
            .first()
            .click();
        await expect
            .poll(dolby.programmes, { timeout: 30_000 })
            .toBeGreaterThan(0);
        await expectLiveFormatPlaying(page, 'html5');
        await expect.poll(soundBytes, { timeout: 30_000 }).toBeGreaterThan(0);
        expect(dolby.together()).toEqual([]);
    } finally {
        await closeElectronApp(app);
        dolby.close();
    }
});

/** EXPLORATION: never committed. The pictures of old broadcasts. */
const OLD_PICTURES = {
    normale: ['-c:v', 'libx264', '-preset', 'ultrafast', '-g', '25'],
    entrelacee: [
        ...['-c:v', 'libx264', '-preset', 'veryfast', '-g', '25'],
        ...['-flags', '+ilme+ildct', '-x264-params', 'tff=1'],
    ],
    mpeg2: [
        ...['-c:v', 'mpeg2video', '-b:v', '4M', '-g', '12'],
        ...['-flags', '+ilme+ildct'],
    ],
};
type OldPicture = keyof typeof OLD_PICTURES;
const FFMPEG = ffmpegPath ?? 'ffmpeg';

async function startOldPortal(picture: OldPicture, file: string) {
    const made = spawnSync(
        FFMPEG,
        [
            ...['-y', '-loglevel', 'error', '-i'],
            join(
                __dirname,
                '../../xtream-mock-server/src/fixtures/live.mpegts'
            ),
            ...['-vf', 'scale=720:576,fps=25,setfield=tff', '-pix_fmt'],
            ...['yuv420p', ...OLD_PICTURES[picture]],
            ...['-c:a', 'aac', '-ac', '2', '-f', 'mpegts', file],
        ],
        { windowsHide: true, encoding: 'utf8' }
    );
    if (made.status !== 0) throw new Error(`ffmpeg: ${made.stderr}`);
    const told = spawnSync(FFMPEG, ['-hide_banner', '-i', file], {
        windowsHide: true,
        encoding: 'utf8',
    }).stderr;
    const readable = { 'Access-Control-Allow-Origin': '*' };
    const asked: string[] = [];
    const server = createServer(async (request, response) => {
        const url = new URL(request.url ?? '/', liveFormatMock);
        if (!url.pathname.startsWith('/live/')) {
            const answer = await fetch(
                new URL(`${url.pathname}${url.search}`, liveFormatMock)
            ).catch(() => null);
            response
                .writeHead(answer?.status ?? 502, {
                    'content-type': 'application/json',
                })
                .end(await answer?.text());
            return;
        }
        const [, channel, format] = /(\d+)\.(\w+)$/.exec(url.pathname) ?? [];
        asked.push(url.pathname.split('/').slice(4).join('/'));
        if (format !== 'ts') {
            // The first channel is read by its TS, the others by their list.
            if (channel === '10000') response.writeHead(404, readable).end();
            else
                response
                    .writeHead(200, {
                        ...readable,
                        'content-type': 'application/vnd.apple.mpegurl',
                    })
                    .end(
                        [
                            '#EXTM3U',
                            '#EXT-X-VERSION:3',
                            '#EXT-X-TARGETDURATION:7',
                            '#EXT-X-MEDIA-SEQUENCE:0',
                            ...[0, 1, 2, 3].flatMap((at) => [
                                '#EXT-X-DISCONTINUITY',
                                '#EXTINF:6,',
                                `piece-${at}/${channel}.ts`,
                            ]),
                            '',
                        ].join('\n')
                    );
            return;
        }
        response.writeHead(200, { ...readable, 'content-type': 'video/mp2t' });
        if (url.pathname.includes('/piece-')) {
            response.end(readFileSync(file));
            return;
        }
        const sent = spawn(
            FFMPEG,
            [
                ...['-loglevel', 'error', '-re', '-stream_loop', '-1'],
                ...['-i', file, '-c', 'copy', '-f', 'mpegts', 'pipe:1'],
            ],
            { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] }
        );
        sent.stdout.pipe(response);
        response.once('close', () => sent.kill());
    });
    await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve)
    );
    const { port } = server.address() as AddressInfo;
    return {
        origin: `http://127.0.0.1:${port}`,
        asked,
        made: /Video: .*/.exec(told)?.[0] ?? told.slice(-300),
        close: () => {
            server.close();
            server.closeAllConnections();
        },
    };
}

/** What the screen shows and says, now. */
const look = (page: Page) =>
    page.evaluate(() => {
        const video = document.querySelector<
            HTMLVideoElement & { webkitAudioDecodedByteCount?: number }
        >('app-web-player-view video');
        const seen = video?.getVideoPlaybackQuality();
        const said = (selector: string) =>
            document
                .querySelector(selector)
                ?.textContent?.replace(/\s+/g, ' ')
                .trim()
                .slice(0, 160) ?? '-';
        return [
            video ? `${video.currentTime.toFixed(1)} s` : 'no video',
            `${video?.videoWidth}x${video?.videoHeight}`,
            `frames ${seen?.totalVideoFrames} (${seen?.droppedVideoFrames} dropped)`,
            `sound ${video?.webkitAudioDecodedByteCount}`,
            `ready ${video?.readyState}`,
            `error ${video?.error?.code ?? '-'}`,
            `word: ${said('mat-snack-bar-container')}`,
            `banner: ${said('[data-testid="playback-diagnostic-banner"]')}`,
        ].join(' | ');
    });

test('@electron @xtream EXPLORATION: what the app shows of a channel whose picture is an old broadcast’s', async ({
    dataDir,
}, testInfo) => {
    test.setTimeout(480_000);
    const report: string[] = [];
    const app = await launchElectronApp(dataDir, {
        args: ['--autoplay-policy=no-user-gesture-required'],
    });
    const portals: Awaited<ReturnType<typeof startOldPortal>>[] = [];
    try {
        const page = app.mainWindow;
        await configureLiveFormat(page, 'html5');
        for (const picture of Object.keys(OLD_PICTURES) as OldPicture[]) {
            const portal = await startOldPortal(
                picture,
                testInfo.outputPath(`${picture}.ts`)
            );
            portals.push(portal);
            report.push(`=== ${picture} — ${portal.made}`);
            if (portals.length > 1) {
                await openSettings(page);
                await closeDesktopMini(page);
            }
            await addLiveFormatPortal(page, {
                title: `Old ${picture}`,
                serverUrl: portal.origin,
            });
            for (const [at, by] of ['ts', 'liste'].entries()) {
                await liveChannels(page).nth(at).click();
                for (const second of [2, 4, 6, 8, 12, 16]) {
                    const before = [2, 4, 6, 8, 12, 16].filter(
                        (s) => s < second
                    );
                    await page.waitForTimeout(
                        (second - (before.at(-1) ?? 0)) * 1000
                    );
                    report.push(
                        `${picture}, ${by}, ${second} s: ${await look(page)}`
                    );
                    if (second === 8)
                        await page.screenshot({
                            path: testInfo.outputPath(
                                `${picture}-${by}.png`
                            ),
                        });
                }
                report.push(`asked: ${portal.asked.splice(0).join(' ')}`);
            }
        }
        await page.evaluate((lines) => {
            const paper = document.createElement('pre');
            paper.textContent = lines.join('\n');
            paper.style.cssText =
                'position:fixed;inset:0;z-index:99999;margin:0;padding:8px;background:#fff;color:#000;font:11px/1.35 monospace;white-space:pre-wrap;overflow:hidden';
            (document.querySelector('.cdk-overlay-container') ??
                document.body).append(paper);
        }, report);
        await page.screenshot({ path: testInfo.outputPath('rapport.png') });
    } finally {
        await closeElectronApp(app);
        for (const portal of portals) portal.close();
    }
    expect(report.join('\n')).toBe('');
});
