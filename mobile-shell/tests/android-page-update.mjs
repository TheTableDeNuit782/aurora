/** Never committed. Two cases of TESTS.md, in the app: the options gone from Settings (#3332), M3U hidden, shown, hidden again (#3309).
 * Between them, a channel then a film, seven times: who leaves the film in pause at 0:00 on Android 17.
 * Takes up to 600 s. */
import {
    CARD, HOME, assert, byId, check, delay, forgetShots, go, imported, inAccount, key, phone, shell, shot, until, withAccount,
} from './cases-kit.mjs';

const TILE = 'app-grid-list#live-channel-tiles mat-card.grid-card--tile';
const GONE = /Format du flux|Stream Format|Afficher le tableau de bord|Show dashboard|Suspendre les requêtes/i;
const row = (id) => phone.page.locator(`[data-setting-id="${id}"]`);
const toggle = () => phone.page.locator('[data-test-id="show-m3u-playlists-toggle"] [role="switch"]');

/** One page of Settings, there once this row of it is. */
async function settings(part, id) {
    await go(`/workspace/settings/${part}`);
    await row(id).first().waitFor({ timeout: 25000 });
    await delay(1000);
}
const rows = () => phone.page.evaluate(() => [...document.querySelectorAll('[data-setting-id]')].map((one) => one.getAttribute('data-setting-id')));
/** What the page says of M3U: its words seen, the names of its buttons, and « ⋯ », whose panel is closed. */
const saysM3u = () =>
    phone.page.evaluate(() => {
        const named = [...document.querySelectorAll('[aria-label], [placeholder], [title]')]
            .filter((one) => one.getClientRects().length)
            .flatMap((one) => ['aria-label', 'placeholder', 'title'].map((name) => one.getAttribute(name) ?? ''));
        const more = document.querySelector('#rail-more-panel')?.textContent ?? '';
        return [...new Set([...document.body.innerText.split('\n'), ...named, more])]
            .map((line) => line.replace(/\s+/g, ' ').trim())
            .filter((line) => /m3u/i.test(line));
    });
const dialog = () => phone.page.getByRole('dialog');
async function addAccount() {
    await go('/workspace/sources');
    await byId('account-add').first().click({ timeout: 30000 });
    await dialog().locator('[data-test-id="welcome-account"]').waitFor({ timeout: 20000 });
    await delay(1200);
}
async function closeDialog() {
    await phone.page.keyboard.press('Escape');
    await until(() => dialog().count(), (count) => count === 0, 'The dialog must close.');
}
/** Where the small player, the bar that saves and its button are, in the page's points: left, top, right, bottom. */
const places = () =>
    phone.page.evaluate(() => {
        const box = (one) => {
            const at = one?.getBoundingClientRect();
            return at?.width ? [at.left, at.top, at.right, at.bottom].map(Math.round) : null;
        };
        return {
            mini: box(document.querySelector('.mini-parking video')),
            bar: box(document.querySelector('[data-test-id="settings-unsaved-bar"]')),
            save: box(document.querySelector('[data-test-id="save-settings"]')),
        };
    });
const cross = (one, other) => Boolean(one && other) && one[0] < other[2] && other[0] < one[2] && one[1] < other[3] && other[1] < one[3];
/** Settings, « Général »: its switch touched, then « Enregistrer », as he would. The small player is there, and in nobody's way. */
async function turn(on, name) {
    await settings('general', 'show-m3u-playlists');
    assert.equal(await toggle().getAttribute('aria-checked'), String(!on), 'Its switch before the touch.');
    const before = await places();
    await row('show-m3u-playlists').scrollIntoViewIfNeeded();
    await toggle().click();
    await until(() => toggle().getAttribute('aria-checked'), (is) => is === String(on), 'The switch must move.');
    const save = byId('save-settings').first();
    await save.waitFor({ timeout: 5000 });
    await delay(700);
    const during = await places();
    await shot(`${name}, avant d’enregistrer`);
    await save.click({ noWaitAfter: true, timeout: 8000 });
    await save.waitFor({ state: 'hidden', timeout: 10000 });
    await delay(800);
    const after = await places();
    console.log(`SEEN ${name}, small player ${JSON.stringify({ before: before.mini, during, after: after.mini })}`);
    assert.ok(!cross(during.mini, during.save), `The small player covers « Enregistrer »: ${JSON.stringify(during)}`);
}
/** Every screen where M3U could be read, but its own switch: all that says it. */
async function everywhere() {
    const said = {};
    const read = async (name) => {
        const found = await saysM3u();
        if (found.length) said[name] = found;
    };
    for (const [name, path] of [
        ['Accueil', '/workspace/dashboard'],
        ['Films', inAccount('vod')],
        ['Direct', inAccount('live')],
        ['Favoris', '/workspace/global-favorites'],
        ['Historique', '/workspace/global-recent'],
        ['Comptes', '/workspace/sources'],
        ['Réglages', '/workspace/settings'],
    ]) {
        await go(path);
        await until(() => phone.page.evaluate(() => location.pathname), (at) => at.startsWith(path), `${name} must open.`);
        await delay(2000);
        await read(name);
    }
    // « about » opens « Général », where its own switch is: not one of these.
    for (const part of ['appearance', 'playback', 'epg', 'dashboard', 'tmdb', 'phone-app', 'backup']) {
        await go(`/workspace/settings/${part}`);
        await delay(1500);
        const at = await phone.page.evaluate(() => location.pathname);
        if (!at.endsWith(part)) console.log(`SEEN « ${part} » opened ${at}`);
        await read(`Réglages, ${part}`);
    }
    await addAccount();
    await read('Ajouter un compte');
    await closeDialog();
    return said;
}

