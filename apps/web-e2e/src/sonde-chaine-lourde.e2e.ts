import { execFileSync } from 'node:child_process';
import { m3uChannels } from './m3u-channels.helpers';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures';
import { configureMockProviderBackend } from './provider-target-route';
import { selectWebPlayer } from './xtream-series-playback.fixture';
import { openAddPlaylist } from './workspace-bar.helpers';

const banner = '[data-test-id="playback-diagnostic-banner"]';

interface MediaCounters {
    __failurePanelSeen?: boolean;
    __emptied?: number;
    __playingAfterEmptied?: number;
    /** How long its picture had been still when it was opened again. */
    __stillForMs?: number;
}

test.use({
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required'] },
    serviceWorkers: 'block',
});

test.skip(
    ({ browserName }) => browserName !== 'chromium',
    'media assertions target Chromium'
);

async function startChannel(page: Page, url: string) {
    await configureMockProviderBackend(page);
    await selectWebPlayer(page, 'HTML5 video player');
    // Whether the failure panel ever appeared, even for a moment, and the
    // element's reloads (media events do not bubble: caught while capturing).
    await page.addInitScript((selector) => {
        const counters = window as unknown as MediaCounters;
        let emptiedSincePlaying = false;
        document.addEventListener(
            'emptied',
            () => {
                counters.__emptied = (counters.__emptied ?? 0) + 1;
                emptiedSincePlaying = true;
            },
            true
        );
        document.addEventListener(
            'playing',
            () => {
                if (!emptiedSincePlaying) return;
                emptiedSincePlaying = false;
                counters.__playingAfterEmptied =
                    (counters.__playingAfterEmptied ?? 0) + 1;
            },
            true
        );
        new MutationObserver(() => {
            if (document.querySelector(selector))
                counters.__failurePanelSeen = true;
        }).observe(document, { childList: true, subtree: true });
    }, banner);
    await page.goto('/');
    await openAddPlaylist(page);
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('radio', { name: /Raw m3u text/ }).click();
    await dialog
        .locator('textarea')
        .fill(`#EXTM3U\n#EXTINF:-1,Live recovery\n${url}`);
    await dialog
        .getByRole('button', { name: 'Add playlist', exact: true })
        .click();
    await m3uChannels(page).first().click();
    return page.locator('app-html-video-player video');
}

const counters = (page: Page) =>
    page.evaluate(() => {
        const c = window as unknown as MediaCounters;
        return {
            failurePanelSeen: c.__failurePanelSeen ?? false,
            emptied: c.__emptied ?? 0,
            playingAfterEmptied: c.__playingAfterEmptied ?? 0,
        };
    });

const currentTime = (video: ReturnType<Page['locator']>) =>
    video.evaluate((v: HTMLVideoElement) => v.currentTime);

/** SONDE: a live list of three pieces of ten seconds, each a real ten seconds. */
async function serveWeighedChannel(megabits: number) {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ffmpeg = require('ffmpeg-static') as string;
    const seconds = 10;
    const piece = execFileSync(
        ffmpeg,
        [
            ...['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i'],
            `testsrc2=size=640x360:rate=25:duration=${seconds},noise=alls=100:allf=t`,
            ...['-f', 'lavfi', '-i'],
            `sine=frequency=440:sample_rate=48000:duration=${seconds}`,
            ...['-c:v', 'libx264', '-preset', 'ultrafast', '-g', '50'],
            ...['-pix_fmt', 'yuv420p', '-sc_threshold', '0'],
            ...['-b:v', `${megabits}M`, '-minrate', `${megabits}M`],
            ...['-maxrate', `${megabits}M`, '-bufsize', `${megabits}M`],
            ...['-c:a', 'aac', '-b:a', '96k', '-f', 'mpegts', 'pipe:1'],
        ],
        { maxBuffer: 200e6 }
    );
    const asked: string[] = [];
    const startedAt = Date.now();
    const cors = {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Headers': '*',
    };
    const server = createServer((request, response) => {
        const name = (request.url ?? '').split('/').pop() ?? '';
        if (request.method === 'OPTIONS') {
            response.writeHead(204, cors).end();
            return;
        }
        if (!name.endsWith('.m3u8')) {
            const at = Math.round((Date.now() - startedAt) / 1000);
            asked.push(`${name.replace(/\D/gu, '')}@${at}s`);
            response
                .writeHead(200, { ...cors, 'Content-Type': 'video/mp2t' })
                .end(piece);
            return;
        }
        const first = Math.floor((Date.now() - startedAt) / 1000 / seconds);
        const lines = [
            '#EXTM3U',
            '#EXT-X-VERSION:3',
            `#EXT-X-TARGETDURATION:${seconds}`,
            `#EXT-X-MEDIA-SEQUENCE:${first}`,
            `#EXT-X-DISCONTINUITY-SEQUENCE:${first}`,
            ...[first, first + 1, first + 2].flatMap((index) => [
                '#EXT-X-DISCONTINUITY',
                `#EXTINF:${seconds}.0,`,
                `segment-${index}.ts`,
            ]),
        ];
        response
            .writeHead(200, {
                ...cors,
                'Content-Type': 'application/vnd.apple.mpegurl',
                'Cache-Control': 'no-store',
            })
            .end(`${lines.join('\n')}\n`);
    });
    await new Promise<void>((resolve) =>
        server.listen(0, '127.0.0.1', resolve)
    );
    const { port } = server.address() as AddressInfo;
    return {
        asked,
        megabits: (piece.length * 8) / seconds / 1e6,
        url: `http://127.0.0.1:${port}/live.m3u8`,
        close: () => {
            server.closeAllConnections();
            server.close();
        },
    };
}

