/** The headset's and the locked screen's buttons, and the small window, on a test emulator with the
 * app installed (MediaButtons.java, SmallWindow.java, PhoneLock.java, SpareMemory.java, phone.js). Requires ffmpeg-static.
 * ANDROID_HOME=/path/to/sdk node mobile-shell/tests/android-media-buttons.mjs emulator-5554
 * SHOTS=/a/folder keeps an image of the card and of the small window. Takes up to 480 s.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { _android } from '@playwright/test';
import sharp from 'sharp';

const serial = process.argv[2];
assert.ok(
    serial?.startsWith('emulator-') && process.env.ANDROID_HOME,
    'Set ANDROID_HOME and pass an emulator serial.'
);
const run = (args, options) =>
    execFileSync(
        join(process.env.ANDROID_HOME, 'platform-tools/adb'),
        ['-s', serial, ...args],
        { timeout: 20000, maxBuffer: 64 * 1024 * 1024, ...options }
    );
const adb = (...args) => run(args, { encoding: 'utf8' });
const key = (code) => adb('shell', 'input', 'keyevent', String(code));
const HOME = 3;
const CALL = 5;
const RECENTS = 187;
const SLEEP = 223;
const WAKE = 224;
const APP = 'aurora.app/fr.aurora.telephone.ui.MainActivity';
/** Its icon touched, or its card. */
const open = (...how) => adb('shell', 'am', 'start', '-W', ...how, '-n', APP);
/** A headset's button: Android hands it to whoever played last. */
const press = (button) =>
    adb('shell', 'cmd', 'media_session', 'dispatch', button);
const shot = (name) => {
    if (process.env.SHOTS)
        writeFileSync(
            join(process.env.SHOTS, `${name}.png`),
            run(['exec-out', 'screencap', '-p'])
        );
};

/** Polls until `right(value)`, and says the last value otherwise. */
async function until(read, right, message, attempts = 40) {
    let value;
    for (let attempt = 0; attempt < attempts; attempt++) {
        value = await read();
        if (right(value)) return value;
        await delay(250);
    }
    assert.fail(`${message} Last read: ${JSON.stringify(value)}`);
}

