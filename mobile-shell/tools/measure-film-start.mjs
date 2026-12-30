/** What counting a film's sounds and subtitles first costs its start: from « Lire », on its page in the app, to its first
 * picture, then to the one of two jumps in it, on a simulated phone, a synthetic account and a provider that takes its
 * time to answer. The film has its index at its end, as those of a provider. The same app starts it two ways, changed at
 * runtime in the page only:
 *   before    the app had nothing to count with: the film is asked for in the click itself (FilmAhead)
 *   now       as it is: counted, then played on the very connection it was counted on, and read through the app
 * (Run 52653700890, 30 Dec 2026: counted on a connection of its own, about 100 ms more.) A measure, not a test, never for master. ANDROID_HOME=/path/to/sdk node measure-film-start.mjs emulator-5554
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';

import { _android } from '@playwright/test';

const serial = process.argv[2];
assert.ok(serial?.startsWith('emulator-') && process.env.ANDROID_HOME, 'Set ANDROID_HOME and pass an emulator serial.');
const STARTED = performance.now();
/** GitHub's script cuts a measure at 900 s: what is measured by then is said. */
const LAST_START_MS = 780_000;
const APP = 'aurora.app';
const adb = (...args) =>
    execFileSync(join(process.env.ANDROID_HOME, 'platform-tools/adb'), ['-s', serial, ...args], { encoding: 'utf8', timeout: 30000, maxBuffer: 64 * 1024 * 1024 }).trim();

const WAYS = ['before', 'now'];
/** How long the provider takes to answer, one after the other in each round: cut by the time, both are measured as much. */
const DELAYS = [160]; // 0 too in run 52672375141: 162 and 171 ms more, for a provider that never waits
const ROUNDS = 40;
/** Fewer pairs than this at one of them, or more failures: nothing is said, and the run is red. */
const ENOUGH = 8;
const FAILURES = 3;
const WARM = ['before', 'now', 'before', 'now'];
const FILMS = WARM.length + ROUNDS * DELAYS.length * WAYS.length;
/** In seconds, one after the other: past what is read ahead, then back. */
const JUMPS = [45, 20];

/** One sound, no subtitle, that the page reads by itself. In a file: its index can only be written so. A whole picture every two
 * seconds, as a film has: at ten, a jump measured the emulator decoding the seconds before it (4.4 s each way, run 52667076502). */
const folder = mkdtempSync(join(tmpdir(), 'film-start-'));
execFileSync(
    createRequire(import.meta.url)('ffmpeg-static'),
    [
        ...['-hide_banner', '-loglevel', 'error'],
        ...['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000'],
        ...['-c:v', 'libvpx', '-deadline', 'realtime', '-g', '50', '-b:v', '2M', '-c:a', 'libopus', '-t', '60', '-f', 'matroska', join(folder, 'film.mkv')],
    ],
    { timeout: 180000 }
);
const bytes = readFileSync(join(folder, 'film.mkv'));
rmSync(folder, { recursive: true });
assert.ok(bytes.lastIndexOf(Buffer.from([0x1c, 0x53, 0xbb, 0x6b])) > bytes.length / 2, 'the film has no index at its end');

const ACCOUNT = { username: 'synthetic-account', password: 'synthetic-secret' };
const films = Array.from({ length: FILMS }, (_, at) => ({
    ...{ num: at + 1, name: `Synthetic film ${String(at + 1).padStart(3, '0')}`, stream_type: 'movie' },
    ...{ stream_id: 20001 + at, stream_icon: '', rating: '7.5', rating_5based: 3.8 },
    ...{ added: '1700000000', category_id: '201', custom_sid: '' },
    ...{ container_extension: 'mkv', direct_source: '' },
}));
function answer(action, vodId) {
    const now = Math.floor(Date.now() / 1000);
    switch (action) {
        case 'get_vod_categories':
            return [{ category_id: '201', category_name: 'Films', parent_id: 0 }];
        case 'get_vod_streams':
            return films;
        case 'get_vod_info':
            return {
                info: {
                    ...{ plot: 'A synthetic film.', duration: '00:01:00' },
                    audio: { codec_name: 'opus', channels: 1 },
                    video: { codec_name: 'vp8', width: 640, height: 360 },
                },
                movie_data: films.find((one) => one.stream_id === vodId),
            };
        case null:
        case 'get_account_info':
            return {
                user_info: {
                    ...{ ...ACCOUNT, auth: 1, status: 'Active', message: '' },
                    ...{ exp_date: String(now + 86400 * 365), is_trial: '0', active_cons: '0', max_connections: '1' },
                    created_at: String(now - 86400 * 365),
                    allowed_output_formats: ['m3u8', 'ts'],
                },
                server_info: { url: '127.0.0.1', port, server_protocol: 'http', timezone: 'UTC', timestamp_now: now },
            };
        default:
            return [];
    }
}

