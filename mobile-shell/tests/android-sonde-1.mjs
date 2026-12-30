/** A probe, never for master: what keeps the app once its film is gone, and whom Android gives the buttons to after a
 * long pause. The app under test ends its buttons after 15 s of pause, not ten minutes (photo.cjs). It judges nothing:
 * each turn says what it saw. Takes up to 600 s.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { _android } from '@playwright/test';

const serial = process.argv[2];
const adb = (...args) =>
    execFileSync(join(process.env.ANDROID_HOME, 'platform-tools/adb'), ['-s', serial, ...args], {
        encoding: 'utf8',
        timeout: 60000,
        maxBuffer: 64 * 1024 * 1024,
    });
const key = (code) => adb('shell', 'input', 'keyevent', String(code));
const HOME = 3;
const SLEEP = 223;
const WAKE = 224;
const press = (button) => adb('shell', 'cmd', 'media_session', 'dispatch', button);
const localNetwork = (verb) =>
    Number(adb('shell', 'getprop', 'ro.build.version.sdk')) >= 37 &&
    adb('shell', 'pm', verb, 'aurora.app', 'android.permission.ACCESS_LOCAL_NETWORK');

/** The time it took, or null: nothing is thrown. */
async function wait(read, seconds) {
    const start = Date.now();
    while (Date.now() - start < seconds * 1000) {
        if (await read()) return Date.now() - start;
        await delay(200);
    }
    return null;
}
const service = () => adb('shell', 'dumpsys', 'activity', 'services', 'aurora.app').includes('MediaButtonsService');
const session = () => adb('shell', 'dumpsys', 'media_session');
const buttonsGoTo = () => /Media button session is (.*)/.exec(session())?.[1].trim() ?? 'not said';
const pid = () => adb('shell', 'pidof aurora.app || true').trim();
const nights = () => adb('logcat', '-d', '-s', 'TvShell:I').match(/night update: .+/g) ?? [];

/** The film's sound: Android hands the buttons to whoever was heard last. */
function silence() {
    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + 16000, 4);
    header.write('WAVEfmt ', 8);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(8000, 24);
    header.writeUInt32LE(16000, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36);
    header.writeUInt32LE(16000, 40);
    return Buffer.concat([header, Buffer.alloc(16000)]).toString('base64');
}

let device;
async function openPage() {
    adb('shell', 'am', 'start', '-W', '-n', 'aurora.app/fr.aurora.telephone.ui.MainActivity');
    device = (await _android.devices({ omitDriverInstall: true })).find((value) => value.serial() === serial);
    assert.ok(device, 'Emulator was not found.');
    const page = await (await device.webView({ pkg: 'aurora.app' })).page();
    await page.waitForFunction(() => window.AuroraPhone && !document.getElementById('initial-splash'), null, {
        timeout: 60000,
    });
    return page;
}
const paused = (page) => page.evaluate(() => document.getElementById('synthetic-video').paused);