/** What Android's card says of us, or null: no card. */
function card() {
    const dump = adb('shell', 'dumpsys', 'media_session');
    const ours = dump.split(/^\s*package=/m).slice(1);
    const session = ours.find((block) => block.startsWith('aurora.app'));
    if (!session) return null;
    const state = /state=(?:PlaybackState \{state=)?(?:[A-Z_]+\()?(\d+)/.exec(
        session
    );
    const about = /description=(.*)/.exec(session);
    return {
        plays: state?.[1] === '3',
        about: about?.[1].trim() ?? '',
    };
}
const service = () =>
    adb('shell', 'dumpsys', 'activity', 'services', 'aurora.app').includes(
        'MediaButtonsService'
    );
/** Android has the app in its small window. */
const inSmallWindow = () =>
    adb('shell', 'dumpsys', 'activity', 'activities').includes('mode=pinned');
/** Every word on Android's own screen; none while it moves: Android reads a still one only. */
function written() {
    const file = '/sdcard/aurora-screen.xml';
    const screen = adb(
        'shell',
        `rm -f ${file}; uiautomator dump ${file} >/dev/null 2>&1; cat ${file} 2>/dev/null || true`
    );
    return [...screen.matchAll(/ text="([^"]+)"/g)].map(([, word]) => word);
}

/** A film in colours, from one side to the other: of a plain one, an empty window would look the same. */
function colouredClip() {
    const folder = mkdtempSync(join(tmpdir(), 'buttons-'));
    try {
        const file = join(folder, 'clip.webm');
        execFileSync(createRequire(import.meta.url)('ffmpeg-static'), [
            ...['-hide_banner', '-loglevel', 'error'],
            ...['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=25'],
            ...['-c:v', 'libvpx', '-deadline', 'realtime', '-b:v', '1M'],
            ...['-t', '5', file],
        ]);
        return readFileSync(file).toString('base64');
    } finally {
        rmSync(folder, { recursive: true, force: true });
    }
}
/** How many kinds of colours Android's small window has: the film has many, an empty window one or two. */
async function coloursInSmallWindow() {
    const said = adb('shell', 'dumpsys', 'activity', 'activities');
    const place =
        /mode=pinned[\s\S]*?[bB]ounds=(?:Rect\()?\[?(\d+), ?(\d+)(?: - |\]\[)(\d+), ?(\d+)/.exec(
            said
        );
    assert.ok(place, 'Android does not say where its small window is.');
    const [left, top, right, bottom] = place.slice(1).map(Number);
    // Its edges are round, and Android's shadow is around it.
    const edge = 20;
    const dots = await sharp(run(['exec-out', 'screencap', '-p']))
        .extract({
            left: left + edge,
            top: top + edge,
            width: right - left - 2 * edge,
            height: bottom - top - 2 * edge,
        })
        .resize(32, 18, { fit: 'fill' })
        .removeAlpha()
        .raw()
        .toBuffer();
    const kinds = new Set();
    for (let at = 0; at < dots.length; at += 3)
        kinds.add([...dots.subarray(at, at + 3)].map((one) => one >> 6).join());
    return kinds.size;
}

/** The phone's own clock, as it writes it in front of its lines. */
const began = adb('shell', 'date', "'+%m-%d %H:%M:%S'").trim();
let device;
let late = false;
try {
    // Once per phone, Android explains the full screen in a window of its own, which takes the keys of a locked
    // player: said to be read already.
    adb(
        ...['shell', 'settings', 'put', 'secure'],
        ...['immersive_mode_confirmations', 'confirmed']
    );
    open();
    device = (await _android.devices({ omitDriverInstall: true })).find(
        (value) => value.serial() === serial
    );
    assert.ok(device, 'Emulator was not found.');
    const page = await (await device.webView({ pkg: 'aurora.app' })).page();
    await page.waitForFunction(
        () => window.AuroraPhone && !document.getElementById('initial-splash'),
        null,
        { timeout: 60000 }
    );

    // A player as ours is to the page: a video, and the media session's buttons
    // (controls-media-keys.ts). With a sound, silent: Android gives the sound to one app at a time.
    const clip = colouredClip();
    await page.evaluate(async (base64) => {
        const bytes = Uint8Array.from(atob(base64), (letter) =>
            letter.charCodeAt(0)
        );
        const video = document.createElement('video');
        video.id = 'synthetic-video';
        video.muted = true;
        video.loop = true;
        video.style.cssText =
            'position:fixed;top:120px;left:0;width:100%;height:220px;z-index:2147483647;background:#000';
        video.src = URL.createObjectURL(
            new Blob([bytes], { type: 'video/webm' })
        );
        const pcm = new DataView(new ArrayBuffer(44 + 160000));
        const text = (offset, value) =>
            [...value].forEach((letter, at) =>
                pcm.setUint8(offset + at, letter.charCodeAt(0))
            );
        text(0, 'RIFF');
        pcm.setUint32(4, pcm.byteLength - 8, true);
        text(8, 'WAVE');
        text(12, 'fmt ');
        pcm.setUint32(16, 16, true);
        pcm.setUint16(20, 1, true);
        pcm.setUint16(22, 1, true);
        pcm.setUint32(24, 8000, true);
        pcm.setUint32(28, 16000, true);
        pcm.setUint16(32, 2, true);
        pcm.setUint16(34, 16, true);
        text(36, 'data');
        pcm.setUint32(40, 160000, true);
        const sound = document.createElement('audio');
        sound.id = 'synthetic-sound';
        sound.loop = true;
        sound.src = URL.createObjectURL(new Blob([pcm], { type: 'audio/wav' }));
        document.body.append(sound, video);

        window.syntheticCuts = 0;
        for (const media of [sound, video])
            media.addEventListener('pause', () => window.syntheticCuts++);
        window.syntheticPressed = [];
        window.addEventListener('aurora:leave', ({ detail }) => {
            window.syntheticPlayed = detail.playing.length;
        });
        window.syntheticLeft = false;
        window.addEventListener('aurora:app', ({ detail: { order } }) => {
            if (order === 'leave' || order === 'back')
                window.syntheticLeft = order === 'leave';
        });
        const { mediaSession } = navigator;
        const both = (what) => () => {
            sound[what]();
            video[what]();
        };
        mediaSession.setActionHandler('play', both('play'));
        mediaSession.setActionHandler('pause', both('pause'));
        for (const action of ['nexttrack', 'previoustrack', 'seekto'])
            mediaSession.setActionHandler(action, () =>
                window.syntheticPressed.push(action)
            );
        mediaSession.metadata = new MediaMetadata({
            title: 'Synthetic film',
            artist: 'Synthetic line',
        });
        mediaSession.setPositionState({ position: 60, duration: 3000 });
        await sound.play();
        await video.play();
    }, clip);
    const read = () =>
        page.evaluate(() => {
            const video = document.getElementById('synthetic-video');
            return {
                plays:
                    !video.paused &&
                    !document.getElementById('synthetic-sound').paused,
                at: video.currentTime,
                over: video.ended,
                cuts: window.syntheticCuts,
                pressed: window.syntheticPressed,
                played: window.syntheticPlayed,
                alone: video.matches(':popover-open'),
                width: innerWidth,
            };
        });
    const plays = (value) => value?.plays === true;
    const stopped = (value) => value?.plays === false;
    /** Its picture moves on: a window that opens frozen would say « playing » too. */
    const moves = async (message) => {
        const { at } = await read();
        await until(read, (value) => value.at !== at, message);
    };
    /**
     * Left, the page cuts whatever starts, until Android has told it « back » (phone.js). Its `document.hidden`
     * says nothing here: Playwright has the engine hold the page as seen.
     */
    const isLeft = () => page.evaluate(() => window.syntheticLeft);
    const reopen = async () => {
        if (late) adb('shell', `(sleep 1; am start -n ${APP}) >/dev/null 2>&1 &`);
        else open();
        await until(
            isLeft,
            (is) => !is,
            'Back in the app, the page must know it.'
        );
    };
    const session = await page.context().newCDPSession(page);
    /** Megabytes held by the page's code; what it no longer uses counts, until it is given back. */
    const held = async () =>
        (await session.send('Runtime.getHeapUsage')).usedSize / 1024 / 1024;
    /** Used once, and no more. Says what the page held before. */
    const litter = async () => {
        const before = await held();
        await page.evaluate(() => {
            window.syntheticLitter = Array.from(
                { length: 1500000 },
                (_, at) => ({
                    at,
                    word: `${at} synthetic`,
                })
            );
        });
        await page.evaluate(() => {
            delete window.syntheticLitter;
        });
        const after = await held();
        assert.ok(after > before + 40, `Nothing to give back: ${after} MB.`);
        return before;
    };

    for (let turn = 1; turn <= 1; turn++) {
    const slow = true;
    late = slow;
    await until(service, Boolean, 'The card must be there.');
    await until(read, plays, 'The film must play, at first.');
    await delay(1500);
    // ----------------------------------------------------- left without a window
    const hidden = async (message) => {
        await until(read, stopped, message);
        await until(isLeft, Boolean, 'The page must know it is left.');
        assert.equal((await read()).alone, false, 'No small window here.');
        const said = await until(
            card,
            ({ about }) => !about.includes('Synthetic line'),
            'The card must say to touch it.'
        );
        assert.ok(!said.plays && said.about.includes('Synthetic film'));
    };
    const loops = (on) =>
        page.evaluate((loop) => {
            for (const id of ['synthetic-video', 'synthetic-sound']) {
                const media = document.getElementById(id);
                media.loop = loop;
                if (!loop) media.currentTime = media.duration - 0.3;
            }
        }, on);
    await loops(false);
    await until(read, ({ over }) => over, 'The film must come to its end.');
    // Android opens it on the last it was told: left at that very moment, the film would still play for it.
    await until(card, stopped, 'The card must show it paused.');
    await delay(1000);
    key(HOME);
    await hidden('Over, the film opens no small window.');
    await reopen();
    await loops(true);
    press('play');
    await until(read, plays, 'The headset must play the film.');
    console.log('PASS the film over, no small window opens by itself');
    await delay(1500);
    // ------------------------------------------------- left as the player closes
    // The page is busy closing it: Android, not told yet, opens the small window all the same.
    await page.evaluate(() => {
        window.syntheticFilm = document.getElementById('synthetic-video');
        setTimeout(() => {
            window.syntheticFilm.remove();
            const busy = performance.now() + 4000;
            while (performance.now() < busy);
        });
    });
    key(HOME);
    await until(inSmallWindow, Boolean, 'Not told yet, Android must open it.');
    await until(
        inSmallWindow,
        (on) => !on,
        'Empty, the small window must close.'
    );
    await until(service, (runs) => !runs, 'Its card must go with it.');
    await until(isLeft, Boolean, 'The page must know it is left.');
    adb('shell', `(sleep 1; am start -n ${APP}) >/dev/null 2>&1 &`);
    await page.evaluate(async () => {
        document.body.append(window.syntheticFilm);
        await document.getElementById('synthetic-sound').play();
        await window.syntheticFilm.play();
    });
    await until(read, plays, 'Back in the app, another film plays.');
    console.log(
        'PASS the player closed as the app is left, no empty small window stays'
    );

    console.log(`TURN ${turn}${slow ? ', a slow phone' : ''}`);
    }
    // ------------------------------------------------------------- it goes away
    await until(service, Boolean, 'The card must be there.');
    await page.evaluate(() => {
        for (const id of ['synthetic-video', 'synthetic-sound'])
            document.getElementById(id).remove();
        for (const action of [
            'play',
            'pause',
            'nexttrack',
            'previoustrack',
            'seekto',
        ])
            navigator.mediaSession.setActionHandler(action, null);
    });
    await until(service, (runs) => !runs, 'The player closed, all of it goes.');
    assert.equal(card(), null, 'No card without a player.');
    console.log('PASS the player closed, the card and its service go');
    // Android 17 silences an app out of sight without a word to it, and writes it down. The lines from before
    // are other tests': killing an app while it plays writes some too, « full » among them.
    const silenced = [adb('shell', 'dumpsys', 'audio'), adb('logcat', '-d')]
        .flatMap((said) => said.split('\n'))
        .map((line) => line.trim())
        .filter((line) => /AudioHardening.*aurora\.app/.test(line))
        .filter((line) => line.slice(0, began.length) > began);
    assert.deepEqual(silenced, [], 'Android must never have silenced it.');
} catch (error) {
    try {
        console.log(JSON.stringify({ card: card(), service: service() }));
        // Posted or refused: Android keeps both, by the name of the app.
        console.log(
            adb('shell', 'dumpsys', 'notification', '--noredact')
                .split('\n')
                .filter((line) => /aurora\.app/.test(line))
                .slice(0, 12)
                .map((line) => line.trim().slice(0, 220))
                .join('\n')
        );
        console.log(
            adb('logcat', '-d', '-t', '4000')
                .split('\n')
                .filter((line) =>
                    /TvShell|MediaSession|PictureInP|Telecom|Background activity/.test(
                        line
                    )
                )
                .slice(-25)
                .join('\n')
        );
    } catch (unread) {
        console.log(`Android says nothing: ${unread.message}`);
    }
    throw error;
} finally {
    key(WAKE);
    await device?.close();
}
