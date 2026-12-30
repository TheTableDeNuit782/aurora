/** A probe, never for master: whom Android gives the buttons to after a long pause, and what keeps the app once its film is
 * gone. It judges nothing: each turn says what it saw, and what Android wrote down when a turn goes wrong.
 * The app under test ends its buttons after 15 s (photo.cjs), then sleeps long enough for Android to call it idle: seen
 * again, may it start its service at once? Asleep, the phone is asked nothing.
 * Takes up to 990 s.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { _android } from '@playwright/test';

const REAL = false;
const serial = process.argv[2];
const adb = (...args) =>
    execFileSync(join(process.env.ANDROID_HOME, 'platform-tools/adb'), ['-s', serial, ...args], {
        encoding: 'utf8',
        timeout: 60000,
        maxBuffer: 64 * 1024 * 1024,
    });
const tried = (...args) => {
    try {
        return adb(...args);
    } catch (error) {
        return `not read: ${String(error.message).split('\n')[0]}`;
    }
};
const key = (code) => adb('shell', 'input', 'keyevent', String(code));
const HOME = 3;
const SLEEP = 223;
const WAKE = 224;
const press = (button) => adb('shell', 'cmd', 'media_session', 'dispatch', button);
const localNetwork = (verb) =>
    Number(adb('shell', 'getprop', 'ro.build.version.sdk')) >= 37 &&
    adb('shell', 'pm', verb, 'aurora.app', 'android.permission.ACCESS_LOCAL_NETWORK');
const TIMER = 'media_session_temp_user_engaged_duration_ms';
const uid = /uid:(\d+)/.exec(adb('shell', 'pm', 'list', 'packages', '-U', 'aurora.app'))?.[1];
assert.ok(uid, 'The app is not installed.');
const IDLE = new RegExp(`am_uid_\\w+.*\\b${uid}\\b`);
const REFUSED = /media buttons not started/;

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
const clock = () => adb('shell', "date '+%m-%d %H:%M:%S.000'").trim();

const seen = (title, lines, most) => {
    console.log(`SEEN  ${title}${lines.length > most ? ` (${most} of ${lines.length})` : ''}`);
    for (const line of lines.slice(-most)) console.log(`SEEN    ${line.trim().slice(0, 230)}`);
};
/** What Android wrote down since then: its buttons, its services, and whether it froze the app. */
const written = (since) =>
    tried('logcat', '-b', 'main,system,events', '-d', '-v', 'time', '-T', since)
        .split('\n')
        .filter(
            (line) =>
                /MediaSession(Service|Stack|Record)|AudioPlayerStateMonitor|MediaButton|TvShell/.test(line) ||
                IDLE.test(line) ||
                (/aurora\.app/.test(line) && /\/(am_|wm_|ActivityManager|ActivityTaskManager|NotificationService)|freez/i.test(line))
        );
const SHORT = /MediaSessionStack|setFgs(In)?[aA]ctiveLocked|am_(un)?freeze|am_(create|destroy|stop)_service|am_foreground_service|am_uid_|am_stop_idle_service|not started|Background start not allowed/;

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

const site = createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'image/gif', Connection: 'close' });
    res.end(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'));
});
site.listen(0, '127.0.0.1');
await once(site, 'listening');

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
const paused = (page) => page.evaluate(() => document.getElementById('synthetic-video')?.paused);

