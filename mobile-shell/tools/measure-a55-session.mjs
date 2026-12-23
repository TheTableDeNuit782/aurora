/** The monthly session on Google's A55 (APK-MOBILE.md, 3.34), in one command: ten openings from nothing, three
 * scrolls of Films, the same cards three times in the app and three times in Chrome, the memory of each.
 * A measure, not a test: it says every figure as soon as it has it, and what could not be read.
 * Rehearsed whole on a test emulator, the app just installed and never opened with an account of ours:
 * ANDROID_HOME=/path/to/sdk node mobile-shell/tools/measure-a55-session.mjs emulator-5554 [openings] [films,openings,cards,chrome]
 * One part missed is played again alone. SHOTS=/some/folder : the screen of each part that fails is kept there.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import {
    alikeOf, androidPicturesOf, attach, buildCards, doorOf, drawnOf, flicksOf, launchOf, memoryOf, picturesOf, placeOf, readPictures, spread, switchOf,
    watchPictures,
} from './a55-session.mjs';

const serial = process.argv[2];
const openings = Number(process.argv[3] ?? 10);
const PARTS = ['films', 'cards', 'openings', 'chrome'];
const asked = process.argv[4]?.split(',') ?? PARTS;
assert.ok(asked.every((name) => PARTS.includes(name)), `The parts: ${PARTS}`);
assert.ok(serial && process.env.ANDROID_HOME, 'Set ANDROID_HOME and pass a serial.');
const ADB = join(process.env.ANDROID_HOME, 'platform-tools/adb');
const adb = (...args) => execFileSync(ADB, ['-s', serial, ...args], { encoding: 'utf8', timeout: 90000, maxBuffer: 1 << 26 }).trim();
// Never the phone of someone, plugged in here: a test emulator, or the A55 lent by Google, at the end of its tunnel.
const model = adb('shell', 'getprop', 'ro.product.model');
const simulated = serial.startsWith('emulator-');
assert.ok(simulated || (/^(localhost|127\.0\.0\.1):\d+$/.test(serial) && model === 'SM-A5560'), `Not a phone for tests: ${model}`);

const APP = 'aurora.app';
const CHROME = 'com.android.chrome';
const SITE = 'http://synthetic.invalid';
const ACCOUNT = 'synthetic-session';
const FILMS = 320;
const CARDS = 300;
const FLICKS = 14;
const HELD = 300;
const begun = Date.now();
/** Google takes its phone back after 15 min: no part begins after 9, and none goes on after 12. */
const late = (minutes) => !simulated && Date.now() - begun > minutes * 60000;
setInterval(() => {
    if (!late(12)) return;
    say('la séance', 'ARRÊTÉE à 12 min');
    process.exit(1);
}, 1000).unref();
const say = (what, value) => console.log(`SEEN ${what} : ${typeof value === 'string' ? value : JSON.stringify(value)}`);
/** What is in front, and its picture: a finger that moves nothing is explained by one of the two. */
function shown(name) {
    const line = (what, word) => adb('shell', 'dumpsys', ...what).split('\n').find((said) => said.includes(word))?.trim() ?? '?';
    say(`${name}, devant`, `${line(['window'], 'mCurrentFocus')} ; ${line(['activity', 'activities'], 'topResumedActivity')}`);
    say(`${name}, lu à l’écran`, texts().join(' | ').slice(0, 500));
    if (!process.env.SHOTS) return;
    const picture = execFileSync(ADB, ['-s', serial, 'exec-out', 'screencap', '-p'], { timeout: 30000, maxBuffer: 1 << 26 });
    writeFileSync(join(process.env.SHOTS, `96 ${name.replace(/[^\p{L}\p{N} ]/gu, ' ')}.png`), picture);
}
/** One part that fails must not hide the others: on that phone, each minute counts. */
async function part(name, does) {
    const from = Date.now();
    if (late(9)) {
        process.exitCode = 1;
        return say(name, 'PAS JOUÉE, plus le temps');
    }
    try {
        await does();
        say(`${name}, durée`, `${Math.round((Date.now() - from) / 1000)} s`);
    } catch (error) {
        process.exitCode = 1;
        say(name, `RATÉ, ${String(error.stderr || error.message).trim().replace(/\s*\n\s*/g, ' | ').slice(0, 600)}`);
        try {
            shown(name);
        } catch {
            // The phone answers no more: the next part says it.
        }
    }
}
async function until(read, message, seconds = 30) {
    for (const end = Date.now() + seconds * 1000; Date.now() < end; await delay(300)) {
        const value = await read();
        if (value) return value;
    }
    return assert.fail(message);
}
const start = () => adb('shell', 'am', 'start', '-W', '-n', `${APP}/fr.aurora.telephone.ui.MainActivity`);
const drawn = () => until(() => drawnOf(adb('logcat', '-d', '-s', 'ActivityTaskManager:I')), 'The page never said it was ready.', 60);
const home = () => adb('shell', 'input', 'keyevent', '3');
const [wide, high] = /(\d+)x(\d+)/.exec(adb('shell', 'wm', 'size').split('\n').pop()).slice(1).map(Number);

