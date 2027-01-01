/** Takes up to 900 s. */
/** What the app asks, draws and keeps, counted at each version (APK-MOBILE.md, 3.33). On a test emulator
 * with the app installed:
 * ANDROID_HOME=/path/to/sdk node mobile-shell/tests/android-counts.mjs emulator-5554
 *
 * One path, as a user would take it, on a synthetic account of 320 films: Home, Films down to its end,
 * one film, back, then Home again in airplane mode (4.41). An emulator tells counts, never times: requests, bytes, pictures drawn, cards kept in
 * the page. One count that moves refuses the version. The memory is only said here: one reading lies,
 * tools/judge-memory.mjs judges twelve of them, at night.
 *
 * Counted elsewhere: the app hidden (android-asleep.mjs), the posters kept once the app is closed
 * (android-poster-cache.mjs), the app's own weight (tools/check-apk.mjs).
 */
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { once } from 'node:events';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { crc32, deflateSync } from 'node:zlib';
import { _android } from '@playwright/test';
import { build } from 'esbuild';

const serial = process.argv[2];
assert.ok(
    serial?.startsWith('emulator-') && process.env.ANDROID_HOME,
    'Set ANDROID_HOME and pass an emulator serial.'
);

const FILMS = 320;
/** « 300 titres descendus » : what must go by under the finger. */
const TITLES_SEEN = 300;
/** Cards in the page at any one time (3.28). */
const CARDS_BELOW = 45;
const STILL_SECONDS = 10;
/** AppUpdate.LOOK_DELAY_MS, and the answer: once an hour, the app looks for a newer version. */
const LOOKED_SECONDS = 14;

const adb = (...args) =>
    execFileSync(
        join(process.env.ANDROID_HOME, 'platform-tools/adb'),
        ['-s', serial, ...args],
        { encoding: 'utf8', timeout: 60000, maxBuffer: 64 * 1024 * 1024 }
    ).trim();
const key = (code) => adb('shell', 'input', 'keyevent', String(code));
/** From Android 17, this computer is on the phone's local network, which only the trial app may ask for
 * (android/app/src/trial). Ours never does: no other test gives it. */
const localNetwork = (verb) =>
    Number(adb('shell', 'getprop', 'ro.build.version.sdk')) >= 37 &&
    adb(
        'shell',
        'pm',
        verb,
        'aurora.app',
        'android.permission.ACCESS_LOCAL_NETWORK'
    );
const HOME_KEY = 3;
const BACK = 4;
const WAKE = 224;

/** Polls until `right(value)`, and says the last value otherwise. */
async function until(read, right, message, tries = 80) {
    let value;
    for (let attempt = 0; attempt < tries; attempt++) {
        value = await read();
        if (right(value)) return value;
        await delay(250);
    }
    assert.fail(`${message} Last read: ${JSON.stringify(value)}`);
}

// ------------------------------------------------------------- the provider
/** Drawn, it weighs what a real poster does (600 × 900, 2 MB); on the way, almost nothing: what is
 * counted here is what the list asks for again, not what the phone has room to keep. */
const POSTER = (() => {
    const [width, height] = [600, 900];
    const chunk = (kind, bytes) => {
        const named = Buffer.concat([Buffer.from(kind), bytes]);
        const size = Buffer.alloc(4);
        size.writeUInt32BE(bytes.length);
        const sum = Buffer.alloc(4);
        sum.writeUInt32BE(crc32(named));
        return Buffer.concat([size, named, sum]);
    };
    const head = Buffer.alloc(13);
    head.writeUInt32BE(width, 0);
    head.writeUInt32BE(height, 4);
    head.set([8, 2], 8); // Eight bits, red green blue.
    const rows = Buffer.alloc((1 + width * 3) * height);
    for (let y = 0; y < height; y++) {
        const start = y * (1 + width * 3) + 1;
        for (let x = 0; x < width; x++) {
            rows.set([y & 255, y >> 2, 90], start + x * 3);
        }
    }
    return Buffer.concat([
        Buffer.from('89504e470d0a1a0a', 'hex'),
        chunk('IHDR', head),
        chunk('IDAT', deflateSync(rows)),
        chunk('IEND', Buffer.alloc(0)),
    ]);
})();
const CLIP = readFileSync(new URL('../devserver/clip.webm', import.meta.url));

const ACCOUNT = { username: 'synthetic-account', password: 'synthetic-secret' };
/** What the provider was asked for, never the account: « get_vod_streams », « /poster/12.png ». */
let asked = [];
let lastAsked = 0;
/** Asked from outside the phone, for the byte counter alone: never one of the provider's. */
const OUTSIDE = '/outside.png';
let site = '';

const category = (id, name) => ({
    category_id: id,
    category_name: name,
    parent_id: 0,
});
const films = () =>
    Array.from({ length: FILMS }, (_, index) => ({
        num: index + 1,
        name: `Synthetic film ${String(index + 1).padStart(3, '0')}`,
        stream_type: 'movie',
        stream_id: 20001 + index,
        stream_icon: `${site}/poster/${index + 1}.png`,
        rating: '7.5',
        rating_5based: 3.8,
        added: String(1700000000 - index * 60),
        category_id: String(201 + (index % 8)),
        container_extension: 'mp4',
        custom_sid: '',
        direct_source: '',
    }));
const channels = () =>
    Array.from({ length: 6 }, (_, index) => ({
        num: index + 1,
        name: `Synthetic channel ${index + 1}`,
        stream_type: 'live',
        stream_id: 10001 + index,
        stream_icon: '',
        epg_channel_id: '',
        added: '1700000000',
        category_id: '101',
        custom_sid: '',
        tv_archive: 0,
        direct_source: '',
        tv_archive_duration: 0,
    }));
const series = () =>
    Array.from({ length: 6 }, (_, index) => ({
        num: index + 1,
        name: `Synthetic series ${index + 1}`,
        series_id: 30001 + index,
        cover: '',
        plot: '',
        genre: '',
        releaseDate: '2020-01-01',
        last_modified: '1700000000',
        rating: '8',
        rating_5based: 4,
        backdrop_path: [],
        category_id: '301',
    }));
