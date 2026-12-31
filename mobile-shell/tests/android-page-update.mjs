/** Never committed. A film the page hands over to Android's player on its way: the page must let go of it (DEFAUT-TELEPHONE-FILM-PAUSE-A-ZERO-F5).
 * Its provider's side is counted, and the page's own player starts just after Android was asked, as seen on 31 Dec 2026.
 * Takes up to 700 s. */
import {
    CARD, HOME, API, assert, byId, check, delay, forgetShots, go, imported, inAccount, key, openApp, phone, places, reach, shell, shot, withAccount,
} from './cases-kit.mjs';

/** In the page, once by opening: no frame decoded, so Android gets the film 1.75 s later; the page's own `play` runs only then. */
function wakeLate(keepsLoading) {
    if (window.syntheticLate) return 'already there';
    const late = (window.syntheticLate = { video: null, opened: 0, bridge: 'heard' });
    HTMLVideoElement.prototype.getVideoPlaybackQuality = () => ({
        creationTime: performance.now(),
        totalVideoFrames: 0,
        droppedVideoFrames: 0,
        corruptedVideoFrames: 0,
    });
    const { play } = HTMLMediaElement.prototype;
    HTMLMediaElement.prototype.play = function () {
        late.video = this;
        return new Promise(() => undefined);
    };
    const { setAttribute } = Element.prototype;
    HTMLVideoElement.prototype.setAttribute = function (name, value) {
        if (name !== 'autoplay') setAttribute.call(this, name, value);
    };
    if (keepsLoading) {
        const { removeAttribute } = Element.prototype;
        HTMLVideoElement.prototype.removeAttribute = function (name) {
            if (name !== 'preload') removeAttribute.call(this, name);
        };
        const { load } = HTMLMediaElement.prototype;
        HTMLMediaElement.prototype.load = function () {
            setAttribute.call(this, 'preload', 'auto');
            load.call(this);
        };
    }
    document.addEventListener('loadedmetadata', ({ target }) => (late.known = { at: Math.round(performance.now()), preload: target.getAttribute('preload') }), true);
    const send = window.TvShell.postMessage;
    const heard = (message) => {
        const answer = send.call(window.TvShell, message);
        const [order, first] = JSON.parse(message);
        if (order === 'engine' && first === 'open') {
            late.opened += 1;
            const { video } = late;
            setTimeout(() => video && play.call(video).catch(() => undefined), 75);
        }
        return answer;
    };
    window.TvShell.postMessage = heard;
    if (window.TvShell.postMessage !== heard) late.bridge = 'NOT heard';
    return `Android's bridge ${late.bridge}, ${navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0]}`;
}
/** The film as the app shows it, and what the page's own player still has under it. */
const seen = () =>
    phone.page.evaluate(() => {
        const { video, opened } = window.syntheticLate;
        if (!video) return null;
        const own = (name) => Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, name).get.call(video);
        return {
            film: /\/movie\/.*?(\d+)\.\w+$/.exec(video.currentSrc)?.[1] ?? null,
            opened,
            at: Number(video.currentTime.toFixed(2)),
            paused: video.paused,
            loaded: [...Array(video.buffered.length).keys()].map((i) => [video.buffered.start(i), video.buffered.end(i)].map((s) => Number(s.toFixed(2)))),
            wide: video.videoWidth,
            bytes: video.webkitVideoDecodedByteCount,
            page: document.visibilityState,
            preload: video.getAttribute('preload'),
            known: { ...window.syntheticLate.known, ago: Math.round(performance.now() - window.syntheticLate.known?.at) },
            under: { paused: own('paused'), ready: own('readyState'), network: own('networkState'), at: Number(own('currentTime').toFixed(2)) },
        };
    });
const focus = () => {
    const all = shell('dumpsys', 'audio').split('\n');
    const from = all.findIndex((line) => /Audio Focus stack/i.test(line));
    return all
        .slice(from, from + 6)
        .map((line) => line.trim().slice(0, 170))
        .join(' | ');
};

/** One film, never seen since the app opened: how many places it holds, and whether it goes on. */
async function film(rank) {
    await go(inAccount('vod'));
    await imported();
    const before = (await phone.page.evaluate(() => window.syntheticLate.opened)) ?? 0;
    await phone.page.locator(CARD).nth(rank).click({ timeout: 20000 });
    await byId('vod-primary-action').first().click({ timeout: 30000 });
    const end = Date.now() + 20000;
    let now = null;
    while (Date.now() < end) {
        now = await seen();
        if (now && now.opened > before) break;
        await delay(250);
    }
    assert.ok(now && now.opened > before, `never given to Android: ${JSON.stringify(now)}`);
    // Its first seconds, however slow the phone; then what both players hold is settled.
    for (let wait = 0; wait < 32 && !(now.at > 1 && !now.paused); wait++) {
        await delay(250);
        now = await seen();
    }
    await delay(1500);
    now = await seen();
    const held = [...places].filter((one) => one.film === now.film).length;
    return { ...now, held, plays: !now.paused && now.at > 1 };
}

await withAccount(async () => {
    forgetShots();
    await check('P', 'a film handed over holds one place, and plays', async () => {
        const all = [];
        const end = Date.now() + 540_000;
        for (let session = 1; session <= 4; session++) {
            if (session > 1) {
                await phone.device?.close().catch(() => undefined);
                phone.device = undefined;
                shell('am', 'force-stop', 'aurora.app');
                await openApp();
                await phone.page.goto(new URL(inAccount('vod'), phone.page.url()).href);
                await reach();
                await imported();
            }
            const keeps = session % 2 === 0;
            console.log(`SEEN watch, session ${session}, ${keeps ? 'KEEPS LOADING' : 'as before'}: ${await phone.page.evaluate(wakeLate, keeps)}, Android API ${API}`);
            for (let rank = 0; rank < 6 && Date.now() < end; rank++) {
                const name = `session ${session}, film ${rank + 1}`;
                try {
                    const one = await film(rank);
                    all.push(one);
                    console.log(`SEEN ${name}: ${one.plays ? 'PLAYS' : 'BLOCKED'} at ${one.at} s, ${one.held} place(s), the page's own ${JSON.stringify(one.under)}`);
                    if (one.plays && one.held === 1) continue;
                    if (all.filter(({ plays, held }) => !plays || held !== 1).length > 2) continue;
                    console.log(`SEEN ${name}, its sound: ${focus()}`);
                    await shot(`P film ${session}-${rank + 1}`);
                } catch (error) {
                    console.log(`SEEN ${name}, stopped: ${error.message.split('\n')[0].slice(0, 700)}`);
                }
            }
        }
        const played = all.filter(({ plays }) => plays).length;
        const alone = all.filter(({ held }) => held === 1).length;
        const said = `${all.length} films handed over: ${played} play, ${alone} hold one place`;
        console.log(`SEEN total: ${said}`);
        assert.ok(all.length >= 8, `Too few: ${said}`);
        assert.ok(played === all.length && alone === all.length, said);
        return said;
    });
    key(HOME);
});