// ------------------------------------------------------- the debugging door
const forwarded = [];
const socketOf = (name) => doorOf(adb('shell', 'cat', '/proc/net/unix'), name);
async function door(name, wanted) {
    const socket = await until(() => socketOf(name), `No door « ${name} » is open.`, 20);
    const port = adb('forward', 'tcp:0', `localabstract:${socket}`);
    forwarded.push(port);
    return attach(port, wanted);
}
const words = ['en', 'fr'].map((language) => JSON.parse(readFileSync(new URL(`../../apps/web/src/assets/i18n/${language}.json`, import.meta.url), 'utf8')));
const labels = (path) => words.map((said) => path.split('.').reduce((at, key) => at[key], said));
const XML = '/data/local/tmp/a55-session.xml';
const screen = () => adb('shell', `rm -f ${XML}; uiautomator dump ${XML} >/dev/null 2>&1; cat ${XML} 2>/dev/null; true`);
const texts = () => [...new Set([...screen().matchAll(/(?:text|content-desc)="([^"]+)"/g)].map(([, text]) => text))];
/** Found as a user would, scrolled to if it must be. */
async function find(path, look = placeOf) {
    let xml = '';
    for (let attempt = 0; attempt < 12; attempt++) {
        xml = screen();
        const place = look(xml, labels(path));
        // Behind the bar at the bottom, the bar would be touched.
        if (place && place.y < high * 0.88) return place;
        if (xml && attempt > 2) adb('shell', 'input', 'swipe', ...[wide / 2, high * 0.7, wide / 2, high * 0.4, 400].map((at) => String(Math.round(at))));
        await delay(700);
    }
    say('les nœuds qui lui ressemblent', alikeOf(xml, labels(path)).join(' | ').slice(0, 1200) || `aucun, sur ${xml.length} signes lus`);
    return assert.fail(`« ${labels(path).join(' / ')} » is not on the screen.`);
}
async function touch(path, look) {
    const { x, y } = await find(path, look);
    adb('shell', 'input', 'tap', String(x), String(y));
}
/** The app's own door, never another app's. */
const ownDoor = () => `webview_devtools_remote_${adb('shell', 'pidof', APP)}`;
/** An Android for developers, as the emulators': the engine keeps every app's door open, whatever the app asks. Only the switch tells there. */
const alwaysOpen = adb('shell', 'getprop', 'ro.debuggable') === '1';
/** What the page says of its own switch, 'true' or 'false': Android was seen calling it off while the screen showed it on. */
const switchSaid = (page) => page.run(() => document.querySelector('[data-test-id="phone-web-debug"] button')?.getAttribute('aria-checked'));
/** The app opened from nothing, its switch « Debugging from a PC » turned on by the finger: that phone is not rooted.
 * Already on, it is left on at the end too. */
async function openDoor() {
    adb('shell', 'am', 'force-stop', APP);
    adb('logcat', '-c');
    start();
    await drawn();
    await delay(2000);
    let page;
    let already = socketOf(ownDoor()) !== null;
    if (!already || alwaysOpen) {
        await touch('WORKSPACE.SHELL.OPEN_SETTINGS');
        await touch('SETTINGS.NAV_PHONE_APP', (xml, names) => placeOf(xml, names, 'class="android.widget.Button"', true));
        const toggle = ['SETTINGS.PHONE_APP.WEB_DEBUG', (xml, names) => switchOf(xml, names, high * 0.05)];
        await find(...toggle);
        if (alwaysOpen) {
            page = await door(ownDoor());
            already = (await switchSaid(page)) === 'true';
        }
        if (!already) {
            await touch(...toggle);
            // The switch on opens the door; where the door is always open, the page says it.
            const on = async () => (alwaysOpen ? (await switchSaid(page)) === 'true' : socketOf(ownDoor()) !== null);
            await until(on, 'The finger did not turn the switch on.', 15);
        }
        if (alwaysOpen) say('l’interrupteur allumé, vu par Android', alikeOf(screen(), labels(toggle[0])).join(' | ').slice(0, 900));
    }
    return { page: page ?? (await door(ownDoor())), already };
}
/** Turned off again: a door open costs the page something. */
async function closeDoor(page) {
    await go(page, '/workspace/settings/phone-app');
    const is = async (state) => (await switchSaid(page)) === state;
    await until(() => is('true'), 'The switch is not there, or not on.');
    await page.run(() => void setTimeout(() => document.querySelector('[data-test-id="phone-web-debug"] button').click(), 200));
    // Its door closed, the page answers no more.
    if (alwaysOpen) await until(() => is('false'), 'The switch is still on.');
    await delay(1500);
    page.close();
    assert.equal(alwaysOpen || socketOf(ownDoor()) === null, true, 'The door is still open.');
}
const go = (page, path) =>
    page.run((to) => {
        history.pushState({}, '', to);
        dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
    }, path);

// ------------------------------------------------- the provider, by that door
const category = { category_id: '201', category_name: 'Synthetic films', parent_id: 0 };
const films = Array.from({ length: FILMS }, (_, at) => ({
    num: at + 1, name: `Synthetic film ${at + 1}`, stream_type: 'movie', stream_id: 20001 + at, stream_icon: `${SITE}/poster/${at + 1}.jpg`,
    rating: '7.5', rating_5based: 3.8, added: String(1700000000 - at * 60), category_id: '201', container_extension: 'mp4', custom_sid: '', direct_source: '',
}));
const now = () => Math.floor(Date.now() / 1000);
const signedIn = () => ({
    user_info: {
        username: 'synthetic', password: 'synthetic', message: '', auth: 1, status: 'Active', exp_date: String(now() + 86400 * 365), is_trial: '0',
        active_cons: '0', created_at: String(now() - 86400 * 365), max_connections: '1', allowed_output_formats: ['m3u8', 'ts'],
    },
    server_info: { url: 'synthetic.invalid', port: '80', https_port: '', server_protocol: 'http', rtmp_port: '', timezone: 'UTC', timestamp_now: now(), time_now: '2026-01-01 00:00:00' },
});
const answer = (action) => ({ get_vod_categories: [category], get_vod_streams: films })[action] ?? (/^get_(live|series|vod)/.test(action) ? [] : signedIn());
/** What the page asks of the provider is answered here: no server in the phone, nothing on the network. */
async function provide(page) {
    const poster = await page.run(() => {
        const canvas = Object.assign(document.createElement('canvas'), { width: 600, height: 900 });
        const pen = canvas.getContext('2d');
        for (let line = 0; line < 45; line++) {
            pen.fillStyle = `hsl(${line * 8} 60% 40%)`;
            pen.fillRect(0, line * 20, 600, 20);
        }
        return canvas.toDataURL('image/jpeg', 0.8).split(',')[1];
    });
    const asked = { catalogue: 0, posters: 0 };
    page.on('Fetch.requestPaused', ({ requestId, request }) => {
        const { pathname, searchParams } = new URL(request.url);
        const image = pathname.startsWith('/poster/');
        asked[image ? 'posters' : 'catalogue']++;
        const action = searchParams.get('action');
        const body = pathname.endsWith('/provider-targets') ? { targetId: 'synthetic' } : { action, payload: answer(action) };
        const headers = { 'Content-Type': image ? 'image/jpeg' : 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': image ? 'max-age=31536000' : 'no-store' };
        page.send('Fetch.fulfillRequest', {
            requestId, responseCode: 200, responseHeaders: Object.entries(headers).map(([name, value]) => ({ name, value })),
            body: image ? poster : Buffer.from(JSON.stringify(body)).toString('base64'),
        }).catch(() => {}); // the page left meanwhile
    });
    await page.send('Fetch.enable', { patterns: ['*/api/provider-targets*', '*/api/xtream*', `${SITE}/*`].map((urlPattern) => ({ urlPattern })) });
    return asked;
}
/** As the app's own form keeps an account. */
const keepAccount = (page) =>
    page.run((account) => new Promise((done, failed) => {
        const open = indexedDB.open('iptvnator', 1);
        open.onerror = () => failed(open.error);
        open.onsuccess = () => {
            const write = open.result.transaction('playlists', 'readwrite');
            write.objectStore('playlists').put(account);
            write.oncomplete = () => done(open.result.close());
            write.onabort = () => failed(write.error);
        };
    }), { _id: ACCOUNT, title: 'Synthetic account', serverUrl: SITE, username: 'synthetic', password: 'synthetic', xtreamContentTypes: ['movie'], importDate: new Date().toISOString() });
/** Taken back, and what was read with it. */
const forgetAccount = (page) =>
    page.run(async (account) => {
        const change = (name, store, how) => new Promise((done, failed) => {
            const open = indexedDB.open(name);
            open.onerror = () => failed(open.error);
            open.onsuccess = () => {
                const base = open.result;
                if (!base.objectStoreNames.contains(store)) return done(base.close());
                const write = base.transaction(store, 'readwrite');
                how(write.objectStore(store));
                write.oncomplete = () => done(base.close());
                write.onabort = () => failed(write.error);
            };
        });
        await change('iptvnator', 'playlists', (store) => store.delete(account));
        await change('aurora-catalog', 'catalogs', (store) => store.clear());
    }, ACCOUNT);

// --------------------------------------------------------------- the scrolls
async function scroll(name, page, pkg, list, hold) {
    await page.run(watchPictures, list, hold);
    await delay(800);
    adb('shell', 'dumpsys', 'gfxinfo', pkg, 'reset');
    adb('shell', flicksOf(wide, high, hold ? 3 : FLICKS));
    await delay(1200);
    const { gaps, top, title } = await page.run(readPictures);
    const pictures = picturesOf(gaps);
    // Chrome draws outside what Android counts: « 0 drawn, the slowest 4950 ms » said nothing of it.
    const android = pkg === CHROME ? undefined : androidPicturesOf(adb('shell', 'dumpsys', 'gfxinfo', pkg));
    say(name, { ...pictures, descendu: top, titre: title, android });
    // Chromium dates a picture by the screen's beat, ahead of the clock: 300 ms held back were read 250 and 267.
    if (hold) assert.ok(pictures.longest >= hold / 2, `A picture held back ${hold} ms was not seen: ${pictures.longest}`);
    else assert.ok(top > 2000, `The finger did not move the list: ${top}`);
}
async function cards(where, page, pkg) {
    assert.equal(await page.run(buildCards, CARDS), CARDS);
    for (let pass = 1; pass <= 3; pass++) await scroll(`${where}, les ${CARDS} cartes, ${pass}`, page, pkg);
    await scroll(`${where}, une image retenue ${HELD} ms exprès`, page, pkg, undefined, HELD);
}
/** The app and the processes of its page: `named` is theirs alone, the others are Android's or Chrome's. */
function memory(name, main, named) {
    const held = { total: 0, chip: 0, processes: 0 };
    for (const line of adb('shell', 'ps', '-A', '-o', 'PID,ARGS').split('\n')) {
        const [pid, process_ = ''] = line.trim().split(/\s+/);
        if (process_ !== main && !process_.startsWith(named)) continue;
        const { total, chip } = memoryOf(adb('shell', 'dumpsys', 'meminfo', pid));
        held.total += total ?? 0;
        held.chip = chip === null ? held.chip : held.chip + chip;
        held.processes++;
    }
    assert.ok(held.total, `${main} is not running.`);
    say(`${name}, la mémoire en Mo`, held);
}

// --------------------------------------------------------------- the session
let page;
let already = false;
let kept = false;
try {
    adb('shell', 'input', 'keyevent', '224');
    adb('shell', 'wm', 'dismiss-keyguard');
    const version = (pkg) => /versionName=(\S+)/.exec(adb('shell', 'dumpsys', 'package', pkg))?.[1] ?? 'absent';
    say('le téléphone', { model, android: adb('shell', 'getprop', 'ro.build.version.release'), fabricant: adb('shell', 'getprop', 'ro.vendor.api_level'), app: version(APP), moteur: version('com.google.android.webview'), chrome: version(CHROME), ecran: `${wide}x${high}` });

    if (asked.some((name) => name !== 'chrome')) await part('la prise de débogage', async () => {
        ({ page, already } = await openDoor());
        say('la prise de débogage, déjà ouverte', already);
    });
    if (asked.includes('films')) await part('Films dans l’app', async () => {
        const requests = await provide(page);
        kept = true;
        await keepAccount(page);
        const origin = await page.run(() => location.origin);
        await page.send('Page.navigate', { url: `${origin}/workspace/xtreams/${ACCOUNT}/vod` });
        const list = 'app-grid-list';
        const ready = () => page.run(() => !document.querySelector('.aurora-loading, .aurora-loading-placeholder') && document.querySelectorAll('app-grid-list .grid-list__grid > mat-card').length).catch(() => 0);
        // The loading screen of a new account comes over its first cards: they must have stayed.
        let since = 0;
        const stays = async () => {
            since = (await ready()) ? since || Date.now() : 0;
            return since > 0 && Date.now() - since >= 2500;
        };
        await until(stays, 'Films never kept its cards.', 60);
        for (let pass = 1; pass <= 3; pass++) await scroll(`Films dans l’app, ${pass}`, page, APP, list);
        say('demandé au faux fournisseur', requests);
        memory('l’app après Films', APP, 'com.google.android.webview:sandboxed_process');
    });
    if (asked.includes('cards')) await part('les cartes dans l’app', async () => {
        await page.send('Fetch.disable');
        // A file of the app instead of its page: nothing of Aurora runs any more behind the cards.
        const origin = await page.run(() => location.origin);
        await page.send('Page.navigate', { url: `${origin}/assets/i18n/fr.json` });
        await until(() => page.run(() => document.readyState === 'complete' && location.pathname.endsWith('.json')).catch(() => false), 'The app does not leave its page.');
        await cards('l’app', page, APP);
        memory('l’app avec les cartes', APP, 'com.google.android.webview:sandboxed_process');
        await page.send('Page.navigate', { url: `${origin}/` });
        await until(() => page.run(() => !!window.AuroraPhone && !document.getElementById('initial-splash')).catch(() => false), 'Aurora does not come back.', 60);
    });
    if (asked.includes('openings')) await part('les ouvertures', async () => {
        await closeDoor(page);
        home();
        await delay(2000);
        const seen = { first: [], ready: [], back: [] };
        // Android did something else than asked: said beside the figures, never a reason to lose them.
        const other = [];
        // One more, not counted: the first after a change of page prepares its code.
        for (let opening = 0; opening <= openings; opening++) {
            adb('shell', 'am', 'force-stop', APP);
            adb('logcat', '-c');
            await delay(1000);
            const { state, first } = launchOf(start());
            const ready = await drawn();
            if (state !== 'COLD') other.push(`ouverture ${opening} : ${state}`);
            if (opening) {
                seen.first.push(first);
                seen.ready.push(ready);
            }
            await delay(2500);
            home();
            await delay(1000);
        }
        for (let again = 1; again <= 5; again++) {
            const { state, first } = launchOf(start());
            if (state !== 'HOT') other.push(`retour ${again} : ${state}`);
            seen.back.push(first);
            await delay(1000);
            home();
            await delay(1500);
        }
        for (const [name, goal, values] of [['la 1re image', 500, seen.first], ['l’Accueil prêt', 2500, seen.ready], ['le retour', 150, seen.back]])
            say(`${name}, en ms (but : ${goal})`, { ...spread(values), chacune: values });
        if (other.length) say('pas comme demandé', other);
    });
    if (asked.includes('chrome')) await part('les cartes dans Chrome', async () => {
        // Its question about notifications is answered before it is asked: a window of its own would take the finger.
        adb('shell', 'pm', 'grant', CHROME, 'android.permission.POST_NOTIFICATIONS');
        // Chrome reads this file once it is named « the app being debugged »: none of its welcome screens.
        adb('shell', `echo '_ --disable-fre --no-first-run --no-default-browser-check' > /data/local/tmp/chrome-command-line`);
        adb('shell', 'am', 'set-debug-app', '--persistent', CHROME);
        adb('shell', 'am', 'force-stop', APP);
        adb('shell', 'am', 'force-stop', CHROME);
        adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', 'about:blank', CHROME);
        await delay(4000);
        page = await door('chrome_devtools_remote', ({ url }) => url === 'about:blank');
        await cards('Chrome', page, CHROME);
        memory('Chrome avec les cartes', CHROME, `${CHROME}:`);
    });
    say('la séance entière', `${((Date.now() - begun) / 60000).toFixed(1)} min`);
    // Google wipes its phone; a test emulator is used again.
    if (kept && simulated)
        await part('le compte d’essai retiré', async () => {
            ({ page } = await openDoor());
            await forgetAccount(page);
            if (!already) await closeDoor(page);
            // Hidden before it is closed: Android then writes what the page keeps.
            home();
            await delay(3000);
        });
} finally {
    // The phone as it was: Chrome no longer « debugged », no door, no file.
    page?.close();
    for (const port of forwarded) try { adb('forward', '--remove', `tcp:${port}`); } catch { /* gone with the phone */ }
    for (const left of ['rm -f /data/local/tmp/chrome-command-line', `rm -f ${XML}`, 'am clear-debug-app', `am force-stop ${CHROME}`, `am force-stop ${APP}`])
        try { adb('shell', left); } catch { /* the same */ }
}