const signedIn = () => {
    const now = Math.floor(Date.now() / 1000);
    return {
        user_info: {
            ...ACCOUNT,
            message: '',
            auth: 1,
            status: 'Active',
            exp_date: String(now + 86400 * 365),
            is_trial: '0',
            active_cons: '0',
            created_at: String(now - 86400 * 365),
            max_connections: '1',
            allowed_output_formats: ['m3u8', 'ts'],
        },
        server_info: {
            url: '127.0.0.1',
            port: new URL(site).port,
            https_port: '',
            server_protocol: 'http',
            rtmp_port: '',
            timezone: 'UTC',
            timestamp_now: now,
            time_now: new Date().toISOString().replace('T', ' ').slice(0, 19),
        },
    };
};
function answer(action, query) {
    const inCategory = (rows) =>
        query.get('category_id')
            ? rows.filter((row) => row.category_id === query.get('category_id'))
            : rows;
    switch (action) {
        case 'account':
        case 'get_account_info':
            return signedIn();
        case 'get_vod_categories':
            return Array.from({ length: 8 }, (_, index) =>
                category(String(201 + index), `Films ${index + 1}`)
            );
        case 'get_vod_streams':
            return inCategory(films());
        case 'get_vod_info': {
            const film =
                films().find(
                    ({ stream_id }) => String(stream_id) === query.get('vod_id')
                ) ?? films()[0];
            return {
                info: {
                    movie_image: film.stream_icon,
                    plot: 'A synthetic film.',
                    duration: '01:30:00',
                    rating: '7.5',
                },
                movie_data: film,
            };
        }
        case 'get_live_categories':
            return [category('101', 'Synthetic channels')];
        case 'get_live_streams':
            return inCategory(channels());
        case 'get_series_categories':
            return [category('301', 'Synthetic series')];
        case 'get_series':
            return inCategory(series());
        case 'get_short_epg':
        case 'get_simple_data_table':
            return { epg_listings: [] };
        default:
            return [];
    }
}

const provider = createServer((req, res) => {
    const { pathname, searchParams } = new URL(req.url, 'http://provider');
    const send = (type, body, more = {}) => {
        res.writeHead(more.status ?? 200, {
            'Content-Type': type,
            'Content-Length': body.length,
            'Access-Control-Allow-Origin': '*',
            ...more.headers,
        });
        res.end(body);
    };
    if (pathname !== OUTSIDE) lastAsked = Date.now();
    if (pathname === '/player_api.php') {
        const action = searchParams.get('action') || 'account';
        asked.push(action);
        const whole = searchParams.get('username') === BIG && !searchParams.get('category_id') && wholeLists()[action];
        if (whole) return send('application/json', whole);
        const body = JSON.stringify(answer(action, searchParams));
        return send('application/json', Buffer.from(body));
    }
    if (pathname === OUTSIDE) {
        // Closed at once: left open, node closes it 6 s later, and Android counts those bytes too,
        // in the very seconds when nothing may leave.
        return send('image/png', POSTER, { headers: { Connection: 'close' } });
    }
    if (pathname.startsWith('/poster/')) {
        asked.push(pathname);
        return send('image/png', POSTER, {
            headers: { 'Cache-Control': 'public, max-age=31536000' },
        });
    }
    if (pathname.startsWith('/movie/')) {
        asked.push('film');
        // As a real provider: a player asks for a part, and gets that part.
        const part = /bytes=(\d+)-(\d*)/.exec(req.headers.range ?? '');
        if (!part) {
            return send('video/webm', CLIP, {
                headers: { 'Accept-Ranges': 'bytes' },
            });
        }
        const from = Number(part[1]);
        const to = Math.min(Number(part[2] || CLIP.length), CLIP.length - 1);
        return send('video/webm', CLIP.subarray(from, to + 1), {
            status: 206,
            headers: {
                'Accept-Ranges': 'bytes',
                'Content-Range': `bytes ${from}-${to}/${CLIP.length}`,
            },
        });
    }
    asked.push(pathname);
    res.writeHead(404).end();
});
provider.listen(0, '127.0.0.1');
await once(provider, 'listening');

// ------------------------------------------------------- what Android counts
const uid = /uid:(\d+)/.exec(
    adb('shell', 'pm', 'list', 'packages', '-U', 'aurora.app')
)?.[1];
assert.ok(uid, 'The app is not installed.');

/** Received and sent since the counters were last emptied; what stays inside the phone is not there. */
const bytes = () =>
    adb('shell', 'dumpsys', 'batterystats', '--checkin', 'aurora.app')
        .split(/\r?\n/)
        .map((line) => line.split(','))
        .filter((parts) => parts[1] === uid && parts[3] === 'nt')
        .flatMap((parts) => parts.slice(4, 8))
        .reduce((sum, value) => sum + (Number(value) || 0), 0);
const forgetBytes = () => adb('shell', 'dumpsys', 'batterystats', '--reset');

/** Pictures the app drew since `forgetPictures()`. */
const pictures = () => {
    const said = adb('shell', 'dumpsys', 'gfxinfo', 'aurora.app');
    const count = /Total frames rendered: (\d+)/.exec(said)?.[1];
    assert.ok(count, 'Android must say how many pictures the app drew.');
    return Number(count);
};
const forgetPictures = () =>
    adb('shell', 'dumpsys', 'gfxinfo', 'aurora.app', 'reset');

/** Megabytes held by the app and by its page's own process (PSS), once steady. */
async function memory() {
    const read = () => {
        const held = { app: 0, page: 0 };
        for (const line of adb('shell', 'ps', '-A', '-o', 'PID,ARGS').split(
            '\n'
        )) {
            const [pid, name = ''] = line.trim().split(/\s+/);
            const whose =
                name === 'aurora.app'
                    ? 'app'
                    : name.includes(':sandboxed_process')
                      ? 'page'
                      : null;
            if (!whose) continue;
            const said = adb('shell', 'dumpsys', 'meminfo', pid);
            held[whose] +=
                Number(/TOTAL PSS:\s+(\d+)/.exec(said)?.[1] ?? 0) / 1024;
        }
        return held;
    };
    let before = read();
    for (let attempt = 0; attempt < 6; attempt++) {
        await delay(1500);
        const now = read();
        const moved =
            Math.abs(now.app - before.app) + Math.abs(now.page - before.page);
        before = now;
        if (moved < 2) break;
    }
    assert.ok(before.app && before.page, 'Both processes must be read.');
    return { app: Math.round(before.app), page: Math.round(before.page) };
}