let port;
let delay = 0;
/** Who asked for a film, since the last start. */
let asked = [];
const server = createServer(async (req, res) => {
    const { pathname, searchParams } = new URL(req.url, 'http://provider');
    if (pathname === '/player_api.php') {
        res.writeHead(200, { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' });
        res.end(JSON.stringify(answer(searchParams.get('action'), Number(searchParams.get('vod_id')))));
        return;
    }
    if (!pathname.startsWith('/movie/')) {
        res.writeHead(404, { 'Access-Control-Allow-Origin': '*' }).end();
        return;
    }
    asked.push(req.headers['sec-fetch-dest'] === 'video' ? 'page' : 'app');
    // As his provider: each film is a connection of its own.
    res.shouldKeepAlive = false;
    if (delay) await wait(delay);
    if (res.destroyed) return;
    const { range } = req.headers;
    const from = Number(/^bytes=(\d+)-/.exec(range ?? '')?.[1] ?? 0);
    res.writeHead(range ? 206 : 200, {
        'Content-Type': 'video/x-matroska',
        'Content-Length': bytes.length - from,
        ...(range && { 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${from}-${bytes.length - 1}/${bytes.length}` }),
    });
    res.end(bytes.subarray(from));
});

const PC = 'synthetic-pc';
const BASE = `iptvnator-server:${PC}`;
const LINK = 'iptvnator:source-server';
const id = `synthetic-${Date.now()}`;
const PLAY = '[data-testid="vod-primary-action"]';
let phone;
let page;
let reloads = 0;

const opened = () =>
    page.waitForFunction(() => window.AuroraPhone && !document.getElementById('initial-splash'), null, { timeout: 60000 });
const press = (selector) =>
    page
        .locator(selector)
        .first()
        .evaluate((one) => one.click(), null, { timeout: 10000 });
const playlists = (change) =>
    page.evaluate(
        ([name, { put, remove }]) =>
            new Promise((resolve, reject) => {
                const base = indexedDB.open(name, 1);
                base.onerror = () => reject(base.error);
                base.onsuccess = () => {
                    const write = base.result.transaction('playlists', 'readwrite');
                    if (put) write.objectStore('playlists').put(put);
                    if (remove) write.objectStore('playlists').delete(remove);
                    write.oncomplete = () => resolve(base.result.close());
                    write.onabort = () => reject(write.error);
                };
            }),
        [BASE, change]
    );
async function openAccount() {
    await page.evaluate(([key, link]) => localStorage.setItem(key, link), [LINK, JSON.stringify({ apiUrl: `http://127.0.0.1:${port}/pc`, instanceId: PC })]);
    await page.reload();
    await opened();
    const account = { _id: id, title: 'Synthetic account', ...ACCOUNT, serverUrl: `http://127.0.0.1:${port}`, xtreamContentTypes: ['movie'], importDate: new Date().toISOString() };
    await playlists({ put: account });
    await page.goto(new URL(`/workspace/xtreams/${id}/vod`, page.url()).href);
    await opened();
    await page.locator('app-grid-list .grid-list__grid > mat-card').first().waitFor({ timeout: 60000 });
    await wait(2000);
}

const isThere = ({ stream_id, name }, timeout) =>
    page.waitForFunction(
        ([end, name, play]) =>
            location.pathname.endsWith(end) &&
            document.body.innerText.includes(name) &&
            [...document.querySelectorAll(play)].some((one) => one.getClientRects().length && !one.disabled),
        [`/${stream_id}`, name, PLAY],
        { timeout }
    );
/** Its page, in the app as it is: read again only when the router does not follow. */
async function openSheet(film) {
    const path = `/workspace/xtreams/${id}/vod/201/${film.stream_id}`;
    await page.evaluate((path) => {
        history.pushState({}, '', path);
        dispatchEvent(new PopStateEvent('popstate', { state: {} }));
    }, path);
    try {
        await isThere(film, 10000);
    } catch {
        reloads++;
        await page.goto(new URL(path, page.url()).href);
        await opened();
        await isThere(film, 30000);
    }
    await wait(1200);
}

/** « Lire », in one of the two ways; from the click, in ms. */
const start = (way) =>
    page.evaluate(
        ({ way, play }) =>
            new Promise((resolve, reject) => {
                const app = window.AuroraPhone;
                window.realCount ??= app.filmLanguages;
                app.filmLanguages = way === 'before' ? undefined : window.realCount;

                const times = {};
                window.filmSaid = [];
                const seen = new WeakSet();
                const create = document.createElement;
                let from = 0;
                const since = (at = performance.now()) => Math.round(at - from);
                const end = (how, value) => {
                    clearTimeout(late);
                    document.createElement = create;
                    how(value);
                };
                const watch = (video) => {
                    if (seen.has(video)) return;
                    seen.add(video);
                    // Why the page's player lets go of it, if it does: Android's takes it then.
                    for (const event of ['error', 'emptied', 'stalled'])
                        video.addEventListener(event, () =>
                            window.filmSaid.push(
                                `${event} at ${since()} ms, ${video.currentTime.toFixed(1)} s, ${video.error?.message ?? 'no error'}, sound ${video.webkitAudioDecodedByteCount}, pictures ${video.webkitDecodedFrameCount}`
                            )
                        );
                    video.addEventListener('loadeddata', () => (times.data ??= since()));
                    video.requestVideoFrameCallback((now) => {
                        times.picture = since(now);
                        times.relayed = video.currentSrc.startsWith(location.origin);
                        times.android = video.hasAttribute('data-phone-film-glass');
                        end(resolve, times);
                    });
                };
                const late = setTimeout(() => {
                    const video = document.querySelector('app-html-video-player video');
                    const state = video && { src: video.currentSrc.slice(0, 60), ready: video.readyState, network: video.networkState, error: video.error?.message, android: video.hasAttribute('data-phone-film-glass') };
                    end(reject, new Error(`no picture: ${JSON.stringify({ times, state })}`));
                }, 20000);
                document.createElement = function (name, ...rest) {
                    const made = create.call(this, name, ...rest);
                    if (/^video$/i.test(name)) watch(made);
                    return made;
                };
                const look = () => {
                    if (times.picture !== undefined) return;
                    const video = document.querySelector('app-html-video-player video');
                    if (!video) return requestAnimationFrame(look);
                    times.player = since();
                    watch(video);
                };
                const button = [...document.querySelectorAll(play)].find((one) => one.getClientRects().length && !one.disabled);
                from = performance.now();
                button.click();
                look();
            }),
        { way, play: PLAY }
    );

/** A jump in it, from the gesture to its picture there, in ms. */
const jump = (to) =>
    page.evaluate(
        (to) =>
            new Promise((resolve, reject) => {
                const video = document.querySelector('app-html-video-player video');
                const from = performance.now();
                const late = setTimeout(() => {
                    const state = { at: video.currentTime, ready: video.readyState, network: video.networkState, error: video.error?.message };
                    reject(new Error(`no picture at ${to} s: ${JSON.stringify(state)}`));
                }, 20000);
                const look = (now, { mediaTime }) => {
                    if (Math.abs(mediaTime - to) > 2) return video.requestVideoFrameCallback(look);
                    clearTimeout(late);
                    resolve(Math.round(now - from));
                };
                video.requestVideoFrameCallback(look);
                video.currentTime = to;
            }),
        to
    );

async function close() {
    await press('[data-testid="inline-player-phone-back"]');
    const mini = page.locator('app-inline-player-mini');
    await mini.waitFor({ timeout: 10000 });
    if (!(await page.locator('[data-testid="mini-close"]').count())) await mini.click({ timeout: 5000 });
    await press('[data-testid="mini-close"]');
    await page.waitForFunction(() => !document.querySelector('app-html-video-player'), null, { timeout: 10000 });
    await wait(300);
}

const failures = [];
let next = 0;
async function measure(way) {
    const film = films[next++];
    let times;
    let who;
    const jumps = [];
    try {
        await openSheet(film);
        asked = [];
        times = await start(way);
        await wait(400);
        who = asked.join('+');
        asked = [];
        for (const to of JUMPS) {
            jumps.push(await jump(to));
            await wait(400);
        }
        const forJumps = asked.join('+') || 'nobody';
        await close();
        return { way, who, jumps, forJumps, ...times };
    } catch (error) {
        const shown = await page.evaluate(() => `${location.pathname} | ${(window.filmSaid ?? []).join(' ; ') || 'its player said nothing'}`).catch(() => 'the page is gone');
        failures.push(`${way}, film ${film.stream_id}, ${times ? `started in ${times.picture} ms, then` : 'never started,'} asked ${asked.join('+') || 'by nobody'}: ${String(error.message).split('\n')[0].slice(0, 260)} | ${shown}`);
        await page.goto(new URL(`/workspace/xtreams/${id}/vod`, page.url()).href).catch(() => {});
        await opened().catch(() => {});
        // Its start was measured before what failed.
        return times && who ? { way, who, jumps, forJumps: 'cut short', ...times } : null;
    }
}

const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b);
    const half = sorted.length >> 1;
    return sorted.length % 2 ? sorted[half] : Math.round((sorted[half - 1] + sorted[half]) / 2);
};
const spread = (values) => (values.length ? `${median(values)} (${Math.min(...values)} to ${Math.max(...values)})` : 'nothing');

const measured = [];
try {
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    port = adb('reverse', 'tcp:0', `tcp:${server.address().port}`);
    adb('shell', 'am', 'start', '-W', '-n', `${APP}/fr.aurora.telephone.ui.MainActivity`);
    phone = (await _android.devices({ omitDriverInstall: true })).find((one) => one.serial() === serial);
    assert.ok(phone, 'Emulator was not found.');
    page = await (await phone.webView({ pkg: APP })).page();
    await opened();
    await openAccount();
    for (const way of WARM) console.log(`to warm up, not counted: ${JSON.stringify(await measure(way))}`);
    const over = () => performance.now() - STARTED > LAST_START_MS || failures.length > 12;
    for (let round = 0; round < ROUNDS && !over(); round++) {
        // Which goes first changes every round, and which delay every other one.
        const order = round % 2 ? [...WAYS].reverse() : WAYS;
        for (const answersIn of round % 4 < 2 ? DELAYS : [...DELAYS].reverse()) {
            delay = answersIn;
            const done = {};
            for (const way of order) if (!over()) done[way] = await measure(way);
            measured.push({ delay, done });
            console.log(`${delay} ms, round ${round + 1}: ${WAYS.map((way) => `${way} ${done[way]?.picture ?? '-'}`).join(', ')}`);
        }
    }
} catch (error) {
    failures.push(`STOPPED: ${error.stack}`);
} finally {
    await playlists({ remove: id }).catch(() => {});
    await page?.evaluate((link) => localStorage.removeItem(link), LINK).catch(() => {});
    await phone?.close().catch(() => {});
    if (port) adb('reverse', '--remove', `tcp:${port}`);
    server.closeAllConnections();
    server.close();
}

console.log(`Android ${adb('shell', 'getprop', 'ro.build.version.release')}, a film of ${bytes.length} bytes, ${next} starts, ${reloads} pages read again, ${failures.length} failed, ${Math.round((performance.now() - STARTED) / 1000)} s`);
for (const failure of failures.slice(0, 6)) console.log(`failed: ${failure}`);
const numbers = (values) => values.filter(Number.isFinite);
const short = [];
for (const answersIn of DELAYS) {
    const rounds = measured.filter((one) => one.delay === answersIn).map(({ done }) => done);
    const pairs = rounds.filter((done) => WAYS.every((way) => done[way])).length;
    if (pairs < ENOUGH) short.push(`${pairs} pairs at ${answersIn} ms`);
    console.log(`THE PROVIDER ANSWERS IN ${answersIn} ms: from « Lire » to the first picture, in ms, ${pairs} pairs`);
    for (const way of WAYS) {
        const all = rounds.map((done) => done[way]).filter(Boolean);
        const more = rounds.filter((done) => done[way] && done.before).map((done) => done[way].picture - done.before.picture);
        const whose = [...new Set(all.map(({ who, relayed, android }) => `${who}${relayed ? ', through the app' : ''}${android ? ', ANDROID' : ''}`))].join(' / ');
        console.log(`${way}: ${spread(all.map((one) => one.picture))}; more than before, in its round: ${way === 'before' ? '-' : spread(more)}; its player drawn at ${spread(all.map((one) => one.player))}; ${all.length} starts, asked by ${whose}`);
        console.log(`  each: ${all.map((one) => one.picture).join(' ')}`);
        for (const [at, to] of JUMPS.entries()) {
            const later = numbers(rounds.filter((done) => done[way] && done.before).map((done) => done[way].jumps[at] - done.before.jumps[at]));
            console.log(`  jump to ${to} s: ${spread(numbers(all.map((one) => one.jumps[at])))}; more than before, in its round: ${way === 'before' ? '-' : `${spread(later)}, ${later.length} pairs`}`);
        }
        console.log(`  the jumps asked by ${[...new Set(all.map((one) => one.forJumps))].join(' / ')}`);
    }
}
// It said « JUSTE » of 13 starts all failed (run 52667076502, Android 16): too few is red now.
if (failures.length > FAILURES) short.push(`${failures.length} failures`);
if (short.length) console.log(`NOT ENOUGH TO SAY ANYTHING: ${short.join(', ')}`);
// The driver of the phone may keep the program open.
process.exit(short.length ? 1 : 0);
