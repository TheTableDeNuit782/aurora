/** Thrown away once read (C745 B): the real VLC on a simulated phone, and what Aurora hears once it is closed (OtherPlayerActivity.java,
 * phone-other-player-return.ts). Takes up to 780 s.
 * ANDROID_HOME=/path/to/sdk node mobile-shell/tests/android-vlc.mjs emulator-5554
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { createReadStream, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { _android } from '@playwright/test';

const serial = process.argv[2];
assert.ok(serial?.startsWith('emulator-') && process.env.ANDROID_HOME, 'Set ANDROID_HOME and pass an emulator serial.');
const ADB = join(process.env.ANDROID_HOME, 'platform-tools/adb');
const adb = (...args) => execFileSync(ADB, ['-s', serial, ...args], { encoding: 'utf8', timeout: 180000, maxBuffer: 64 * 1024 * 1024 });
const VLC = 'org.videolan.vlc';
const APK = 'https://download.videolan.org/pub/videolan/vlc-android/3.7.2/VLC-Android-3.7.2-x86_64.apk';
const SUM = '7164a458c07daf4c0f4f0ca7d9367fdff329c47c5a30e34e7c077f8d43570a26';
const MAIN = 'aurora.app/fr.aurora.telephone.ui.MainActivity';
const LIST = 'synthetic-vlc';
const SECONDS = 120;
const folder = mkdtempSync(join(tmpdir(), 'vlc-'));
const shot = (name) => {
    if (!process.env.SHOTS) return;
    mkdirSync(process.env.SHOTS, { recursive: true });
    const png = execFileSync(ADB, ['-s', serial, 'exec-out', 'screencap', '-p'], { maxBuffer: 64 * 1024 * 1024 });
    writeFileSync(join(process.env.SHOTS, `${name}.png`), png);
};

const activities = () => adb('shell', 'dumpsys', 'activity', 'activities');
const front = () => /topResumedActivity=ActivityRecord\{(.+?)\}/.exec(activities())?.[1] ?? '';
const auroraIsFront = () => front().includes('.ui.MainActivity');
const vlcIsFront = () => front().includes(VLC);
const press = (key) => adb('shell', 'input', 'keyevent', key);
const running = (app) => adb('shell', `pidof ${app} || true`).trim();
/** What VLC tells Android of what it plays: 3 plays, 2 is paused. It says its place as it begins or stops: played, the time since is added. */
const vlcPlays = () => {
    const said = new RegExp(`package=${VLC.replaceAll('.', '\\.')}[\\s\\S]*?state=PlaybackState \\{state=(?:\\w+\\()?(\\d+)\\)?, position=(-?\\d+).*?, speed=([\\d.]+), updated=(\\d+)`).exec(adb('shell', 'dumpsys', 'media_session'));
    if (!said) return null;
    const [state, position, speed, since] = said.slice(1).map(Number);
    const now = Number(adb('shell', 'cat', '/proc/uptime').split(' ')[0]) * 1000;
    return { state, at: Math.round(position + (state === 3 ? (now - since) * speed : 0)) / 1000, said: position / 1000 };
};
const drawn = () => adb('shell', 'rm -f /sdcard/vlc.xml; uiautomator dump /sdcard/vlc.xml >/dev/null 2>&1; cat /sdcard/vlc.xml 2>/dev/null; true');
const words = () => [...drawn().matchAll(/ (?:text|content-desc)="([^"]+)"/g)].map(([, one]) => one).slice(0, 25);
/** The middle of a button on the screen, by its Android name. */
const middle = (name) => {
    const box = new RegExp(`<node [^>]*resource-id="${name}"[^>]*bounds="\\[(\\d+),(\\d+)\\]\\[(\\d+),(\\d+)\\]"`).exec(drawn())?.slice(1).map(Number);
    return box && [Math.round((box[0] + box[2]) / 2), Math.round((box[1] + box[3]) / 2)];
};
async function until(read, right, message, seconds = 30) {
    let value;
    for (const end = Date.now() + seconds * 1000; Date.now() < end; await delay(300)) {
        value = await read();
        if (right(value)) return value;
    }
    shot('99 rouge');
    assert.fail(`${message} Last read: ${JSON.stringify(value)}. Front: ${front()}. Screen: ${JSON.stringify(words())}`);
}
const yes = Boolean;