// ------------------------------------------------------------- the app's page
let device;
let page;
let reversed;
let openedAt = 0;

async function openApp() {
    adb(
        'shell',
        'am',
        'start',
        '-W',
        '-n',
        'aurora.app/fr.aurora.telephone.ui.MainActivity'
    );
    openedAt = Date.now();
    device = (await _android.devices({ omitDriverInstall: true })).find(
        (value) => value.serial() === serial
    );
    assert.ok(device, 'Emulator was not found.');
    page = await (await device.webView({ pkg: 'aurora.app' })).page();
    await started();
}
const started = () =>
    page.waitForFunction(
        () => window.AuroraPhone && !document.getElementById('initial-splash'),
        null,
        { timeout: 60000 }
    );
/** Hidden first, as a user leaves it: Android then writes what the page keeps. */
async function closeApp() {
    key(HOME_KEY);
    await delay(3000);
    await device.close();
    device = undefined;
    adb('shell', 'am', 'force-stop', 'aurora.app');
}
/** To another screen of the same page, as its own links do: nothing is read again. */
const go = (path) =>
    page.evaluate((to) => {
        history.pushState({}, '', to);
        dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
    }, path);
/** The account's lists are in: no loading screen for two seconds on end. */
async function imported() {
    await page.waitForFunction(
        () => {
            const loading = document.querySelector(
                '.aurora-loading, .aurora-loading-placeholder'
            );
            const cards = document.querySelector(
                'app-grid-list .grid-list__grid > mat-card'
            );
            if (loading || !cards) window.syntheticCalm = undefined;
            else window.syntheticCalm ??= performance.now();
            return performance.now() - window.syntheticCalm >= 2000;
        },
        null,
        { polling: 100, timeout: 480000 }
    );
}

/** As the app's own form keeps an account; it is known at the next opening. */
const keepAccount = (id, username) =>
    page.evaluate(
        (playlist) =>
            new Promise((resolve, reject) => {
                const open = indexedDB.open('iptvnator', 1);
                open.onerror = () => reject(open.error);
                open.onsuccess = () => {
                    const write = open.result.transaction(
                        'playlists',
                        'readwrite'
                    );
                    write.objectStore('playlists').put(playlist);
                    write.oncomplete = () => resolve(open.result.close());
                    write.onabort = () => reject(write.error);
                };
            }),
        {
            _id: id,
            title: 'Synthetic account',
            serverUrl: site,
            ...ACCOUNT,
            username,
            xtreamContentTypes: ['movie', 'live', 'series'],
            importDate: new Date().toISOString(),
        }
    );
/** What Home shows once it no longer moves: its titles at the top, its rows, and whether the first
 * picture of each is drawn (null: it has none). */
async function homeShown() {
    const read = () =>
        page.evaluate(async () => {
            const home = document.querySelector(
                '[data-test-id="dashboard-page"]'
            );
            if (!home || document.querySelector('[data-test-id$="-skeleton"]'))
                return null;
            const drawn = async (box, picture) => {
                box.scrollIntoView({ block: 'center', behavior: 'instant' });
                for (let attempt = 0; attempt < 40; attempt++) {
                    const image = box.querySelector(picture);
                    if (image?.naturalWidth > 0) return true;
                    await new Promise((done) => setTimeout(done, 100));
                }
                return box.querySelector(picture) ? false : null;
            };
            const shown = {
                titles: home.querySelectorAll(
                    '[data-test-id="dashboard-hero-dot"]'
                ).length,
            };
            for (const row of home.querySelectorAll(
                '[data-test-id^="dashboard-"][data-test-id$="-rail"]'
            ))
                shown[row.dataset.testId] = await drawn(row, '.rail__card img');
            const top = home.querySelector('[data-test-id="dashboard-hero"]');
            shown.top = top && (await drawn(top, 'img'));
            return shown;
        });
    let last = null;
    for (let attempt = 0; attempt < 20; attempt++) {
        const now = await read();
        if (now && JSON.stringify(now) === JSON.stringify(last)) return now;
        last = now;
        await delay(2000);
    }
    assert.fail(`Home still moves. Last read: ${JSON.stringify(last)}`);
}
const airplane = (on) =>
    adb(
        'shell',
        'cmd',
        'connectivity',
        'airplane-mode',
        on ? 'enable' : 'disable'
    );

/** The next test must find the phone as this one did. */
const forgetAccount = (id) =>
    page.evaluate(async (account) => {
        const change = (name, store, how) =>
            new Promise((resolve) => {
                const open = indexedDB.open(name);
                open.onerror = () => resolve();
                open.onsuccess = () => {
                    const base = open.result;
                    if (!base.objectStoreNames.contains(store)) {
                        base.close();
                        return resolve();
                    }
                    const write = base.transaction(store, 'readwrite');
                    how(write.objectStore(store));
                    write.oncomplete = write.onabort = () => {
                        base.close();
                        resolve();
                    };
                };
            });
        await change('iptvnator', 'playlists', (store) =>
            store.delete(account)
        );
        await change('aurora-catalog', 'catalogs', (store) => store.clear());
    }, id);

// ------------------------------------------------------- a finger on the list
const [wide, high] = /(\d+)x(\d+)/
    .exec(adb('shell', 'wm', 'size').split('\n').pop())
    .slice(1)
    .map(Number);
const flick = () =>
    adb(
        'shell',
        'input',
        'swipe',
        ...[wide / 2, high * 0.72, wide / 2, high * 0.27, 250].map((value) =>
            String(Math.round(value))
        )
    );


