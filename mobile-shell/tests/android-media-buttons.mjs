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
try {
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

    // ---------------------------------------------------------------- LA SONDE DU CADENAS
    const RECENTS = 187;
    // first try, then each, how many, one loop kept through Android's steps, AppTask.moveToFront()
    const WAYS = {
        A: [550, 300, 10, false, false],
        B: [550, 1500, 4, true, false],
        C: [550, 1500, 4, true, true],
        D: [250, 1500, 4, true, false],
    };
    const topScreen = () =>
        /topResumedActivity=ActivityRecord\{(.+)\}/.exec(
            adb('shell', 'dumpsys', 'activity', 'activities')
        )?.[1] ?? 'none';
    const full = (await read()).width;
    const whole = ({ alone, width }) => !alone && width === full;
    const short = (name) =>
        /aurora\.app/.test(name)
            ? 'A'
            : /launcher/i.test(name)
              ? 'L'
              : /recents_animation/.test(name)
                ? 'R'
                : name.split('/').pop().slice(0, 24);
    /** One line of Android's logs, in a word or two; none: not of use here. */
    const word = (tag, text) => {
        let found;
        if (tag === 'TvShell') return /^sonde (.*)/.exec(text)?.[1] ?? null;
        if (tag === 'input_focus') {
            found = /Focus (entering|leaving) (?:\S+ )?(\S+?)[,\]]/.exec(text);
            return found && `F${found[1] === 'entering' ? '>' : '<'}${short(found[2])}`;
        }
        if (/Background activity launch blocked/.test(text))
            return `BAL(sw${/appSwitchState: (\d)/.exec(text)?.[1]},vis:${/callingUidHasVisibleActivity: (\w)/.exec(text)?.[1]},np:${/VisibleNotPinnedActivity: (\w)/.exec(text)?.[1] ?? '?'})`;
        found = /^START u0 .*?aurora.*?(?:\((BAL_\w+)\))?.*?result code=(-?\d+)/.exec(text);
        if (found) return `ST(${found[1] ?? ''}:${found[2]})`;
        found = /^Sent Transition \(#(\d+)\).*?type = (\w+), triggerTask = (.*)/.exec(text);
        if (found) return `T${found[1]}:${found[2]}${/^null/.test(found[3]) ? '' : /aurora/.test(found[3]) ? '/A' : /launcher/i.test(found[3]) ? '/L' : '/?'}`;
        found = /^Finish Transition \(#(\d+)\)/.exec(text);
        if (found) return `t${found[1]}`;
        if (/onActivityRestartAttempt/.test(text)) return 'restart';
        if (/^wm_(set_resumed_activity|pause_activity|stop_activity|task_to_front|task_moved|new_intent|finish_activity|enter_pip|destroy_activity)$/.test(tag))
            return `${tag.slice(3, 12)}${/aurora/.test(text) ? '/A' : /launcher/i.test(text) ? '/L' : ''}${tag === 'wm_set_resumed_activity' || /pause|stop/.test(tag) ? `(${text.split(',').pop().replace(/[\]\s]/g, '').slice(0, 28)})` : ''}`;
        return null;
    };
    const told = [];
    const summary = [];
    let shots = 0;
    await page.evaluate(() =>
        window.AuroraPhone.tell('smallWindowAuto', false)
    );
    for (const [way, how] of Object.entries(WAYS))
        for (const [name, code] of [
            ['H', HOME],
            ['R', RECENTS],
        ]) {
            let right = 0;
            const times = [];
            for (let turn = 1; turn <= 3; turn++) {
                const label = `${way}${name}${turn}`;
                try {
                    await page.evaluate((args) => {
                        window.AuroraPhone.tell('lock', false);
                        window.AuroraPhone.tell('lock', true, ...args);
                    }, how);
                    await delay(1500);
                    adb(...['logcat', '-b', 'main', '-b', 'system'], ...['-b', 'events', '-c']);
                    adb('shell', `log -t TvShell 'sonde touche'; input keyevent ${code}`);
                    await delay(6000);
                    const top = topScreen();
                    const lines = adb(
                        ...['logcat', '-d', '-b', 'main', '-b', 'system'],
                        ...['-b', 'events', '-v', 'epoch']
                    )
                        .split('\n')
                        .map((line) =>
                            /^\s*(\d+\.\d+)\s+\d+\s+\d+\s+\w\s+(\S+?)\s*:\s?(.*)$/.exec(line)
                        )
                        .filter(Boolean)
                        .map(([, at, tag, text]) => [Number(at) * 1000, word(tag, text)])
                        .filter(([, one]) => one)
                        .sort(([one], [other]) => one - other);
                    const from = lines.find(([, one]) => one === 'touche')?.[0] ?? 0;
                    const back = lines.filter(([, one]) => one === 'F>A').at(-1);
                    const last = lines.filter(([, one]) => /^F>/.test(one)).at(-1);
                    const ok =
                        /aurora\.app/.test(top) &&
                        !inSmallWindow() &&
                        !(last && last[1] !== 'F>A');
                    if (ok) right++;
                    if (ok && back) times.push(Math.round(back[0] - from));
                    told.push(
                        `${label} ${ok ? 'JUSTE' : `FAUX(${short(top)}${inSmallWindow() ? ',pip' : ''})`} ${lines
                            .map(([at, one]) => `${Math.round(at - from)}:${one}`)
                            .join(' ')}`
                    );
                    if (!ok && shots++ < 6) shot(label);
                } catch (error) {
                    told.push(`${label} PANNE ${String(error.message).slice(0, 200)}`);
                }
                try {
                    await page.evaluate(() => window.AuroraPhone.tell('lock', false));
                    if (!/aurora\.app/.test(topScreen()) || inSmallWindow() || told.at(-1).includes('FAUX')) {
                        key(HOME);
                        await delay(1500);
                        open();
                    }
                    await until(read, whole, `${label} : la page revient.`);
                    await page.evaluate(async () => {
                        for (const id of ['synthetic-sound', 'synthetic-video'])
                            await document.getElementById(id).play();
                    });
                } catch (error) {
                    told.push(`${label} REPRISE ${String(error.message).slice(0, 200)}`);
                }
            }
            summary.push(`${way}${name} ${right}/3 [${times.join(' ')}] ms`);
        }
    console.log(`SEEN ${summary.join(' ; ')}`);
    // GitHub takes ten notes a step, 4 kB each.
    const PLACE = 3600;
    const notes = [];
    for (const one of told.map((line) => line.slice(0, PLACE)))
        if (notes.length && notes.at(-1).length + one.length < PLACE) notes[notes.length - 1] += `\n${one}`;
        else notes.push(one);
    notes
        .slice(0, 8)
        .forEach((text, at) =>
            console.log(
                `::notice title=Sonde du cadenas ${at + 1}/${notes.length}::${text.replace(/%/g, '%25').replace(/\n/g, '%0A')}`
            )
        );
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