/** Why Android keeps the app: its rank, and who holds it there. */
function kept() {
    const ranks = adb('shell', 'dumpsys', 'activity', 'oom').split(/^(?=\s*(?:Proc|PERS|Pers) ?#)/m);
    const ours = ranks.filter((one) => /:aurora\.app\//.test(one.split('\n')[0]));
    const activities = adb('shell', 'dumpsys', 'activity', 'activities')
        .split('\n')
        .filter((line) => /aurora\.app/.test(line) && /pinned|mResumed|topResumed|state=|Task\{/i.test(line));
    const services = adb('shell', 'dumpsys', 'activity', 'services', 'aurora.app')
        .split('\n')
        .filter((line) => /ServiceRecord\{|isForeground|ConnectionRecord\{|startRequested/.test(line));
    return [
        ...ours.flatMap((one) => one.split('\n').slice(0, 5)),
        ...activities.slice(0, 5),
        ...services.slice(0, 6),
    ]
        .map((line) => `SEEN   ${line.trim().slice(0, 190)}`)
        .join('\n');
}
/** Whom Android heard last, and the sessions it knows. */
function buttonsLost() {
    const lines = session().split('\n');
    const heard = lines.findIndex((line) => /Audio playback/i.test(line));
    return [
        ...lines.slice(heard, heard + 5),
        ...lines.filter((line) => /aurora\.app|Media button session|active=|state=PlaybackState/.test(line)).slice(0, 9),
    ]
        .map((line) => `SEEN   ${line.trim().slice(0, 190)}`)
        .join('\n');
}

const site = createServer((req, res) => res.end());
site.listen(0, '127.0.0.1');
await once(site, 'listening');

async function turn(number) {
    const night = number > 1;
    key(WAKE);
    adb('shell', 'wm', 'dismiss-keyguard');
    adb('shell', 'am', 'force-stop', 'aurora.app');
    localNetwork('grant');
    const page = await openPage();
    await page.evaluate(
        async ({ clip, heard }) => {
            const file = (base64, type) =>
                URL.createObjectURL(new Blob([Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0))], { type }));
            const sound = new Audio(file(heard, 'audio/wav'));
            const over = new Promise((done) => (sound.onended = done));
            await sound.play();
            await over;
            sound.removeAttribute('src');
            sound.load();
            const video = document.createElement('video');
            video.id = 'synthetic-video';
            video.muted = true;
            video.loop = true;
            video.style.cssText =
                'position:fixed;top:120px;left:0;width:100%;height:220px;z-index:2147483647;background:#000';
            video.src = file(clip, 'video/webm');
            document.body.append(video);
            navigator.mediaSession.setActionHandler('play', () => video.play());
            navigator.mediaSession.setActionHandler('pause', () => video.pause());
            navigator.mediaSession.metadata = new MediaMetadata({ title: 'Synthetic film' });
            await video.play();
        },
        {
            clip: readFileSync(new URL('../devserver/clip.webm', import.meta.url)).toString('base64'),
            heard: silence(),
        }
    );
    await wait(service, 10);
    press('pause');
    const stopped = await wait(() => paused(page), 10);
    key(HOME);
    const small = await wait(
        () => page.evaluate(() => document.getElementById('synthetic-video').matches(':popover-open')),
        10
    );
    await device.close();
    device = undefined;
    key(SLEEP);
    const gone = await wait(() => !service(), 90);
    await delay(5000);
    let slept = 'no night';
    if (night) {
        const before = nights().length;
        adb('shell', 'cmd', 'jobscheduler', 'run', '-f', 'aurora.app', '64');
        const ended = await wait(() => nights().length > before, 60);
        slept = `night ${ended === null ? 'NOT ENDED in 60 s' : `ended in ${ended} ms`}`;
        await delay(3000);
    }

    key(WAKE);
    adb('shell', 'wm', 'dismiss-keyguard');
    const back = await wait(service, 10);
    const given = await wait(() => buttonsGoTo().startsWith('aurora.app'), 15);
    const lost = given === null ? buttonsLost() : '';

    const again = await openPage();
    await again.evaluate(() => document.getElementById('synthetic-video').play());
    await delay(2000);
    await again.evaluate(() => document.getElementById('synthetic-video').remove());
    await device.close();
    device = undefined;
    key(HOME);
    const closed = await wait(() => {
        adb('shell', 'am', 'kill', 'aurora.app');
        return !pid();
    }, 40);
    const why = closed === null ? kept() : '';
    console.log(
        `SEEN turn ${number}: paused ${stopped}, small ${small}, buttons gone ${gone}, ${slept}, ` +
            `service back ${back}, buttons ${given === null ? 'NEVER' : given}, app closed ${closed === null ? 'NEVER' : closed}`
    );
    if (lost) console.log(`SEEN  the buttons:\n${lost}`);
    if (why) console.log(`SEEN  the app:\n${why}`);
}

try {
    for (let number = 1; number <= 3; number++) {
        try {
            await turn(number);
        } catch (error) {
            console.log(`SEEN turn ${number} cut: ${String(error.message).split('\n')[0].slice(0, 200)}`);
            await device?.close();
            device = undefined;
        }
    }
} finally {
    site.close();
    key(WAKE);
    localNetwork('revoke');
}