const BIG = 'synthetic-big';
const SIZES = { movie: 106_623, series: 25_554, live: 21_806 };
/** Titles as a provider's: a language, some words, a year. The same ones here and in the page. */
function makeLists({ sizes, site }) {
    let seed = 20261231;
    const next = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const syllables = 'ba ri to mé lan so cré du vi nor pa lis ca ro tem ju fé gar mi lou ten sa bru ni cha el ver o pi ran'.split(' ');
    const words = Array.from({ length: 6000 }, () =>
        Array.from({ length: 2 + Math.floor(next() * 3) }, () => syllables[Math.floor(next() * syllables.length)]).join('')
    );
    // A few words are in many titles, most in a few.
    const word = () => words[Math.floor(words.length * next() ** 2.5)];
    const some = (count) => Array.from({ length: count }, word).join(' ');
    const title = () => some(1 + Math.floor(next() * 4)).replace(/^./, (first) => first.toUpperCase());
    const languages = ['FR', 'FR', 'EN', 'DE', 'ES', 'AR', 'IT', 'TR'];
    const named = () => languages[Math.floor(next() * 8)] + ' - ' + title() + ' (' + (1960 + Math.floor(next() * 66)) + ')';
    const picture = (at) => site + '/poster/' + at + '.png?as=long-as-the-address-of-a-real-poster-is-at-a-provider';
    const rows = (count, one) => Array.from({ length: count }, (_, at) => one(at));
    return {
        words,
        movie: rows(sizes.movie, (at) => ({
            num: at + 1, name: named(), stream_type: 'movie', stream_id: 1_000_001 + at, stream_icon: picture(at),
            rating: '7.5', rating_5based: 3.8, tmdb: String(100_000 + at), trailer: 'dQw4w9WgXcQ', added: String(1_700_000_000 - at * 60), is_adult: 0,
            category_id: String(201 + (at % 8)), category_ids: [201 + (at % 8)], container_extension: 'mkv', custom_sid: '', direct_source: '',
        })),
        series: rows(sizes.series, (at) => ({
            num: at + 1, name: named(), series_id: 3_000_001 + at, cover: picture(at), plot: some(60), cast: some(12), director: some(2),
            genre: 'Drame, Policier', releaseDate: '2020-01-01', last_modified: '1700000000', rating: '8', rating_5based: 4,
            backdrop_path: [picture(at)], youtube_trailer: 'dQw4w9WgXcQ', episode_run_time: '45', category_id: '301', category_ids: [301],
        })),
        live: rows(sizes.live, (at) => ({
            num: at + 1, name: named(), stream_type: 'live', stream_id: 2_000_001 + at, stream_icon: '', epg_channel_id: 'channel.' + at,
            added: '1700000000', is_adult: '0', category_id: '101', category_ids: [101], custom_sid: '', tv_archive: 0, direct_source: '',
            tv_archive_duration: 0,
        })),
    };
}
let whole;
const wholeLists = () => {
    if (!whole) {
        const lists = makeLists({ sizes: SIZES, site });
        whole = Object.fromEntries(
            [['get_vod_streams', 'movie'], ['get_series', 'series'], ['get_live_streams', 'live']].map(([action, type]) => [action, Buffer.from(JSON.stringify(lists[type]))])
        );
        console.log('SEEN the lists, in megabytes: ' + Object.values(whole).map((one) => (one.length / 1e6).toFixed(1)).join(', '));
    }
    return whole;
};

/** What the page's code holds, once what it no longer uses is given back. */
const heap = async () => {
    const session = await page.context().newCDPSession(page);
    for (let turn = 0; turn < 3; turn++) await session.send('HeapProfiler.collectGarbage');
    const { usedSize } = await session.send('Runtime.getHeapUsage');
    await session.detach();
    return Math.round(usedSize / 1024 / 1024);
};
/** How many lines the page keeps on the phone (1 000 titles each). */
const keptLines = () =>
    page.evaluate(
        () =>
            new Promise((resolve) => {
                const open = indexedDB.open('aurora-catalog');
                open.onerror = () => resolve(-1);
                open.onsuccess = () => {
                    const base = open.result;
                    const done = (value) => (base.close(), resolve(value));
                    if (!base.objectStoreNames.contains('catalogs')) return done(0);
                    const count = base.transaction('catalogs').objectStore('catalogs').count();
                    count.onsuccess = () => done(count.result);
                    count.onerror = () => done(-1);
                };
            })
    );
const quiet = async () => {
    await until(
        () => (Date.now() - Math.max(lastAsked, openedAt)) / 1000,
        (seconds) => seconds > 12,
        'The app must end by asking for nothing.',
        960
    );
    await delay(15000);
};
const said = async (where) => {
    const own = await heap();
    return { where, ...(await memory()), own };
};

/** The app opened again on this account alone: what it holds on Home, then once each page was seen. */
async function weigh(username) {
    const id = 'synthetic-' + username;
    await openApp();
    kept = id;
    await keepAccount(id, username);
    const began = Date.now();
    await page.goto(new URL('/workspace/xtreams/' + id + '/vod', page.url()).href);
    await started();
    await imported();
    const read = Math.round((Date.now() - began) / 1000);
    let lines = -2;
    let same = 0;
    for (let turn = 0; turn < 120 && same < 6; turn++) {
        await delay(2500);
        const now = await keptLines();
        same = now === lines && now > 0 ? same + 1 : 0;
        lines = now;
    }
    console.log('SEEN ' + username + ': the account read in ' + read + ' s, ' + lines + ' lines kept');
    await closeApp();
    await openApp();
    await page.waitForFunction(
        () => document.querySelector('[data-test-id="dashboard-page"]') && !document.querySelector('[data-test-id$="-skeleton"]'),
        null,
        { timeout: 180000 }
    );
    await quiet();
    const held = [await said('home')];
    for (const kind of ['vod', 'series', 'live']) {
        await go('/workspace/xtreams/' + id + '/' + kind);
        await delay(12000);
    }
    await go('/workspace/dashboard');
    await quiet();
    held.push(await said('home, each page seen'));
    console.log('SEEN memory ' + username + ' ' + JSON.stringify(held));
    return id;
}

/** From the address changed to the last thing that moved in the results. */
const searched = (id, term) =>
    page.evaluate(async (to) => {
        const began = performance.now();
        history.pushState({}, '', to);
        dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
        let last;
        let at = began;
        for (;;) {
            await new Promise((drawn) => requestAnimationFrame(drawn));
            const now = performance.now();
            const counts = [...document.querySelectorAll('[data-test-id="search-phone-count"]')].map((one) => one.textContent.trim()).join(' ');
            if (counts !== last) [last, at] = [counts, now];
            if (now - at > 5000 || now - began > 40000) return { ms: Math.round(at - began), counts };
        }
    }, '/workspace/xtreams/' + id + '/search?q=' + encodeURIComponent(term));