// ---------------------------------------------------------------- the film, its provider
const film = join(folder, 'film.mkv');
execFileSync(createRequire(import.meta.url)('ffmpeg-static'), [
    ...['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=25'],
    ...['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000'],
    ...['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '25', '-c:a', 'aac'],
    ...['-t', String(SECONDS), film],
]);
const asked = [];
/** What an answer waits for: a provider slow to begin. */
let slow = 0;
const server = createServer(async (req, res) => {
    asked.push(`${req.method} ${req.url} ${req.headers.range ?? ''} ${req.headers['user-agent'] ?? ''}`);
    if (slow) await delay(slow);
    if (!/^\/movie\/\d+\.mkv$/.test(req.url)) return res.writeHead(404).end();
    const { size } = statSync(film);
    const from = Number(/^bytes=(\d+)-/.exec(req.headers.range ?? '')?.[1] ?? 0);
    res.writeHead(req.headers.range ? 206 : 200, {
        'Content-Type': 'video/x-matroska',
        'Accept-Ranges': 'bytes',
        'Content-Length': size - from,
        ...(req.headers.range && { 'Content-Range': `bytes ${from}-${size - 1}/${size}` }),
    });
    if (req.method === 'HEAD') return res.end();
    createReadStream(film, { start: from }).on('error', () => res.destroy()).pipe(res);
});
await new Promise((ready) => server.listen(0, '127.0.0.1', ready));
const { port } = server.address();
const address = (id) => `http://127.0.0.1:${port}/movie/${id}.mkv`;

// ---------------------------------------------------------------- the page
let device;
let page;
let made = 0;
const within = (ms, answer) => Promise.race([answer, delay(ms, undefined, { ref: false }).then(() => { throw new Error(`No answer in ${ms} ms.`); })]);
/** Its page, once drawn; `fresh`: another one than before. */
async function reach(fresh, message) {
    let last;
    for (let tries = 0; tries < 30; tries++) {
        await within(5000, device?.close()).catch(() => undefined);
        try {
            device = (await _android.devices({ omitDriverInstall: true })).find((one) => one.serial() === serial);
            page = await within(15000, device.webView({ pkg: 'aurora.app' }, { timeout: 10000 }).then((view) => view.page()));
            const now = await within(5000, page.evaluate(() => performance.timeOrigin));
            if (fresh) assert.notEqual(now, made, 'Still the page before.');
            await page.waitForFunction(() => window.AuroraPhone && !document.getElementById('initial-splash'), null, { timeout: 40000 });
            made = now;
            await page.evaluate(() => {
                if (window.closedThere) return;
                window.closedThere = [];
                window.addEventListener('aurora:app', ({ detail }) => {
                    if (detail.order === 'otherPlayerClosed') window.closedThere.push(detail.args);
                });
            });
            return;
        } catch (error) {
            last = error;
            await delay(1000);
        }
    }
    assert.fail(`${message} ${last?.message}`);
}
const heard = () => page.evaluate(() => window.closedThere);
/** The place as the page keeps it. */
const kept = (id) =>
    page.evaluate(([list, id]) => {
        const all = JSON.parse(localStorage.getItem('xtream-playback-positions') ?? '{}');
        const one = (all[list] ?? []).find((one) => one.contentXtreamId === id);
        return one ? { at: one.positionSeconds, of: one.durationSeconds } : null;
    }, [LIST, id]);
async function handOver(id, startSeconds) {
    await page.evaluate(
        ([url, title, at, film]) => {
            window.closedThere.length = 0;
            window.AuroraPhone.tell('openExternal', url, title, at, film);
        },
        [
            ...[address(id), 'Synthetic film', startSeconds],
            JSON.stringify({ url: address(id), content: { playlistId: LIST, contentXtreamId: id, contentType: 'vod' }, startSeconds, durationSeconds: SECONDS }),
        ]
    );
    await until(vlcIsFront, yes, 'VLC must open.', 40);
    await until(vlcPlays, (one) => one?.state === 3 && one.at > 0, `VLC must play. Asked: ${JSON.stringify(asked.slice(-4))}`, 60);
}
/** Back, until VLC is gone. */
async function leaveVlc() {
    for (let tries = 0; tries < 5 && vlcIsFront(); tries++) {
        press('BACK');
        for (let i = 0; i < 8 && vlcIsFront(); i++) await delay(300);
    }
    await until(vlcIsFront, (on) => !on, 'VLC must close.');
}
/** As he does: the button of the recent apps, twice, or its card. */
async function backToVlc() {
    for (let tries = 0; tries < 4 && !vlcIsFront(); tries++) {
        press('APP_SWITCH');
        await delay(tries < 2 ? 400 : 2000);
        if (tries === 0) shot('30 les apps récentes');
        press('APP_SWITCH');
        for (let i = 0; i < 10 && !vlcIsFront(); i++) await delay(300);
    }
    await until(vlcIsFront, yes, 'VLC must come back from the recent apps.');
}
const icon = () => adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', '-n', MAIN);
/** VLC's very first film: its advice holds it paused until closed, once for all (VideoTipsDelegate.kt). */
async function firstOpening() {
    adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', address(1), '-t', 'video/x-matroska', '-p', VLC);
    await until(vlcIsFront, yes, 'VLC must open a first time.', 60);
    const close = await until(() => middle(`${VLC}:id/close`), yes, 'VLC must show its advice.', 60);
    shot('00 les conseils de VLC');
    adb('shell', 'input', 'tap', ...close.map(String));
    // Its very first film sometimes never starts there (state 0, seen on 36 and 37), Aurora not being in it: `handOver` judges the next ones.
    let plays = null;
    for (const end = Date.now() + 20000; Date.now() < end && plays?.state !== 3; await delay(500)) plays = vlcPlays();
    seen('first film', { plays, advice: Boolean(middle(`${VLC}:id/close`)) });
    await delay(3000);
    adb('shell', 'am', 'force-stop', VLC);
}
const seen = (name, what) => console.log(`SEEN ${name}: ${JSON.stringify(what)}`);
const told = ([, seconds, length, since, at]) => ({ seconds, length, open: Math.round((at - since) / 100) / 10 });

const failed = [];
/** Each on its own: one that falls says nothing of the next. */
async function part(name, body) {
    try {
        await body();
        console.log(`PASS ${name}`);
    } catch (error) {
        failed.push(`${name}: ${error.message}`);
        console.log(`FAIL ${name}: ${error.message}`);
        shot(`98 ${name.replace(/[^a-z]/gi, ' ').slice(0, 40)}`);
        adb('shell', 'am', 'force-stop', VLC);
        adb('shell', 'am', 'force-stop', 'aurora.app');
        icon();
        await reach(true, 'The app must open again.');
    }
}

try {
    const apk = join(folder, 'vlc.apk');
    const bytes = Buffer.from(await (await fetch(APK)).arrayBuffer());
    assert.equal(createHash('sha256').update(bytes).digest('hex'), SUM, 'Not the VLC its makers published.');
    writeFileSync(apk, bytes);
    assert.match(adb('install', '-r', '-g', apk), /Success/);
    adb('shell', 'appops', 'set', VLC, 'MANAGE_EXTERNAL_STORAGE', 'allow');
    adb('reverse', `tcp:${port}`, `tcp:${port}`);
    // Android's own « Viewing full screen » takes Back for itself.
    adb('shell', 'settings', 'put', 'secure', 'immersive_mode_confirmations', 'confirmed');
    seen('phone', [adb('shell', 'getprop', 'ro.build.version.sdk').trim(), adb('shell', 'getprop', 'ro.product.cpu.abi').trim(), /versionName=(\S+)/.exec(adb('shell', 'dumpsys', 'package', VLC))?.[1]]);

    await firstOpening();

    icon();
    await reach(false, 'The app must open.');
    await page.evaluate((id) => window.AuroraPhone.tell('setApp', 'player', id), VLC);
    await delay(500);

    await part('stopped on the way, VLC gives its place back', async () => {
        await handOver(41, 40);
        shot('01 VLC ouvert par Aurora');
        await delay(8000);
        const there = vlcPlays();
        await leaveVlc();
        await until(auroraIsFront, yes, 'Aurora must be there again.');
        shot('02 Aurora, VLC fermé');
        const [one] = await until(heard, (all) => all.length > 0, 'The page must hear it.');
        seen('stopped', { ...told(one), there, kept: await kept(41) });
        const [, seconds, length] = one;
        assert.ok(seconds >= 45 && seconds <= 80 && Math.abs(length - SECONDS) <= 1, 'Not its place, or not its length.');
        await until(() => kept(41), (place) => place?.at === seconds && place.of === length, 'The place must be written.');
    });

    await part('played to its end, it is seen', async () => {
        await handOver(42, 105);
        await until(auroraIsFront, yes, 'VLC must close by itself.', 60);
        const [one] = await until(heard, (all) => all.length > 0, 'The page must hear it.');
        seen('to its end', { ...told(one), kept: await kept(42) });
        await until(() => kept(42), (place) => place?.at === SECONDS, 'It must be seen to its end.');
    });

    await part('its icon touched while VLC plays: VLC stays, and says its place later', async () => {
        await handOver(43, 40);
        await delay(4000);
        icon();
        await until(auroraIsFront, yes, 'Its icon must show Aurora.');
        await delay(3000);
        seen('icon', { heard: (await heard()).map(told), vlc: running(VLC) !== '', task: activities().includes('.ui.OtherPlayerActivity') });
        assert.equal((await heard()).length, 0, 'VLC must not be closed.');
        await backToVlc();
        await until(vlcPlays, (one) => one?.state === 3 && one.at > 0, 'VLC must play again.', 40);
        await delay(4000);
        const there = vlcPlays();
        await leaveVlc();
        await until(auroraIsFront, yes, 'Aurora must be there again.');
        const [one] = await until(heard, (all) => all.length > 0, 'The page must hear it.');
        seen('after its icon', { ...told(one), there, kept: await kept(43) });
        assert.ok(one[1] >= 40 && one[1] <= 90, 'Not its place.');
        await until(() => kept(43), (place) => place?.at === one[1], 'The place must be written.');
    });

    await part('left, then closed as it opens again: nothing false is written', async () => {
        const places = [];
        for (const [id, wait, late] of [[51, 0, 0], [52, 700, 0], [53, 1500, 0], [54, 700, 4000]]) {
            await handOver(id, 40);
            await delay(3000);
            press('HOME');
            await until(vlcIsFront, (on) => !on, 'The home screen must show.');
            await delay(2000);
            slow = late;
            await backToVlc();
            await delay(wait);
            const there = vlcPlays();
            await leaveVlc();
            slow = 0;
            if (!auroraIsFront()) icon();
            await until(auroraIsFront, yes, 'Aurora must be there again.');
            await delay(4000);
            const all = await heard();
            places.push({ wait, late, there, heard: all.map(told), kept: await kept(id) });
        }
        seen('closed as it opens again', places);
        for (const { kept: place } of places) assert.ok(!place || (place.at >= 38 && place.at < 90), `A false place: ${JSON.stringify(place)}`);
    });

    await part('another film handed over while VLC waits behind takes its place', async () => {
        await handOver(61, 40);
        icon();
        await until(auroraIsFront, yes, 'Its icon must show Aurora.');
        await delay(1500);
        await handOver(62, 60);
        await delay(4000);
        await leaveVlc();
        await until(auroraIsFront, yes, 'Aurora must be there again.');
        const all = await until(heard, (some) => some.length > 0, 'The page must hear it.');
        seen('another film', { heard: all.map((one) => [JSON.parse(one[0]).content.contentXtreamId, told(one)]), first: await kept(61), second: await kept(62) });
        assert.equal(JSON.parse(all.at(-1)[0]).content.contentXtreamId, 62);
        await until(() => kept(62), (place) => place?.at >= 60, 'Its place must be written.');
        assert.equal(await kept(61), null, 'The first one said nothing.');
    });

    await part('Aurora closed by Android under VLC, the place is written once it opens again', async () => {
        await handOver(44, 40);
        await delay(4000);
        await until(() => {
            adb('shell', 'am', 'kill', 'aurora.app');
            return running('aurora.app');
        }, (pid) => !pid, 'Android must close the hidden app.');
        await delay(4000);
        const there = vlcPlays();
        await leaveVlc();
        await until(auroraIsFront, yes, 'Aurora must open again.', 40);
        await reach(true, 'Its page must be read again.');
        const place = await until(() => kept(44), yes, 'The place must be written.');
        seen('closed by Android', { there, kept: place });
        assert.ok(place.at >= 44 && place.at <= 90 && Math.abs(place.of - SECONDS) <= 1, 'Not its place.');
    });
    assert.deepEqual(failed, []);
} finally {
    server.close();
    server.closeAllConnections();
    await within(5000, device?.close()).catch(() => undefined);
    adb('shell', 'am', 'force-stop', VLC);
    rmSync(folder, { recursive: true, force: true });
}