interface Seen {
    at: number;
    what: string;
}

for (const [weight, megabits] of [
    ['heavy', 25],
    ['light', 1],
] as const) {
    test(`@web SONDE a ${weight} channel left in pause for two minutes, then played`, async ({
        page,
    }, testInfo) => {
        test.setTimeout(420_000);
        const channel = await serveWeighedChannel(megabits);
        const ahead = () =>
            video.evaluate((v: HTMLVideoElement) =>
                Array.from({ length: v.buffered.length }, (_, i) =>
                    [v.buffered.start(i), v.buffered.end(i)]
                        .map((s) => (s - v.currentTime).toFixed(0))
                        .join('..')
                ).join(' ')
            );
        const video = await startChannel(page, channel.url);
        try {
            await expect
                .poll(() => currentTime(video), { timeout: 60_000 })
                .toBeGreaterThan(1);
            await page.waitForTimeout(3_000);
            await video.evaluate((v: HTMLVideoElement) => v.pause());
            const held: string[] = [];
            for (let s = 0; s < 110; s += 10) {
                await page.waitForTimeout(10_000);
                held.push(`${s + 10}s: ${await ahead()}`);
            }
            await video.evaluate((v: HTMLVideoElement) => {
                const seen: Seen[] = [];
                const from = performance.now();
                const say = (what: string, now = performance.now()) =>
                    seen.push({ at: Math.round(now - from), what });
                for (const type of ['waiting', 'playing', 'seeking', 'emptied'])
                    v.addEventListener(type, () => say(type));
                const pictures = () =>
                    v.getVideoPlaybackQuality().totalVideoFrames;
                let count = pictures();
                let place = v.currentTime;
                let still = from;
                setInterval(() => {
                    const now = performance.now();
                    const jump = v.currentTime - place;
                    if (Math.abs(jump) > 2) say(`JUMP ${jump.toFixed(1)}s`);
                    place = v.currentTime;
                    if (pictures() === count) return;
                    count = pictures();
                    if (now - still > 300)
                        say(`STILL ${Math.round(now - still)}`, still);
                    still = now;
                }, 50);
                Object.assign(window, { __seen: seen });
                void v.play();
            });
            for (let s = 0; s < 100; s += 10) {
                await page.waitForTimeout(10_000);
                held.push(`+${s + 10}s: ${await ahead()}`);
            }
            await page.screenshot({
                animations: 'disabled',
                path: testInfo.outputPath(`sonde-${weight}.png`),
            });
            const seen = await page.evaluate(
                () => (window as unknown as { __seen: Seen[] }).__seen
            );
            const longest = Math.max(
                0,
                ...seen.map(({ what }) => Number(what.split('STILL ')[1] ?? 0))
            );
            const told = [
                `${weight} ${channel.megabits.toFixed(1)} Mb/s`,
                `LONGEST ${longest} ms`,
                `SEEN ${seen.map((x) => `${x.at}:${x.what}`).join(', ')}`,
                `HELD ${held.join(' | ')}`,
                `ASKED ${channel.asked.join(' ')}`,
                `NOW ${JSON.stringify(await counters(page))}`,
            ].join(' | ');
            // Always red: what it saw is only told by a failure.
            throw new Error(told);
        } finally {
            channel.close();
        }
    });
}