/** The two searches alone, on the same titles, in this same page. */
async function compare(terms) {
    const root = fileURLToPath(new URL('../../', import.meta.url));
    const bundle = async (contents, from) =>
        (await build({ stdin: { contents, resolveDir: join(root, from) }, bundle: true, write: false, tsconfig: join(root, 'tsconfig.base.json') })).outputFiles[0].text;
    await page.evaluate(await bundle("import { openPhoneDatabase } from './phone-database'; globalThis.phoneBase = openPhoneDatabase();", 'libs/services/src/lib'));
    await page.evaluate(
        await bundle("import { foldList, searchTitles } from './pwa-title-search'; globalThis.titleSearch = { foldList, searchTitles };", 'libs/portal/xtream/data-access/src/lib/data-sources')
    );
    await page.evaluate('globalThis.makeLists = ' + makeLists.toString());
    const today = await page.evaluate(
        async ({ sizes, site, terms }) => {
            const lists = (globalThis.syntheticLists = makeLists({ sizes, site }));
            const began = performance.now();
            for (const type of ['movie', 'series', 'live']) await titleSearch.foldList(lists[type]);
            const fold = Math.round(performance.now() - began);
            const times = [];
            for (const term of terms) {
                for (let turn = 0; turn < 3; turn++) {
                    const start = performance.now();
                    let found = 0;
                    for (const type of ['movie', 'series', 'live']) found += (await titleSearch.searchTitles(lists[type], term)).length;
                    times.push([term, Math.round(performance.now() - start), found]);
                }
            }
            return { fold, times };
        },
        { sizes: SIZES, site, terms }
    );
    console.log('SEEN alone, today: ' + JSON.stringify(today));
    const base = await page.evaluate(async (terms) => {
        const id = 'synthetic-base';
        const lists = globalThis.syntheticLists;
        await phoneBase.dbCreatePlaylist({ id, name: id, serverUrl: 'http://synthetic.example', username: 'synthetic', password: 'synthetic', type: 'xtream' });
        const kinds = [['movie', 'movies', [201, 202, 203, 204, 205, 206, 207, 208]], ['series', 'series', [301]], ['live', 'live', [101]]];
        const save = {};
        for (const [type, name, categories] of kinds) {
            await phoneBase.dbSaveCategories(id, categories.map((one) => ({ category_name: 'Synthetic ' + one, category_id: String(one) })), name);
            const start = performance.now();
            await phoneBase.dbSaveContent(id, lists[type], type);
            save[type] = Math.round(performance.now() - start);
        }
        const times = [];
        for (const term of terms) {
            for (let turn = 0; turn < 3; turn++) {
                const start = performance.now();
                const found = await phoneBase.dbSearchContent(id, term, ['movie', 'series', 'live']);
                times.push([term, Math.round(performance.now() - start), found.length]);
            }
        }
        return { save, times };
    }, terms);
    console.log('SEEN alone, the base: ' + JSON.stringify(base));
    try {
        console.log('SEEN the base on the phone, in kilobytes: ' + adb('shell', 'run-as', 'aurora.app', 'du', '-ak', '.').split('\n').filter((line) => /\.db|sqlite|base/i.test(line)).slice(0, 12).join(' ; '));
    } catch (unread) {
        console.log('SEEN the base cannot be weighed: ' + unread.message.slice(0, 200));
    }
    await page.evaluate(() => phoneBase.dbDeletePlaylist('synthetic-base'));
}

/** One tap, then what the page shows, each frame, until nothing moves for 2.5 s. */
const tapped = (touch, wanted) =>
    page.evaluate(
        async ({ touch, wanted }) => {
            const seen = (query) => [...document.querySelectorAll(query)].some((one) => one.getClientRects().length > 0 && getComputedStyle(one).visibility !== 'hidden');
            const target = [...document.querySelectorAll(touch)].find((one) => one.getClientRects().length > 0);
            if (!target) return { missing: touch };
            const tasks = [];
            const observer = new PerformanceObserver((list) => list.getEntries().forEach((one) => tasks.push([Math.round(one.startTime - began), Math.round(one.duration)])));
            let still = 0;
            const watch = new MutationObserver(() => (still = Math.round(performance.now() - began)));
            const began = performance.now();
            observer.observe({ type: 'longtask' });
            watch.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'style', 'src', 'hidden'] });
            target.click();
            const said = {};
            for (;;) {
                await new Promise((drawn) => requestAnimationFrame(drawn));
                const now = Math.round(performance.now() - began);
                for (const [name, query] of Object.entries(wanted)) if (said[name] === undefined && seen(query)) said[name] = now;
                const all = Object.keys(wanted).every((name) => said[name] !== undefined);
                if ((all && now - still > 2500) || now > 15000) break;
            }
            observer.disconnect();
            watch.disconnect();
            return { ...said, still, tasks: tasks.slice(0, 12) };
        },
        { touch, wanted }
    );
/** A term pasted in the field, to the last thing that moved in the results. */
const pasted = (term) =>
    page.evaluate(async (term) => {
        const field = document.querySelector('#workspace-shell-search-input');
        if (!field) return { missing: 'the field' };
        const tasks = [];
        const seen = [];
        const began = performance.now();
        const observer = new PerformanceObserver((list) => list.getEntries().forEach((one) => tasks.push([Math.round(one.startTime - began), Math.round(one.duration)])));
        observer.observe({ type: 'longtask' });
        field.focus();
        field.value = term;
        field.dispatchEvent(new InputEvent('input', { bubbles: true, data: term, inputType: 'insertFromPaste' }));
        let last;
        let at = began;
        for (;;) {
            await new Promise((drawn) => requestAnimationFrame(drawn));
            const now = performance.now();
            const counts = [...document.querySelectorAll('[data-test-id="search-phone-count"]')].map((one) => one.textContent.trim()).join(' ');
            if (counts !== last) {
                [last, at] = [counts, now];
                // The groups come one after the other (R7).
                if (counts) seen.push([Math.round(now - began), counts]);
            }
            if ((counts && now - at > 2500) || now - began > 20000) {
                observer.disconnect();
                return { ms: Math.round(at - began), seen, tasks: tasks.slice(0, 12) };
            }
        }
    }, term);
