/** Requires a debug APK on a test emulator, and ffmpeg-static.
 * ANDROID_HOME=/path/to/sdk node mobile-shell/tests/android-bridge.mjs emulator-5554. Takes up to 600 s.
 */
import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import {
    createReadStream,
    existsSync,
    mkdtempSync,
    rmSync,
    statSync,
} from 'node:fs';
import { writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { _android } from '@playwright/test';

const serial = process.argv[2];
assert.ok(
    serial?.startsWith('emulator-') && process.env.ANDROID_HOME,
    'Set ANDROID_HOME and pass an emulator serial.'
);
const run = promisify(execFile);
const adbPath = join(process.env.ANDROID_HOME, 'platform-tools/adb');
const adb = (...args) =>
    execFileSync(adbPath, ['-s', serial, ...args], {
        encoding: 'utf8',
        timeout: 20000,
    });
/** The same, while the films below are still sent. */
const meanwhile = async (...args) =>
    (await run(adbPath, ['-s', serial, ...args], { timeout: 20000 })).stdout;

/** Films as a provider has them, its pictures out of order in the file, a place to begin at every two seconds. */
const ffmpeg = createRequire(import.meta.url)('ffmpeg-static');
const folder = mkdtempSync(join(tmpdir(), 'bridge-'));
const SECONDS = 120;
const PLACE = 91;
const makeFilm = (name) =>
    run(ffmpeg, [
        ...['-hide_banner', '-loglevel', 'error', '-y'],
        ...['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=25'],
        ...['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000'],
        ...['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p'],
        ...['-bf', '2', '-g', '50', '-c:a', 'aac', '-ac', '2'],
        ...['-t', String(SECONDS), join(folder, name)],
    ]);
/** The account has one place: whoever has it, Aurora (« ?here ») or the other player, the other one is refused. */
let taken = null;
const asked = [];
const provider = createServer((req, res) => {
    const line = { at: Date.now(), what: `${basename(req.url)} ${req.headers.range ?? ''}`, port: req.socket.remotePort };
    asked.push(line);
    const before = req.socket.bytesWritten;
    for (const end of ['finish', 'close'])
        res.on(end, () => (line[end] = `${Date.now() - line.at} ms, ${res.statusCode}, ${req.socket.bytesWritten - before} octets`));
    const [name, here] = basename(req.url).split('?');
    const file = join(folder, name);
    if (!existsSync(file)) return res.writeHead(404).end();
    if (taken && taken.here !== here) return res.writeHead(403).end();
    taken = { here, res };
    res.on('close', () => {
        if (taken?.res === res) taken = null;
    });
    // Aurora's never comes to its end: it has its place until it lets go of it.
    const size = statSync(file).size + (here ? 1 : 0);
    const from = Number(/^bytes=(\d+)-/.exec(req.headers.range)?.[1] ?? 0);
    res.writeHead(req.headers.range ? 206 : 200, {
        'Content-Length': size - from,
        'Content-Range': `bytes ${from}-${size - 1}/${size}`,
    });
    createReadStream(file, { start: from }).pipe(res, { end: !here });
});
const activities = () =>
    adb('shell', 'dumpsys', 'activity', 'activities').split('\n');
const activity = () =>
    activities().find((line) => line.includes('topResumedActivity')) || '';
/** Android's sheet to share: in the list as soon as it is asked for, long before it is on the screen. */
const sheetAsked = () =>
    activities().some(
        (line) => line.includes(' Hist ') && line.includes('Chooser')
    );
/** The window Android hands its keys to: a screen is in front a moment before it is that one. */
async function keysGoTo(name) {
    let said = '';
    for (let attempt = 0; attempt < 50; attempt++) {
        said = adb('shell', 'dumpsys window | grep mCurrentFocus || true');
        if (said.includes(name)) return;
        await delay(100);
    }
    assert.fail(`The keys must go to ${name}. Last read: ${said.trim()}`);
}
const device = (await _android.devices({ omitDriverInstall: true })).find(
    (value) => value.serial() === serial
);
assert.ok(device, 'Emulator was not found.');
const NOTICES = 'android.permission.POST_NOTIFICATIONS';
let port;
try {
    // Never asked yet (6.2). Android stops an app whose leave it takes back: before it opens.
    adb('shell', 'pm', 'revoke', 'aurora.app', NOTICES);
    adb(
        'shell',
        'pm',
        'clear-permission-flags',
        'aurora.app',
        NOTICES,
        'user-set',
        'user-fixed'
    );
    adb(
        'shell',
        'am',
        'start',
        '-n',
        'aurora.app/fr.aurora.telephone.ui.MainActivity'
    );
    const page = await (await device.webView({ pkg: 'aurora.app' })).page();
    await page.waitForFunction(
        () => window.AuroraPhone && !document.getElementById('initial-splash')
    );
    // 6.2: the leave to show notices, asked by Android's own window, once an opening; a notice shows out of sight alone.
    const wait = async (right, message, attempts = 60) => {
        for (let attempt = 0; attempt < attempts; attempt++) {
            if (await right()) return;
            await delay(250);
        }
        assert.fail(message);
    };
    const tell = (...order) =>
        page.evaluate((said) => window.AuroraPhone.tell(...said), order);
    const NOTICE = ['notice', 'waited', 'Synthetic arrival', 'Synthetic text'];
    /** On the phone now: what left stays in Android's history, not in this list. */
    const shown = () =>
        /\|aurora\.app\|62\|/.test(adb('shell', 'cmd', 'notification', 'list'));
    await tell('askNotices');
    let place;
    await wait(() => {
        const screen = adb(
            'shell',
            'rm -f /sdcard/aurora-ask.xml; uiautomator dump /sdcard/aurora-ask.xml >/dev/null 2>&1; cat /sdcard/aurora-ask.xml 2>/dev/null; true'
        );
        place =
            /permission_deny_button"[^>]*bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(
                screen
            );
        return place;
    }, "Android's window must ask.");
    const [left, top, right, bottom] = place.slice(1).map(Number);
    adb(
        'shell',
        'input',
        'tap',
        String((left + right) >> 1),
        String((top + bottom) >> 1)
    );
    await keysGoTo('.ui.MainActivity');
    await tell('askNotices');
    await delay(1500);
    assert.match(
        activity(),
        /\.ui\.MainActivity/,
        'Refused, the window must not come again at once.'
    );
    adb('shell', 'pm', 'grant', 'aurora.app', NOTICES);
    await tell(...NOTICE);
    await delay(1000);
    assert.equal(
        shown(),
        false,
        'In front of the user, the app says it itself.'
    );
    adb('shell', 'input', 'keyevent', '3');
    await wait(
        () => !activity().includes('aurora.app'),
        'The app must be out of sight.'
    );
    // Told again until the app has left the screen for good.
    await wait(async () => {
        await tell(...NOTICE);
        return shown();
    }, 'Out of sight, Android must show it.');
    assert.notEqual(
        adb(
            'shell',
            'dumpsys notification --noredact | grep -c "Synthetic arrival" || true'
        ).trim(),
        '0',
        'With its own title.'
    );
    adb(
        'shell',
        'am',
        'start',
        '-n',
        'aurora.app/fr.aurora.telephone.ui.MainActivity'
    );
    await wait(() => !shown(), 'Back in the app, it must go.');
    await keysGoTo('.ui.MainActivity');
    console.log(
        'PASS the leave for notices is asked once, and one shows out of sight alone'
    );
    await page.evaluate(() => {
        const opaque = document.createElement('iframe');
        opaque.id = 'synthetic-cross-origin';
        opaque.setAttribute('sandbox', 'allow-scripts');
        opaque.srcdoc = '<p>Synthetic external frame</p>';
        const local = document.createElement('iframe');
        local.id = 'synthetic-same-origin';
        local.srcdoc = '<p>Synthetic local frame</p>';
        document.body.append(opaque, local);
    });
    const crossOrigin = await (
        await page.locator('#synthetic-cross-origin').elementHandle()
    ).contentFrame();
    await crossOrigin.waitForURL('about:srcdoc');
    assert.equal(
        await crossOrigin.evaluate(() => typeof window.TvShell),
        'undefined',
        'Cross-origin frames must not receive the bridge.'
    );
    const sameOrigin = await (
        await page.locator('#synthetic-same-origin').elementHandle()
    ).contentFrame();
    await sameOrigin.waitForURL('about:srcdoc');
    assert.equal(
        await sameOrigin.evaluate(() => window.origin),
        await page.evaluate(() => window.origin)
    );
    await sameOrigin.evaluate(() =>
        window.TvShell.postMessage('["shareReport"]')
    );
    await delay(1000);
    assert.equal(
        sheetAsked(),
        false,
        'Same-origin child messages must be ignored.'
    );
    assert.match(
        activity(),
        /\.ui\.MainActivity/,
        'Same-origin child messages must be ignored.'
    );
    await page.evaluate(() => {
        window.TvShell.postMessage(String.raw`["\uZZZZ"]`);
        window.TvShell.postMessage('["shareReport"]');
    });
    for (
        let attempt = 0;
        attempt < 50 && !activity().includes('Chooser');
        attempt++
    )
        await delay(100);
    assert.match(
        activity(),
        /Chooser/,
        'The trusted main frame must reach the app.'
    );
    // Too early, Back would go to the app under the sheet, and leave it.
    await keysGoTo('Chooser');
    adb('shell', 'input', 'keyevent', '4');
    console.log('PASS bridge is restricted to the trusted main frame');

    // 6.8: held back by the phone, the app says so, and leads to the setting that frees it.
    await keysGoTo('.ui.MainActivity');
    const heldBack = () =>
        page.evaluate(
            () =>
                new Promise((answer) => {
                    const heard = ({ detail }) => {
                        if (detail.order !== 'appState') return;
                        window.removeEventListener('aurora:app', heard);
                        answer(detail.args[0].heldBack);
                    };
                    window.addEventListener('aurora:app', heard);
                    window.TvShell.postMessage('["askApp"]');
                })
        );
    const background = (mode) =>
        adb(
            'shell',
            'cmd',
            'appops',
            'set',
            'aurora.app',
            'RUN_ANY_IN_BACKGROUND',
            mode
        );
    assert.equal(
        await heldBack(),
        false,
        'Nothing holds the app back on a new phone.'
    );
    background('ignore');
    try {
        assert.equal(
            await heldBack(),
            true,
            'Held back by the phone, the app must say it.'
        );
        await page.evaluate(() =>
            window.TvShell.postMessage('["openBattery"]')
        );
        for (
            let attempt = 0;
            attempt < 50 && !activity().includes('com.android.settings');
            attempt++
        )
            await delay(100);
        assert.match(
            activity(),
            /com\.android\.settings/,
            "The line leads to the phone's own settings."
        );
    } finally {
        background('allow');
    }
    await keysGoTo('com.android.settings');
    adb('shell', 'input', 'keyevent', '4');
    console.log(
        'PASS held back by the phone, the app says it and leads to the setting'
    );

    // Another player is handed the place in the words each one reads (ExternalPlayer.java). This one, in the
    // trial app alone (ToldPlayer.java), says them and answers as VLC does. It is none of those known to read them:
    // it is given a film that begins there by itself (ResumedFilm.java), when the provider's can be made so.
    await keysGoTo('.ui.MainActivity');
    await Promise.all([makeFilm('film.mkv'), makeFilm('film.mp4')]);
    await new Promise((ready) => provider.listen(0, '127.0.0.1', ready));
    port = adb('reverse', 'tcp:0', `tcp:${provider.address().port}`).trim();
    await page.evaluate(() => {
        window.syntheticReturns = [];
        window.addEventListener('aurora:app', ({ detail }) => {
            if (detail.order === 'otherPlayerClosed')
                window.syntheticReturns.push(detail.args.slice(0, 3));
            if (detail.order === 'engine')
                window.syntheticReport = detail.args[0];
        });
    });
    await tell('setApp', 'player', 'aurora.app');
    await tell('hearsOtherPlayer');
    // The page reads the film given back, and takes an answer this short for a refusal: it writes nothing.
    const film = (name, startSeconds) =>
        JSON.stringify({
            url: `http://127.0.0.1:${port}/${name}`,
            content: {},
            startSeconds,
            durationSeconds: SECONDS,
        });
    const opens = (name, seconds) =>
        tell(
            'openExternal',
            `http://127.0.0.1:${port}/${name}`,
            'Synthetic film',
            seconds,
            film(name, seconds)
        );
    /** What it says that begins so, and how long it took to open, by the phone's own clock. */
    const handed = async (name, seconds, word, message) => {
        await meanwhile('logcat', '-c');
        const asked = await page.evaluate(() => Date.now());
        await opens(name, seconds);
        let log;
        let said;
        try {
            await wait(
                async () => {
                    log = await meanwhile(
                        ...['logcat', '-d', '-v', 'epoch', '-s'],
                        ...['ToldPlayer', 'TvShell', 'AndroidRuntime:E']
                    );
                    said = new RegExp(`ToldPlayer\\s*: ${word} (.+)`).exec(log);
                    return said;
                },
                message,
                100
            );
        } catch (error) {
            console.log(log);
            throw error;
        }
        await keysGoTo('.ui.MainActivity');
        const opened = /(\d+\.\d+)\s.*ToldPlayer\s*: position/.exec(log)[1];
        return [said[1].trim(), Math.round(opened * 1000 - asked)];
    };
    const took = {};
    /** An order of the page to what plays in Aurora (phone-video.ts), numbered as it does. */
    const ordered = { film: 0, order: 0 };
    const asks = (name, details) =>
        tell('engine', name, {
            ...details,
            ...ordered,
            order: ++ordered.order,
        });
    const playsHere = async (message) => {
        await asks('play');
        await wait(
            async () => {
                const said = await page.evaluate(() => window.syntheticReport);
                return said?.order === ordered.order && said.moving;
            },
            message,
            100
        );
    };
    try {
        let said;
        // Nothing there: it goes by its address, as to the players that read a place.
        [said, took.none] = await handed(
            ...['none.mkv', 1627, 'position', 'The other player must open.']
        );
        assert.equal(
            said,
            '1627000, resume_position 1627000',
            'The film goes on in the other player.'
        );
        [said, took.address] = await handed(
            ...['none.mkv', 0, 'position', 'The other player must open.']
        );
        assert.equal(
            said,
            '-1, resume_position -1',
            'Never begun, the other player starts it as it wants.'
        );
        const notes = [];
        const clock = () => Number(adb('shell', 'date', '+%s%3N').trim());
        const kept = async (title, from, right) => {
            const lines = (
                await meanwhile(...['logcat', '-d', '-v', 'epoch', '-s'], ...['ToldPlayer', 'TvShell', 'System.out', 'AndroidRuntime:E', 'ActivityManager:W', 'FuseAppLoopJni', 'AppFuse'])
            ).split('\n').filter((line) => /^\s*\d/.test(line)).map((line) => {
                const [, at, rest] = /^\s*(\d+\.\d+)\s+\d+\s+\d+\s+(.*)$/.exec(line) ?? [];
                return at ? `${Math.round(at * 1000 - from)} ${rest.replace(/^I /, '').slice(0, 330)}` : line;
            });
            const theirs = asked.map((one) => `  ${one.at - here} ${one.what} port ${one.port} fini ${one.finish ?? '-'} fermé ${one.close ?? '-'}`);
            notes.push({ right, text: `##### ${title} : ${right ? 'JUSTE' : 'KO'}\n${right ? lines.slice(-6).join('\n') : lines.length > 110 ? [...lines.slice(0, 80), '…', ...lines.slice(-30)].join('\n') : lines.join('\n')}${right ? '' : `\nLE FOURNISSEUR (son horloge)\n${theirs.slice(-14).join('\n')}`}` });
            console.log(`SEEN ${title} : ${right ? 'JUSTE' : 'KO'}`);
        };
        let here;
        const begins = async () => {
            await meanwhile('logcat', '-c');
            asked.length = 0;
            here = Date.now();
            return clock();
        };
        adb('logcat', '-G', '4M');
        adb('shell', 'settings', 'put', 'secure', 'immersive_mode_confirmations', 'confirmed');
        const FILMS = ['film.mkv', 'film.mp4'];
        for (const turn of [1, 2, 3])
            for (const name of FILMS) {
                const title = `faux lecteur, ${name}, fois ${turn}`;
                const from = await begins();
                let right = false;
                try {
                    ordered.film++;
                    await asks('open', { url: `http://127.0.0.1:${port}/${name}?here`, ...{ at: 0, speed: 1, volume: 0, language: '' } });
                    await playsHere('here');
                    await opens(name, PLACE);
                    for (let attempt = 0; attempt < 70 && !right; attempt++) {
                        await delay(300);
                        right = /ToldPlayer\s*: played /.test(await meanwhile('logcat', '-d', '-s', 'ToldPlayer'));
                    }
                } catch (error) {
                    console.log(`SEEN ${title} : ${String(error).slice(0, 200)}`);
                }
                await kept(title, from, right);
                if (!right) adb('shell', 'input', 'keyevent', '4');
                await keysGoTo('.ui.MainActivity').catch(() => adb('shell', 'am', 'start', '-n', 'aurora.app/fr.aurora.telephone.ui.MainActivity'));
                await delay(700);
            }
        await tell('engine', 'reset');
        const PHOTOS = 'com.google.android.apps.photos';
        if (adb('shell', `pm path ${PHOTOS} || true`).trim()) {
            for (const right of adb('shell', `dumpsys package ${PHOTOS} | grep -o 'android.permission.[A-Z_]*' | sort -u`).split('\n').filter(Boolean))
                adb('shell', `pm grant ${PHOTOS} ${right.trim()} 2>/dev/null; true`);
            await tell('setApp', 'player', PHOTOS);
            const texts = async () =>
                [
                    ...(
                        await meanwhile('shell', 'rm -f /sdcard/p.xml; uiautomator dump /sdcard/p.xml >/dev/null 2>&1; cat /sdcard/p.xml 2>/dev/null; true')
                    ).matchAll(/ (?:text|content-desc)="([^"]+)"/g),
                ].map(([, one]) => one).join(' ; ');
            for (const turn of [1, 2, 3])
                for (const name of FILMS) {
                    // Le dernier tour part de 20 s et dure : Aurora derrière, servie longtemps.
                    const place = turn === 3 ? 20 : PLACE;
                    const title = `Photos, ${name}, fois ${turn}`;
                    const from = await begins();
                    await opens(name, place);
                    await delay(turn === 3 ? 45000 : 8000);
                    let seen = '';
                    const times = turn === 3 ? /\b(0:5\d|1:[0-4]\d)\b/ : /\b1:[3-5]\d\b/;
                    for (let attempt = 0; attempt < 4 && !times.test(seen); attempt++) {
                        await meanwhile('shell', 'input', 'tap', '540', '1500');
                        await delay(400);
                        seen = await texts();
                    }
                    const right = times.test(seen);
                    console.log(`SEEN ${title} : ${seen.slice(0, 160)}`);
                    const { stdout } = await run(adbPath, ['-s', serial, 'exec-out', 'screencap', '-p'], { encoding: 'buffer', maxBuffer: 64 * 1024 * 1024 });
                    if (!right || turn > 1) writeFileSync(join(process.env.SHOTS ?? folder, `photos ${name} ${turn}.png`), stdout);
                    await kept(title, from, right);
                    await meanwhile('shell', 'am', 'force-stop', PHOTOS);
                    await delay(1500);
                    adb('shell', 'am', 'start', '-n', 'aurora.app/fr.aurora.telephone.ui.MainActivity');
                    await keysGoTo('.ui.MainActivity').catch(() => undefined);
                }
        } else console.log('SEEN Photos is not on this phone');
        // GitHub takes ten notes a step, 4 kB each: what went wrong first.
        const cut = [];
        for (const { text } of [...notes.filter((one) => !one.right), ...notes.filter((one) => one.right)])
            for (let at = 0; at < text.length; at += 3500) {
                const one = text.slice(at, at + 3500);
                if (cut.length && cut.at(-1).length + one.length < 3500) cut[cut.length - 1] += `\n${one}`;
                else cut.push(one);
            }
        cut.slice(0, 9).forEach((text, at) =>
            console.log(`::notice title=Sonde du lecteur ${at + 1}/${cut.length}::${text.replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A')}`)
        );
    } finally {
        await tell('engine', 'reset');
        await tell('setApp', 'player', '');
    }
    console.log(
        'PASS another player goes on from the same place, and says where it stopped'
    );
} finally {
    await device.close();
    if (port) adb('reverse', '--remove', `tcp:${port}`);
    provider.close();
    provider.closeAllConnections();
    rmSync(folder, { recursive: true, force: true });
}