// ------------------------------------------------------- a channel, then a film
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
let before = null;
/** A channel, then another film each time; what was seen of it: 'plays', 'BLOCKED', or where it stopped before. */
async function round(turnOf) {
    await phone.page.evaluate(() => window.syntheticWatch.fresh());
    shell('logcat', '-c');
    await go(inAccount('live'));
    await phone.page.locator(TILE).first().waitFor({ timeout: 40000 });
    await delay(turnOf === 1 ? 2000 : 1200);
    await phone.page.locator(TILE).nth(1 + (turnOf % 3)).click({ timeout: 15000 });
    const channel = await plays((one) => one.channel, 30);
    if (!channel) return { said: `no channel ${JSON.stringify(await videos())}` };
    if (turnOf === 1) await shot('A chaîne');
    else await delay(800);
    await go(inAccount('vod'));
    await imported();
    await phone.page.locator(CARD).nth(1 + turnOf).click({ timeout: 20000 });
    await byId('vod-primary-action').first().click({ timeout: 30000 });
    const isNew = (one) => one.film && one.film !== before;
    const film = await plays(isNew, 15);
    before = (film ?? (await videos()).find(isNew))?.film ?? before;
    if (film) return { film: true, said: `film ${film.film} at ${film.at} s, the channel was at ${channel.at} s` };
    return { film: false, said: `BLOCKED ${JSON.stringify(await videos())}` };
}
async function rounds() {
    const end = Date.now() + 235_000;
    const seen = [];
    let right = 0;
    let blocked = 0;
    for (let turnOf = 1; turnOf <= 7 && Date.now() < end; turnOf++) {
        const from = Date.now();
        let now;
        try {
            now = await round(turnOf);
        } catch (error) {
            now = { said: `stopped: ${error.message.split('\n')[0]}` };
        }
        seen.push(now);
        console.log(`SEEN round ${turnOf} (${((Date.now() - from) / 1000).toFixed(0)} s): ${now.said}`);
        const page = async () => (await phone.page.evaluate(() => window.syntheticWatch.read())).join(' ; ');
        if (now.film && (right += 1) === 1) tell(`round ${turnOf}, right, the page`, await page(), 5400);
        if (now.film || (blocked += 1) > 2) continue;
        await shot(`A film bloqué ${turnOf}`);
        tell(`round ${turnOf}, NOT right, the page`, await page());
        tell(`round ${turnOf}, NOT right, Android`, android(), 5400);
        tell(`round ${turnOf}, NOT right, its sound`, focus(), 3600);
        if (now.film !== false) continue;
        // As Android's own button would.
        await phone.page.evaluate(() => window.AuroraPhone.receive('media', ['play', 0]));
        const again = await plays((one) => one.film === before, 8);
        console.log(`SEEN round ${turnOf}, « Lecture » pressed: ${again ? `it plays, ${again.at} s` : `STILL ${JSON.stringify(await videos())}`}`);
    }
    return seen;
}