const SEARCH_TAP = ['.app-rail .search-loupe', { field: '#workspace-shell-search-input', doors: '[data-test-id^="search-door-"]' }];
const FILMS_TAP = ['[data-test-id="bottom-tab-movies"], [data-test-id="bottom-tab-vod"], a.bottom-tab[href*="/vod"]', { cards: 'app-grid-list .grid-list__grid > mat-card' }];
const HOME_TAP = ['[data-test-id="bottom-tab-home"]', { home: '[data-test-id="dashboard-page"]' }];
const say = (what, value) => console.log('SEEN ' + what + ': ' + JSON.stringify(value));
async function reopened() {
    await closeApp();
    await openApp();
    await page.waitForFunction(
        () => document.querySelector('[data-test-id="dashboard-page"]') && !document.querySelector('[data-test-id$="-skeleton"]'),
        null,
        { timeout: 180000 }
    );
    await delay(20000);
}

/** The screen as the phone shows it, for the sheet. */
async function shoot(name) {
    if (!process.env.SHOTS) return;
    // Never the blocking one: the provider answers from here, the posters would wait for the picture.
    const { stdout } = await promisify(execFile)(join(process.env.ANDROID_HOME, 'platform-tools/adb'), ['-s', serial, 'exec-out', 'screencap', '-p'], { encoding: 'buffer', timeout: 60000, maxBuffer: 64 * 1024 * 1024 });
    writeFileSync(join(process.env.SHOTS, name + '.png'), stdout);
}
/** What the Search shows, each frame, until 2 s after its first answer: « nothing found » must never come before it. */
const watchStates = () =>
    page.evaluate(async () => {
        const began = performance.now();
        const seen = [];
        let answered = 0;
        for (;;) {
            await new Promise((drawn) => requestAnimationFrame(drawn));
            const now = performance.now();
            const nothing = [...document.querySelectorAll('app-empty-state')].some((one) => one.getClientRects().length > 0 && /Aucun résultat|No results/i.test(one.textContent));
            const count = [...document.querySelectorAll('[data-test-id="search-phone-count"]')].map((one) => one.textContent.trim()).join(' ');
            const state = nothing ? 'NOTHING FOUND' : count || 'waits';
            if (state !== seen.at(-1)?.[1]) seen.push([Math.round(now - began), state]);
            if (count) answered ||= now;
            if ((answered && now - answered > 2000) || now - began > 20000) return seen;
        }
    });

/** Every reading of the lists kept on the phone from here on: when it was asked, answered, and what it cost the page. */
const watchReads = () =>
    page.evaluate(() => {
        const own = (window.syntheticGet ??= IDBObjectStore.prototype.get);
        window.syntheticRuns = [];
        const marks = new WeakMap();
        IDBObjectStore.prototype.get = function (key) {
            const request = own.call(this, key);
            const part = /:\d+$/.test(String(key));
            const name = String(key).replace(/:\d+$/, '').replace(/synthetic-synthetic-big/, '') + (part ? ' parts' : ' head');
            const names = marks.get(this.transaction) ?? new Map();
            marks.set(this.transaction, names);
            let run = names.get(name);
            if (!run) {
                run = { name, asked: performance.now(), first: 0, last: 0, answers: 0, read: 0, work: 0 };
                names.set(name, run);
                window.syntheticRuns.push(run);
            }
            let from = 0;
            request.addEventListener('success', () => {
                const at = performance.now();
                void request.result;
                from = performance.now();
                run.first ||= at;
                run.last = at;
                run.answers++;
                run.read += from - at;
            });
            // Heard after the app's own answer, which it sets as soon as it asked.
            queueMicrotask(() => request.addEventListener('success', () => (run.work += performance.now() - from)));
            return request;
        };
    });
/** They are said from the tap: « began » is the page's own clock. */
const readsSince = (began) =>
    page.evaluate(
        (began) =>
            window.syntheticRuns
                .filter((run) => run.last >= began)
                .map((run) => [run.name, run.answers, ...[run.asked - began, run.first - began, run.last - began, run.read, run.work].map(Math.round)]),
        began
    );
const now = () => page.evaluate(() => performance.now());
const READS = ' (name, answers, asked, first answer, last answer, read, work)';

/** What the processor did meanwhile, in milliseconds: at rest, the engine, the memory given back, then the heaviest functions. */
async function profiled(one) {
    const session = await page.context().newCDPSession(page);
    await session.send('Profiler.enable');
    await session.send('Profiler.setSamplingInterval', { interval: 1000 });
    await session.send('Profiler.start');
    const said = await one();
    const { profile } = await session.send('Profiler.stop');
    await session.detach();
    const spent = new Map();
    const names = new Map(profile.nodes.map(({ id, callFrame }) => [
        id,
        callFrame.functionName.startsWith('(') || !callFrame.url
            ? callFrame.functionName || '(no name)'
            : (callFrame.functionName || '(no name)') + ' ' + callFrame.url.split('/').pop() + ':' + callFrame.lineNumber + ':' + callFrame.columnNumber,
    ]));
    profile.samples.forEach((id, at) => spent.set(names.get(id), (spent.get(names.get(id)) ?? 0) + profile.timeDeltas[at] / 1000));
    const heavy = [...spent].sort((a, b) => b[1] - a[1]).slice(0, 22).map(([name, ms]) => [name, Math.round(ms)]);
    return { said, heavy };
}

