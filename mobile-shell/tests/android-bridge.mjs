/** Never committed (3.12, the fall of android-media-buttons on Android 17, run 53060414377). The player closes as the app is left, its small window opens empty
 * and goes; the app is opened again at four moments of it. Does the user get his app back, whole, and is there one of it? Takes up to 470 s. */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { API, HOME, adb, assert, check, closeApp, delay, forgetShots, key, openApp, openIt, phone, shell, shot, until, withAccount } from './cases-kit.mjs';

const began = Date.now();
const LONGEST = 400000;

function clip() {
    const folder = mkdtempSync(join(tmpdir(), 'reopen-'));
    try {
        const file = join(folder, 'clip.webm');
        execFileSync(createRequire(import.meta.url)('ffmpeg-static'), [
            ...['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=25'],
            ...['-c:v', 'libvpx', '-deadline', 'realtime', '-b:v', '1M', '-t', '5', file],
        ]);
        return readFileSync(file).toString('base64');
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
}
const FILM = clip();

/** What Android has of the app: each of its activities (its name, what Android writes after it), the one in front, a small window or not. */
function activities() {
    const said = shell('dumpsys', 'activity', 'activities');
    const all = {};
    for (const [, id, rest] of said.matchAll(/ActivityRecord\{(\w+) u0 aurora\.app\/\S*MainActivity([^}]*)\}/g)) all[id] = rest.trim();
    const top = /topResumedActivity=ActivityRecord\{(\w+) \S+ (\S+)/.exec(said);
    return { all, front: top ? (top[2].includes('aurora.app') ? top[1] : 'another app') : 'none', pinned: said.includes('mode=pinned') };
}
const service = () => shell('dumpsys', 'activity', 'services', 'aurora.app').includes('MediaButtonsService');

/** Every page of the app, old or new; one that does not answer is said too. */
const pages = () =>
    Promise.all(
        phone.page
            .context()
            .pages()
            .map((page) =>
                Promise.race([
                    page
                        .evaluate(() => ({ width: innerWidth, hidden: document.hidden, small: window.AuroraPhone?.small === true, age: Math.round(performance.now() / 1000) }))
                        .catch((error) => ({ lost: error.message.slice(0, 50) })),
                    delay(1500).then(() => ({ silent: true })),
                ]).then((said) => ({ first: page === phone.page, ...said }))
            )
    );

/** A player as ours is to the page (android-media-buttons.mjs), playing. */
const play = () =>
    phone.page.evaluate(async (base64) => {
        if (!window.syntheticFilm) {
            const video = document.createElement('video');
            video.muted = true;
            video.loop = true;
            video.style.cssText = 'position:fixed;top:120px;left:0;width:100%;height:220px;z-index:2147483647;background:#000';
            video.src = URL.createObjectURL(new Blob([Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0))], { type: 'video/webm' }));
            window.syntheticFilm = video;
            navigator.mediaSession.setActionHandler('play', () => video.play());
            navigator.mediaSession.setActionHandler('pause', () => video.pause());
            navigator.mediaSession.metadata = new MediaMetadata({ title: 'Synthetic film', artist: 'Synthetic line' });
            navigator.mediaSession.setPositionState({ position: 60, duration: 3000 });
        }
        document.body.append(window.syntheticFilm);
        await window.syntheticFilm.play();
    }, FILM);

/** What Android did with the app, in its own words. */
const events = () =>
    adb('logcat', '-b', 'events', '-d', '-v', 'time')
        .split('\n')
        .filter((line) => /\bwm_/.test(line) && (/aurora/.test(line) || /wm_task_(removed|created|moved)|wm_enter_pip|wm_exit_pip/.test(line)))
        .map((line) => line.trim().replace(/fr\.aurora\.telephone\.ui\./g, '').replace(/\s+/g, ' ').slice(6, 190));