await withAccount(async () => {
    forgetShots();
    console.log(`SEEN language ${await phone.page.evaluate(() => `${document.documentElement.lang}, ${innerWidth} x ${innerHeight}`)}`);
    console.log(`SEEN watch: ${await phone.page.evaluate(watchVideos)}`);

    await check('A1', 'the options gone from « Lecture » and « Tableau de bord »', async () => {
        for (const [part, id, gone] of [['playback', 'show-captions', 'stream-format'], ['dashboard', 'dashboard-hero', 'show-dashboard'], ['general', 'show-m3u-playlists', 'portal-connectivity-guard']]) {
            await settings(part, id);
            const ids = await rows();
            await shot(`A ${part}, en haut`);
            assert.ok(!ids.includes(gone), `${gone} is still there: ${ids}`);
            const words = await phone.page.evaluate(() => document.body.innerText);
            assert.ok(!GONE.test(words), `Still said: ${GONE.exec(words)?.[0]}`);
        }
        return 'none of the three is there, by its row or by its words';
    });
    await check('A2', 'a channel then a film play as before, Home is there', async () => {
        await go('/workspace/dashboard');
        await until(() => phone.page.evaluate(() => location.pathname), (at) => at === '/workspace/dashboard', 'Home must open.');
        const seen = await rounds();
        await shot('A film');
        const played = seen.filter(({ film }) => film).length;
        assert.equal(played, seen.length, `${played} films out of ${seen.length} played by themselves.`);
        return `${played} films out of ${seen.length} played by themselves`;
    });

    await check('B1', 'M3U off from the start: nothing says it', async () => {
        await settings('general', 'show-m3u-playlists');
        assert.equal(await toggle().getAttribute('aria-checked'), 'false', 'Off from the start.');
        const own = await saysM3u();
        await row('show-m3u-playlists').scrollIntoViewIfNeeded();
        await delay(500);
        await shot('B1 Général, éteint');
        const said = await everywhere();
        await addAccount();
        await shot('B1 Ajouter un compte, éteint');
        const kinds = await byId('welcome-kind-m3u').count();
        await closeDialog();
        assert.deepEqual(said, {}, `Still said: ${JSON.stringify(said)}`);
        assert.equal(kinds, 0, 'No choice between two kinds.');
        return `its own row alone: ${JSON.stringify(own)}`;
    });
    await check('B2', 'switched on: the choice comes back, and « ⋯ », and « Métadonnées »', async () => {
        await turn(true, 'B2 Général, allumé');
        await addAccount();
        await byId('welcome-kind-xtream').first().waitFor({ timeout: 5000 });
        await byId('welcome-kind-m3u').first().waitFor({ timeout: 5000 });
        await shot('B2 Ajouter un compte, allumé');
        await byId('welcome-kind-m3u').first().click();
        await delay(1000);
        const form = await dialog().innerText();
        await closeDialog();
        const more = await phone.page.evaluate(() => ({
            button: Boolean(document.querySelector('[data-test-id="rail-more"]')?.getClientRects().length),
            tab: document.querySelector('[data-test-id="rail-more-tab-m3u"]')?.textContent.trim() ?? null,
        }));
        await settings('tmdb', 'tmdb-enable');
        const own = phone.page.locator('[data-test-id="tmdb-enabled"] [role="switch"]');
        assert.equal(await own.getAttribute('aria-checked'), 'false', 'TMDB is off on a new phone.');
        assert.equal(await row('tmdb-m3u-vod-details').count(), 0, 'Off, it has no row for M3U.');
        await own.click();
        await row('tmdb-m3u-vod-details').first().waitFor({ timeout: 10000 });
        await shot('B2 Métadonnées, allumées');
        await own.click();
        await row('tmdb-m3u-vod-details').first().waitFor({ state: 'detached', timeout: 10000 });
        assert.match(form, /m3u/i);
        assert.equal(more.tab !== null, true, 'Its page must be under « ⋯ ».');
        return `« ⋯ » ${JSON.stringify(more)}; « Métadonnées » has its row; the form: ${form.replace(/\s+/g, ' ').slice(0, 160)}`;
    });
    await check('B3', 'switched off again: nothing says it any more', async () => {
        await turn(false, 'B3 Général, éteint de nouveau');
        const said = await everywhere();
        await addAccount();
        await shot('B3 Ajouter un compte, éteint de nouveau');
        const kinds = await byId('welcome-kind-m3u').count();
        await closeDialog();
        assert.deepEqual(said, {}, `Still said: ${JSON.stringify(said)}`);
        assert.equal(kinds, 0, 'No choice between two kinds.');
        return 'nothing left';
    });
    key(HOME);
});