/** The films kept on the phone, kept again in other ways, each read three times with nothing else going on. */
const ways = () =>
    page.evaluate(async () => {
        const opened = (name, make) =>
            new Promise((resolve, reject) => {
                const open = indexedDB.open(name, 1);
                open.onupgradeneeded = () => make?.(open.result);
                open.onsuccess = () => resolve(open.result);
                open.onerror = () => reject(open.error);
            });
        const get = window.syntheticGet ?? IDBObjectStore.prototype.get;
        const kept = await opened('aurora-catalog');
        const keys = (await new Promise((resolve) => {
            const all = kept.transaction('catalogs').objectStore('catalogs').getAllKeys();
            all.onsuccess = () => resolve(all.result);
        })).filter((key) => /movie:\d+$/.test(key)).sort((a, b) => Number(a.split(':').pop()) - Number(b.split(':').pop()));
        /** All asked at once, answered one by one, as the app does. */
        const each = (base, store, wanted, take = () => undefined) =>
            new Promise((resolve) => {
                const said = { ms: 0, first: 0, read: 0, take: 0 };
                const began = performance.now();
                let left = wanted.length;
                const from = base.transaction(store).objectStore(store);
                for (const key of wanted)
                    get.call(from, key).onsuccess = (event) => {
                        const at = performance.now();
                        said.first ||= at - began;
                        const value = event.target.result;
                        const read = performance.now();
                        take(value);
                        said.read += read - at;
                        said.take += performance.now() - read;
                        if (--left === 0) resolve({ ...said, ms: performance.now() - began });
                    };
            });
        /** So many at once, the next ones asked with the answer. */
        const groups = (base, store, count, take = () => undefined) =>
            new Promise((resolve) => {
                const said = { ms: 0, first: 0, read: 0, take: 0 };
                const began = performance.now();
                const from = base.transaction(store).objectStore(store);
                const ask = (after) => {
                    from.getAll(after === null ? null : IDBKeyRange.lowerBound(after, true), count).onsuccess = (event) => {
                        const at = performance.now();
                        said.first ||= at - began;
                        const values = event.target.result;
                        const read = performance.now();
                        values.forEach(take);
                        said.read += read - at;
                        said.take += performance.now() - read;
                        if (values.length < count) resolve({ ...said, ms: performance.now() - began });
                        else ask((after ?? -1) + count);
                    };
                };
                ask(null);
            });
        const thrice = async (one) => {
            const turns = [];
            for (let turn = 0; turn < 3; turn++) {
                await new Promise((rest) => setTimeout(rest, 1200));
                const said = await one();
                turns.push([said.ms, said.first, said.read, said.take].map(Math.round));
            }
            return turns;
        };
        const said = { parts: keys.length };
        said['today, 1000 films a part, each asked'] = await thrice(() => each(kept, 'catalogs', keys));
        const rows = [];
        await each(kept, 'catalogs', keys, (part) => { for (const row of part) rows.push(row); });
        said.films = rows.length;
        const light = ({ num, name, stream_id, stream_icon, rating, added, category_id, container_extension, tmdb }) => ({ num, name, stream_id, stream_icon, rating, added, category_id, container_extension, tmdb });
        const cut = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, at) => list.slice(at * size, (at + 1) * size));
        const forms = {
            small: () => cut(rows, 100),
            light: () => cut(rows.map(light), 1000),
            lightSmall: () => cut(rows.map(light), 200),
            text: () => cut(rows, 1000).map((part) => JSON.stringify(part)),
            lightText: () => cut(rows.map(light), 1000).map((part) => JSON.stringify(part)),
            whole: () => [JSON.stringify(rows.map(light))],
        };
        const base = await opened('synthetic-forms', (made) => Object.keys(forms).forEach((name) => made.createObjectStore(name)));
        const counts = {};
        for (const [name, make] of Object.entries(forms)) {
            const values = make();
            counts[name] = values.length;
            const began = performance.now();
            await new Promise((resolve, reject) => {
                const write = base.transaction(name, 'readwrite');
                values.forEach((value, at) => write.objectStore(name).put(value, at));
                write.oncomplete = resolve;
                write.onabort = () => reject(write.error);
            });
            said['written ' + name] = [counts[name], Math.round(performance.now() - began)];
        }
        const all = (name) => Array.from({ length: counts[name] }, (_, at) => at);
        said['100 films a part, each asked'] = await thrice(() => each(base, 'small', all('small')));
        said['100 films a part, 25 at once'] = await thrice(() => groups(base, 'small', 25));
        said['light, 1000 a part, each asked'] = await thrice(() => each(base, 'light', all('light')));
        said['light, 200 a part, each asked'] = await thrice(() => each(base, 'lightSmall', all('lightSmall')));
        said['light, 200 a part, 10 at once'] = await thrice(() => groups(base, 'lightSmall', 10));
        said['text, 1000 a part, each asked'] = await thrice(() => each(base, 'text', all('text'), JSON.parse));
        said['light text, 1000 a part, each asked'] = await thrice(() => each(base, 'lightText', all('lightText'), JSON.parse));
        said['light text, whole'] = await thrice(() => each(base, 'whole', [0], JSON.parse));
        kept.close();
        base.close();
        await new Promise((resolve) => (indexedDB.deleteDatabase('synthetic-forms').onsuccess = resolve));
        return said;
    });