const WAYS = {
    // The test, word for word: no small window any more, no card any more, then its icon.
    test: async () => {
        await until(activities, ({ pinned }) => !pinned, 'Empty, the small window must close.');
        await until(service, (runs) => !runs, 'Its card must go with it.');
    },
    // The very moment it is no longer there.
    once: async () => {
        while (activities().pinned) await delay(20);
    },
    // The page has just asked for it to go: it is still there, or leaving.
    during: () => phone.page.evaluate(() => undefined),
    // A finger that takes its time.
    later: async () => {
        await until(activities, ({ pinned }) => !pinned, 'Empty, the small window must close.');
        await delay(1200);
    },
};

let shots = 0;
let told = false;
async function turn(way, number) {
    const before = activities();
    const id = before.front;
    assert.ok(before.all[id] !== undefined, `The app must be in front before: ${JSON.stringify(before)}`);
    const full = await phone.page.evaluate(() => innerWidth);
    await play();
    await delay(1200);
    adb('logcat', '-b', 'events', '-c');
    await phone.page.evaluate(() => {
        setTimeout(() => {
            window.syntheticFilm.remove();
            const busy = performance.now() + 4000;
            while (performance.now() < busy);
        });
    });
    key(HOME);
    await until(activities, ({ pinned }) => pinned, 'Not told yet, Android must open it.', 24);
    await WAYS[way]();
    const from = Date.now();
    openIt();
    const opened = Date.now() - from;
    const seen = [];
    let said;
    // As it was within three seconds, it stays so; anything else is followed for fifteen.
    while (Date.now() - from < 15000) {
        const now = activities();
        said = { at: Date.now() - from, ids: Object.entries(now.all).map(([one, rest]) => `${one === id ? 'old' : 'NEW'}(${rest})`), front: now.front === id ? 'old' : now.front, pages: await pages() };
        said.front = now.all[now.front] !== undefined && now.front !== id ? 'NEW' : said.front;
        seen.push(said);
        const first = said.pages.find(({ first: one }) => one);
        said.same = said.ids.length === 1 && said.front === 'old' && first?.width === full && first.hidden === false;
        if (said.same && said.at > 3000) break;
        if (!said.same && said.at > 2000 && shots < 5) await shot(`${way} ${number} at ${said.at} ms (${++shots})`);
        await delay(300);
    }
    const what = said.same ? (seen.length > 1 && !seen[0].same ? 'same, late' : 'same') : said.front === 'NEW' ? 'NEW' : said.front === 'old' ? 'NARROW' : 'BEHIND';
    console.log(`SEEN ${way} ${number} ${what}, opened in ${opened} ms, whole at ${full}`);
    if (what !== 'same' || !told) {
        for (const one of seen.filter((_, at) => at < 4 || at % 6 === 0 || at === seen.length - 1))
            console.log(`SEEN ${way} ${number} ${one.at} ms: ${one.ids.join(' ')}, front ${one.front}, ${JSON.stringify(one.pages)}`);
        for (const line of events().slice(0, 60)) console.log(`SEEN ${way} ${number} | ${line}`);
        told ||= what === 'same';
    }
    if (!said.same) {
        await closeApp();
        await openApp();
    }
    return what;
}

await withAccount(async () => {
    forgetShots();
    await check('R', 'the player closed as the app is left, then the app opened again', async () => {
        const all = { test: [], once: [], during: [], later: [] };
        for (let number = 1; number <= 7; number++)
            for (const way of Object.keys(all)) {
                if (Date.now() - began > LONGEST) break;
                try {
                    all[way].push(await turn(way, number));
                } catch (error) {
                    all[way].push('KO');
                    console.log(`SEEN ${way} ${number} KO ${error.message.replace(/\s+/g, ' ').slice(0, 300)}`);
                    for (const line of events().slice(-40)) console.log(`SEEN ${way} ${number} | ${line}`);
                    await closeApp();
                    await openApp();
                }
            }
        return `Android ${API}: ${Object.entries(all)
            .map(([way, list]) => `${way}: ${list.join(', ')}`)
            .join(' ; ')}`;
    });
});