/** Why Android keeps the app: its rank, what it shows, and who holds it there. */
function kept() {
    const ranks = tried('shell', 'dumpsys', 'activity', 'oom').split(/^(?=\s*(?:Proc|PERS|Pers) ?#)/m);
    const ours = ranks.filter((one) => /:aurora\.app\//.test(one.split('\n')[0]));
    seen('its rank:', ours.flatMap((one) => one.split('\n').slice(0, 5)), 10);
    const process = tried('shell', 'dumpsys', 'activity', 'processes', 'aurora.app').split('\n');
    seen(
        'its process:',
        process.filter((line) => /adj=|ProcState|[fF]rozen|[fF]oregroundServices|hasShownUi|mHasTopUi|connections|bound/i.test(line)),
        18
    );
    const activities = tried('shell', 'dumpsys', 'activity', 'activities').split('\n');
    seen('its screen:', activities.filter((line) => /aurora\.app/.test(line) && /pinned|esumed|state=|Task\{/i.test(line)), 6);
    seen('its services:', tried('shell', 'dumpsys', 'activity', 'services', 'aurora.app').split('\n').filter(Boolean), 30);
}
/** Whom Android heard last, the sessions it knows, and the service behind ours. */
function buttonsLost(since) {
    const lines = session().split('\n').filter((line) => line.trim());
    const heard = lines.findIndex((line) => /Audio playback/i.test(line));
    seen('heard last:', lines.slice(heard, heard + 6), 6);
    seen('the sessions:', lines.filter((line) => /Media button session|aurora\.app|active=|package=|ownerPid|state=PlaybackState/.test(line)), 20);
    seen('its services:', tried('shell', 'dumpsys', 'activity', 'services', 'aurora.app').split('\n').filter(Boolean), 24);
    seen('written since it slept:', written(since), 60);
}

/** Every turn in one line, told again at the very end: the public page cuts the middle. */
const told = [];
async function turn(number, android) {
    const night = true;
    key(WAKE);
    adb('shell', 'wm', 'dismiss-keyguard');
    adb('shell', 'am', 'force-stop', 'aurora.app');
    localNetwork('grant');
    if (android) adb('shell', 'device_config', 'put', 'media', TIMER, String(android));
    const timer = adb('shell', 'device_config', 'get', 'media', TIMER).trim();
    const page = await openPage();
    await page.evaluate(
        async ({ clip, heard, port }) => {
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
            window.syntheticTimer = setInterval(() => {
                new Image().src = `http://10.0.2.2:${port}/turn-${Math.random()}.gif`;
            }, 1000);
        },
        {
            clip: readFileSync(new URL('../devserver/clip.webm', import.meta.url)).toString('base64'),
            heard: silence(),
            port: site.address().port,
        }
    );
    await wait(service, 10);
    const since = clock();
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
    // Asked nothing meanwhile: a question may wake what Android froze.
    await delay(110_000);
    const gone = !service();
    let slept = 'no night';
    if (night) {
        const before = nights().length;
        adb('shell', 'cmd', 'jobscheduler', 'run', '-f', 'aurora.app', '64');
        const ended = await wait(() => nights().length > before, 60);
        slept = `night ${ended === null ? 'NOT ENDED in 60 s' : `ended in ${ended} ms`}`;
        await delay(REAL ? 15_000 : 3000);
    }

    key(WAKE);
    adb('shell', 'wm', 'dismiss-keyguard');
    const back = await wait(service, 10);
    const given = await wait(() => buttonsGoTo().startsWith('aurora.app'), 15);
    const refused = written(since).filter((line) => REFUSED.test(line)).length;
    if (given === null) buttonsLost(since);
    else if (refused) seen(`turn ${number}, refused and back, in Android's words:`, written(since).filter((line) => SHORT.test(line)), 14);

    if (given !== null) press('play');
    const again = await openPage();
    const plays = given === null ? null : await wait(async () => !(await paused(again)), 5);
    await again.evaluate(() => document.getElementById('synthetic-video')?.play());
    await delay(1500);
    if (given === null) seen('the film played from the page, the buttons go to:', [buttonsGoTo()], 1);
    const left = clock();
    await again.evaluate(() => {
        clearInterval(window.syntheticTimer);
        document.getElementById('synthetic-video')?.remove();
    });
    await device.close();
    device = undefined;
    key(HOME);
    const kill = () => {
        adb('shell', 'am', 'kill', 'aurora.app');
        return !pid();
    };
    const closed = await wait(kill, 45);
    if (closed === null) {
        kept();
        seen('written since the film went:', written(left), 40);
        const later = await wait(kill, 60);
        seen('tried for a minute more:', [later === null ? 'never closed' : `closed ${later} ms later`], 1);
    }
    told.push(
        `SEEN turn ${number}${REAL ? ', ten real minutes' : ''} (Android's timer ${timer}): paused ${stopped}, small ${small}, ` +
            `buttons ${gone ? 'gone' : 'STILL THERE'}, ${slept}, service back ${back}, refused ${refused} times, buttons ${given === null ? 'NEVER' : given}, ` +
            `plays ${plays}, app closed ${closed === null ? 'NEVER' : closed}`
    );
}

try {
    adb('logcat', '-G', '8M');
    adb('shell', 'dumpsys', 'battery', 'unplug');
    adb('shell', 'dumpsys', 'batterystats', '--reset');
    const turns = [0, 0, 0, 0, 0];
    for (const [index, android] of turns.entries()) {
        try {
            await turn(index + 1, android);
        } catch (error) {
            told.push(`SEEN turn ${index + 1} cut: ${String(error.message).split('\n')[0].slice(0, 200)}`);
            await device?.close();
            device = undefined;
        }
    }
} finally {
    site.close();
    key(WAKE);
    if (!REAL) tried('shell', 'device_config', 'delete', 'media', TIMER);
    adb('shell', 'dumpsys', 'battery', 'reset');
    localNetwork('revoke');
    console.log(told.join('\n'));
}