/** What the page holds once what nobody reads is given back, in megabytes. */
async function pageHolds() {
    const session = await page.context().newCDPSession(page);
    await session.send('HeapProfiler.collectGarbage');
    await session.send('HeapProfiler.collectGarbage');
    const { usedSize } = await session.send('Runtime.getHeapUsage');
    await session.detach();
    return Math.round(usedSize / 1e5) / 10;
}
/** R8 (01:33): the films read back, each copied whole as before, or completed in place: [read, work] three times, then what they hold. */
const shaped = (how) =>
    page.evaluate(async (how) => {
        const get = window.syntheticGet ?? IDBObjectStore.prototype.get;
        const base = await new Promise((resolve) => (indexedDB.open('aurora-catalog').onsuccess = (event) => resolve(event.target.result)));
        const keys = (await new Promise((resolve) => (base.transaction('catalogs').objectStore('catalogs').getAllKeys().onsuccess = (event) => resolve(event.target.result)))).filter((key) => /movie:\d+$/.test(key));
        const copied = (rows) => rows.map((item) => {
            const title = item.title ?? item.name ?? '';
            const identity = { tmdb_id: item.tmdb_id ?? undefined, release_year: item.release_year ?? undefined };
            return { ...item, ...identity, added: item.added ?? item.last_modified ?? '', category_id: item.category_id ?? '', id: item.stream_id, name: item.name ?? title,
                poster_url: item.poster_url ?? item.stream_icon ?? '', rating: String(item.rating ?? ''), title, type: 'movie', xtream_id: item.stream_id };
        });
        const inPlace = (rows) => {
            for (const item of rows) {
                const title = item.title ?? item.name ?? '';
                const poster = item.poster_url ?? item.stream_icon ?? '';
                item.added = item.added ?? item.last_modified ?? '';
                item.category_id = item.category_id ?? '';
                item.id = item.stream_id;
                item.name = item.name ?? title;
                item.poster_url = poster;
                item.rating = String(item.rating ?? '');
                item.title = title;
                item.type = 'movie';
                item.xtream_id = item.stream_id;
            }
            return rows;
        };
        const shape = how === 'copied' ? copied : inPlace;
        const turns = [];
        for (let turn = 0; turn < 3; turn++) {
            window.syntheticHeld = [];
            await new Promise((rest) => setTimeout(rest, 1200));
            let read = 0;
            let work = 0;
            await new Promise((resolve) => {
                let left = keys.length;
                const from = base.transaction('catalogs').objectStore('catalogs');
                for (const key of keys)
                    get.call(from, key).onsuccess = (event) => {
                        const at = performance.now();
                        const rows = event.target.result;
                        const got = performance.now();
                        for (const row of shape(rows)) window.syntheticHeld.push(row);
                        read += got - at;
                        work += performance.now() - got;
                        if (--left === 0) resolve();
                    };
            });
            turns.push([Math.round(read), Math.round(work)]);
        }
        base.close();
        return turns;
    }, how);

let kept = null;
const failed = [];
const part = async (name, one) => {
    try {
        await one();
    } catch (error) {
        failed.push(name);
        console.log('SEEN KO ' + name + ': ' + String(error?.stack ?? error).slice(0, 900));
    }
};
const forget = async () => {
    if (!kept) return;
    await forgetAccount(kept);
    await closeApp();
    kept = null;
};
try {
    key(WAKE);
    adb('shell', 'wm', 'dismiss-keyguard');
    adb('shell', 'am', 'force-stop', 'aurora.app');
    localNetwork('grant');
    reversed = adb('reverse', 'tcp:0', 'tcp:' + provider.address().port);
    site = 'http://127.0.0.1:' + reversed;
    console.log('SEEN the phone: ' + adb('shell', 'cat', '/proc/meminfo').split('\n')[0]);
    const { words, movie } = makeLists({ sizes: { movie: 50_001, series: 0, live: 0 }, site });
    const terms = [movie[50_000].name.replace(/^.. - | \(\d+\)$/g, ''), words[0], words[1] + ' ' + words[7], words[200].slice(0, 4), 'zzqxw kjhgf'];
    console.log('SEEN the terms: ' + JSON.stringify(terms));
    await part('big', async () => {
        const id = 'synthetic-' + BIG;
        await openApp();
        kept = id;
        await keepAccount(id, BIG);
        await page.goto(new URL('/workspace/xtreams/' + id + '/vod', page.url()).href);
        await started();
        await imported();
        let lines = -2;
        for (let turn = 0, same = 0; turn < 120 && same < 6; turn++) {
            await delay(2500);
            const now = await keptLines();
            same = now === lines && now > 0 ? same + 1 : 0;
            lines = now;
        }
        say('lines kept', lines);
        // Only these pictures on the sheet: it shrinks when it holds many.
        if (process.env.SHOTS) for (const one of readdirSync(process.env.SHOTS)) rmSync(join(process.env.SHOTS, one));
        // 1. Closed, opened again, Films touched at once.
        await closeApp();
        await openApp();
        await page.waitForFunction((query) => [...document.querySelectorAll(query)].some((one) => one.getClientRects().length > 0), FILMS_TAP[0], { timeout: 180000 });
        const opening = tapped(...FILMS_TAP);
        await shoot('1 Films, touché aussitôt');
        say('films', await opening);
        await shoot('2 Films, tout posé');
        // 2. Closed, opened again, the magnifier at once, a film's title pasted; then a word films, series and channels have.
        for (const [turn, term] of [['3', terms[0]], ['5', terms[1]]]) {
            await closeApp();
            await openApp();
            await page.waitForFunction(() => document.querySelector('.app-rail .search-loupe')?.getClientRects().length > 0, null, { timeout: 180000 });
            await page.evaluate(async () => {
                const from = performance.now();
                document.querySelector('.app-rail .search-loupe').click();
                while (!document.querySelector('#workspace-shell-search-input')?.getClientRects().length && performance.now() - from < 15000) await new Promise((drawn) => requestAnimationFrame(drawn));
            });
            const states = watchStates();
            await delay(50);
            const answer = pasted(term);
            await shoot(turn + ' Recherche, elle attend');
            say('search « ' + term + ' »', await answer);
            say('search, each state', await states);
            await shoot(String(Number(turn) + 1) + ' Recherche, la réponse');
        }
        // 3. What is under the films: the groups, in their order on the page.
        say('the groups, from the top', await page.evaluate(() =>
            [...document.querySelectorAll('[data-test-id="search-phone-count"]')].map((one) => [Math.round(one.getBoundingClientRect().top), (one.closest('section, header, h2, h3, div')?.parentElement?.innerText ?? '').split('\n').slice(0, 3).join(' ')])
        ));
        await page.evaluate(() => [...document.querySelectorAll('[data-test-id="search-phone-count"]')].at(-1)?.scrollIntoView({ block: 'center' }));
        await delay(2500);
        await shoot('7 Recherche, plus bas');
    });
    await part('big forgotten', forget);
    assert.deepEqual(failed, [], 'Each part must say what it saw.');
    console.log('PASS the memory and the search, at the size of a real catalogue');
} finally {
    for (const back of [
        forget,
        () => reversed && adb('reverse', '--remove', 'tcp:' + reversed),
        () => device?.close(),
        () => localNetwork('revoke'),
        () => provider.close(),
        () => provider.closeAllConnections(),
    ]) {
        try {
            await back();
        } catch (left) {
            console.log('Not given back: ' + left.message);
        }
    }
}
