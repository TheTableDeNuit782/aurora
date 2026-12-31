/** Never committed. The first film of the app stays in pause at 0:00 now and then, on Android 16 and 17 (DEFAUT-TELEPHONE-FILM-PAUSE-A-ZERO-F5).
 * The app closed and opened again each time, every other time emptied first; who asks for that pause is said.
 * Takes up to 900 s. */
import {
    CARD, HOME, API, assert, byId, check, delay, forgetShots, go, imported, inAccount, keepAccount, key, openApp, phone, reach, shell, shot, withAccount,
} from './cases-kit.mjs';

/** In the page, once: each video by its number, what it is asked, by whom, and what it says. Nothing of the app's is replaced but `play`, passed on. */
function watchVideos() {
    if (window.syntheticWatch) return 'already there';
    const set = WeakMap.prototype.set;
    const numbers = new WeakMap();
    let last = 0;
    let zero = performance.now();
    let lines = [];
    const say = (text) => lines.push(`${Math.round(performance.now() - zero)} ${text}`);
    const name = (media) => {
        if (!numbers.has(media)) set.call(numbers, media, (last += 1));
        const from = media.currentSrc || media.src || '';
        const what = from.startsWith('blob:') ? 'channel' : (/\/movie\/.*?(\d+)\.\w+$/.exec(from)?.[1] ?? (from ? 'other' : 'empty'));
        const where = media.isConnected ? (media.closest('.mini-parking') ? ' small' : '') : ' out';
        return `#${numbers.get(media)} ${what}${where}`;
    };
    const is = (media) => `${name(media)} [${media.currentTime.toFixed(2)} s, ${media.paused ? 'paused' : 'plays'}, ready ${media.readyState}]`;
    const by = () =>
        new Error().stack
            .split('\n')
            .slice(3, 11)
            .map((line) => line.trim().replace(/^at /, '').replace(/https?:\/\/[^/]+\//g, ''))
            .join(' < ');

    // A video out of the page says nothing to the document: heard on itself, once it was asked to play.
    const own = new WeakSet();
    const events = ['loadstart', 'loadedmetadata', 'canplay', 'play', 'playing', 'pause', 'waiting', 'emptied', 'ended', 'error', 'abort'];
    const hear = (media) => {
        if (own.has(media)) return;
        own.add(media);
        for (const type of events) media.addEventListener(type, () => media.isConnected || say(`${type} ${is(media)}`));
    };
    for (const type of events)
        window.addEventListener(type, ({ target }) => target instanceof HTMLMediaElement && say(`${type} ${is(target)}`), true);

    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
        hear(this);
        say(`play() ${is(this)}`);
        const answer = play.apply(this, arguments);
        answer?.then(
            () => say(`play() kept ${name(this)}`),
            (error) => say(`play() REFUSED ${is(this)} ${error.name}: ${error.message}`)
        );
        return answer;
    };
    // phone.js counts there each pause asked for, then what it holds: its own `pause` is left as it is, it knows it by its name.
    WeakMap.prototype.set = function (media, value) {
        if (media instanceof HTMLMediaElement) {
            const from = by();
            if (typeof value === 'number' && from.includes('pauseIt')) say(`pause() ${is(media)} by ${from}`);
            else if (typeof value === 'function') say(`HELD ${is(media)}`);
        }
        return set.call(this, media, value);
    };

    let playing = null;
    const told = (message) => {
        const [order, first, details] = JSON.parse(message);
        if (order === 'engine') say(`to Android: engine ${first} film ${details?.film}${/^(open|pause|close)$/.test(first) ? ` by ${by()}` : ''}`);
        else if (order === 'media' && (first?.playing ?? null) !== playing) say(`to Android: media playing ${(playing = first?.playing ?? null)}`);
        else if (/^(setKeepScreenOn|player|onPlaybackError)$/.test(order)) say(`to Android: ${order} ${order === 'onPlaybackError' ? '' : first}`);
    };
    let bridge = 'heard';
    try {
        const send = window.TvShell.postMessage;
        const heard = (message) => {
            try {
                told(message);
            } catch (error) {
                say(`not read: ${error.message}`);
            }
            return send.call(window.TvShell, message);
        };
        window.TvShell.postMessage = heard;
        if (window.TvShell.postMessage !== heard) bridge = 'NOT heard';
    } catch (error) {
        bridge = `NOT heard: ${error.message}`;
    }
    let engine = '';
    window.addEventListener(
        'aurora:app',
        ({ detail: { order, args } }) => {
            if (order !== 'engine') {
                if (/^(pause|media|leave|back|smallWindow|takeBack)$/.test(order)) say(`ORDER ${order} ${JSON.stringify(args)} by ${by()}`);
                return;
            }
            const now = `film ${args[0].film}, wanted ${args[0].wanted}, ${args[0].state}`;
            if (now !== engine) say(`from Android: ${(engine = now)}`);
        },
        true
    );
    document.addEventListener('visibilitychange', () => say(`the page is ${document.visibilityState}`));
    window.addEventListener('blur', () => say('the window lost the focus'));
    window.syntheticWatch = {
        fresh: () => {
            zero = performance.now();
            lines = [];
        },
        read: () => lines,
    };
    return `Android's bridge ${bridge}, ${navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0]}`;
}
const videos = () =>
    phone.page.evaluate(() =>
        [...document.querySelectorAll('video')].map((video) => {
            const from = video.currentSrc || video.src || '';
            return {
                film: /\/movie\/.*?(\d+)\.\w+$/.exec(from)?.[1] ?? null,
                channel: from.startsWith('blob:'),
                at: Number(video.currentTime.toFixed(2)),
                paused: video.paused,
                ready: video.readyState,
                small: Boolean(video.closest('.mini-parking')),
            };
        })
    );
/** One of these plays within so many seconds; null: none did. */
async function plays(wanted, seconds) {
    const end = Date.now() + seconds * 1000;
    while (Date.now() < end) {
        const one = (await videos()).find((video) => wanted(video) && !video.paused && video.at > 0.5);
        if (one) return one;
        await delay(250);
    }
    return null;
}
/** A long text, in lines the reading of the run keeps. */
function tell(label, text, most = 6000) {
    const kept = text.replace(/\s+/g, ' ').slice(-most);
    for (let from = 0; from < kept.length; from += 900) console.log(`SEEN ${label} (${from / 900 + 1}) ${kept.slice(from, from + 900)}`);
}
const JOURNAL = /AudioFocus|MediaFocusControl|AudioHardening|\bAS\.|AudioService|MediaSession|cr_|chromium|ActivityTaskManager|WindowManager: .*aurora|aurora|telephone/i;
const android = () =>
    shell('logcat', '-d', '-v', 'time')
        .split('\n')
        .filter((line) => JOURNAL.test(line))
        .map((line) => line.trim().slice(6, 260))
        .slice(-45)
        .join(' | ');
function focus() {
    const all = shell('dumpsys', 'audio').split('\n');
    const from = all.findIndex((line) => /Audio Focus stack/i.test(line));
    const events = all.filter((line) => /(request|abandon)AudioFocus|dispatch.*focus|hardening/i.test(line)).slice(-14);
    return [...all.slice(from, from + 8), '…', ...events].map((line) => line.trim().slice(0, 240)).join(' | ');
}
/** The first film since the app opened: what was seen of it, and how long after the click. */
async function first(turnOf) {
    const watched = await phone.page.evaluate(watchVideos);
    if (turnOf === 1) console.log(`SEEN watch: ${watched}, Android API ${API}`);
    await go(inAccount('vod'));
    await imported();
    await phone.page.evaluate(() => window.syntheticWatch.fresh());
    shell("logcat -c; true");
    await phone.page.locator(CARD).nth(turnOf % 6).click({ timeout: 20000 });
    await byId('vod-primary-action').first().click({ timeout: 30000 });
    const from = Date.now();
    const film = await plays((one) => one.film, 15);
    const took = `${((Date.now() - from) / 1000).toFixed(1)} s after the click`;
    if (film) return { film: true, said: `film ${film.film} at ${film.at} s, ${took}` };
    return { film: false, said: `BLOCKED ${JSON.stringify(await videos())}` };
}
/** Closed as Android closes it, opened again; `empty`: nothing kept, its account and its lists read anew. */
async function again(empty) {
    await phone.device?.close().catch(() => undefined);
    phone.device = undefined;
    if (empty) shell('pm', 'clear', 'aurora.app');
    else shell('am', 'force-stop', 'aurora.app');
    await openApp();
    if (empty) await keepAccount();
    await phone.page.goto(new URL(inAccount('vod'), phone.page.url()).href);
    await reach();
    await imported();
}

await withAccount(async () => {
    forgetShots();
    shell("logcat -G 8M; true");
    await check('F', 'the first film of the app plays by itself', async () => {
        const end = Date.now() + 640_000;
        const seen = [];
        let right = 0;
        let blocked = 0;
        for (let turnOf = 1; turnOf <= 24 && Date.now() < end; turnOf++) {
            const from = Date.now();
            const empty = turnOf % 2 === 1;
            let now;
            try {
                if (turnOf > 1) await again(empty);
                now = await first(turnOf);
            } catch (error) {
                now = { said: `stopped: ${error.message.split('\n')[0]}` };
            }
            seen.push(now);
            console.log(`SEEN first ${turnOf}, ${empty ? 'emptied' : 'opened again'} (${((Date.now() - from) / 1000).toFixed(0)} s): ${now.said}`);
            const page = async () => (await phone.page.evaluate(() => window.syntheticWatch.read())).join(' ; ');
            try {
                if (now.film && (right += 1) === 1) {
                    tell(`first ${turnOf}, right, the page`, await page(), 5400);
                    tell(`first ${turnOf}, right, Android`, android(), 3600);
                }
                if (now.film || (blocked += 1) > 3) continue;
                await shot(`F film bloqué ${turnOf}`);
                tell(`first ${turnOf}, NOT right, the page`, await page());
                tell(`first ${turnOf}, NOT right, Android`, android(), 5400);
                tell(`first ${turnOf}, NOT right, its sound`, focus(), 3600);
                if (now.film !== false) continue;
                await phone.page.evaluate(() => window.AuroraPhone.receive('media', ['play', 0]));
                const after = await plays((one) => one.film, 8);
                console.log(`SEEN first ${turnOf}, « Lecture » pressed: ${after ? `it plays, ${after.at} s` : `STILL ${JSON.stringify(await videos())}`}`);
            } catch (error) {
                console.log(`SEEN first ${turnOf}, not read: ${error.message.split('\n')[0]}`);
            }
        }
        const films = seen.filter(({ film }) => film !== undefined);
        const played = films.filter(({ film }) => film).length;
        console.log(`SEEN total: ${played} first films out of ${films.length} played by themselves, ${seen.length - films.length} rounds stopped before.`);
        assert.equal(played, films.length, `${played} first films out of ${films.length} played by themselves.`);
        return `${played} out of ${films.length}`;
    });
    key(HOME);
});
