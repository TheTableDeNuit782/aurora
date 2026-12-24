/** DIAGNOSTIC, never committed (la 4, 24 déc. 2026, 19:35): android-back.mjs:299, « Unlocked, the same finger
 * must go home », fell twice. The same steps again and again, saying what Android got of the finger and when
 * the app left the screen. Always ends well: only its SEEN lines matter.
 *   node android-back-diag-<n>.mjs emulator-5554      <n> 3: the phone kept busy meanwhile
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { _android } from '@playwright/test';

const serial = process.argv[2];
const me = basename(import.meta.url, '.mjs');
const busy = me.endsWith('-3');
const ADB = join(process.env.ANDROID_HOME, 'platform-tools/adb');
const begun = Date.now();
const left = () => 205000 - (Date.now() - begun);
const adb = (...args) =>
    execFileSync(ADB, ['-s', serial, ...args], {
        encoding: 'utf8',
        timeout: 20000,
        maxBuffer: 64 * 1024 * 1024,
    });
const open = () =>
    adb(
        'shell',
        'am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n aurora.app/fr.aurora.telephone.ui.MainActivity'
    );
const inFront = () =>
    adb('shell', 'dumpsys', 'activity', 'activities')
        .split('\n')
        .some(
            (line) =>
                line.includes('topResumedActivity') &&
                line.includes('aurora.app')
        );
const turn = (quarter) =>
    adb('shell', 'settings', 'put', 'system', 'user_rotation', String(quarter));
const navigation = () =>
    adb('shell', 'settings', 'get', 'secure', 'navigation_mode').trim();
const navigate = (way) =>
    adb(
        'shell',
        'cmd',
        'overlay',
        'enable-exclusive',
        '--category',
        `com.android.internal.systemui.navbar.${way}`
    );
async function until(read, right, message) {
    let value;
    for (let attempt = 0; attempt < 40; attempt++) {
        value = await read();
        if (right(value)) return value;
        await delay(250);
    }
    assert.fail(`${message} Last read: ${JSON.stringify(value)}.`);
}

/** The last ten events Android handed out: « D8M U 41 » = down, 8 moves, up, the longest silence in ms. */
function finger() {
    const lines = adb('shell', 'dumpsys', 'input').split('\n');
    const from = lines.findIndex((line) => line.includes('RecentQueue:'));
    if (from < 0) return 'no queue';
    const events = [];
    for (const line of lines.slice(from + 1, from + 14)) {
        const action = /MotionEvent\(.*action=(\w+)/.exec(line)?.[1];
        const time = /eventTime=(\d+)/.exec(line)?.[1];
        if (action) events.push({ action, time: Number(time) / 1e6 });
    }
    const start = events.findLastIndex(({ action }) => action === 'DOWN');
    const last = start < 0 ? events : events.slice(start);
    const moves = last.filter(({ action }) => action === 'MOVE').length;
    const gaps = last.slice(1).map(({ time }, at) => time - last[at].time);
    return `${start < 0 ? '…' : 'D'}${moves}M${last.at(-1)?.action === 'UP' ? 'U' : ''} ${Math.round(Math.max(0, ...gaps))}ms`;
}
const bars = () =>
    adb('shell', 'dumpsys', 'window')
        .split('\n')
        .filter((line) => /InsetsSource.*navigationBars|mCurrentFocus/.test(line))
        .map((line) =>
            line
                .replace(/.*type=navigationBars.*?(visible=\w+).*/, 'nav $1')
                .replace(/.*mCurrentFocus=Window\{\w+ \w+ ([^}]*)\}.*/, 'keys $1')
                .trim()
        )
        .filter((line, at, all) => all.indexOf(line) === at)
        .slice(0, 4)
        .join(', ');
const launcher = () => {
    try {
        return adb('shell', 'dumpsys activity service TouchInteractionService')
            .split('\n')
            .map((line) => line.trim())
            .filter((line) =>
                /ACTION_|Target|settled|velocity|onGesture|cancel|consumer|LAST_TASK|HOME/i.test(line)
            )
            .slice(-9)
            .map((line) => line.slice(0, 130))
            .join(' | ');
    } catch (error) {
        return String(error.message).slice(0, 100);
    }
};

const before = navigation();
let device;
let load;
try {
    adb('shell', 'settings put secure immersive_mode_confirmations confirmed');
    navigate('gestural');
    await until(navigation, (mode) => mode === '2', 'No gestures.');
    adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '0');
    turn(0);
    await delay(3000);
    open();
    device = (await _android.devices({ omitDriverInstall: true })).find(
        (value) => value.serial() === serial
    );
    const page = await (await device.webView({ pkg: 'aurora.app' })).page();
    await page.waitForFunction(
        () =>
            window.AuroraPhone &&
            !document.getElementById('initial-splash') &&
            location.pathname.startsWith('/workspace/'),
        null,
        { timeout: 60000 }
    );
    const [wide, high] = /(\d+)x(\d+)/
        .exec(adb('shell', 'wm', 'size'))
        .slice(1)
        .map(Number);
    const half = String(Math.round(wide / 2));
    const middle = String(Math.round(high / 2));
    const low = String(high - 5);
    const slip = () => adb('shell', 'input', 'swipe', half, low, half, middle);
    /** What a finger is when nothing is left of it between its two ends. */
    const ends = () =>
        adb(
            'shell',
            `input motionevent DOWN ${half} ${low}; input motionevent UP ${half} ${middle}`
        );
    /** Every step said by itself: it can lose none. */
    const steps = () => {
        const at = (part) => Math.round(high - 5 - (high / 2 - 5) * part);
        const moves = [0.1, 0.2, 0.35, 0.5, 0.65, 0.8, 0.9, 1]
            .map((part) => `input motionevent MOVE ${half} ${at(part)}`)
            .join('; ');
        return adb(
            'shell',
            `input motionevent DOWN ${half} ${low}; ${moves}; input motionevent UP ${half} ${middle}`
        );
    };
    const tell = (order, on) =>
        page.evaluate(
            ([to, value]) => window.AuroraPhone.tell(to, value),
            [order, on]
        );
    const size = () =>
        page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    const SCREEN = '/sdcard/aurora-lock.xml';
    const asked = () =>
        adb(
            'shell',
            `rm -f ${SCREEN}; uiautomator dump --windows ${SCREEN} >/dev/null 2>&1; cat ${SCREEN} 2>/dev/null; true`
        ).match(/<node [^>]*com\.android\.systemui:id[^>]*>/g) ?? [];
    const no = (nodes) =>
        nodes.find((node) => node.includes(':id/screen_pinning_cancel_button"'));
    const sayNo = async () => {
        const [x1, y1, x2, y2] = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/
            .exec(no(await until(asked, no, 'Android must ask.')))
            .slice(1)
            .map(Number);
        adb('shell', 'input', 'tap', String((x1 + x2) / 2), String((y1 + y2) / 2));
        await until(asked, (nodes) => !no(nodes), 'Answered.');
    };
    if (busy)
        load = spawn(ADB, [
            '-s',
            serial,
            'shell',
            'for i in 1 2 3 4 5 6; do (while :; do :; done) & done; wait',
        ]);
    await tell('player', true);
    await delay(1000);
    const still = await size();

    /** From the finger's end to the app gone, in ms; null after 9 s. */
    const gone = async () => {
        const from = Date.now();
        while (Date.now() - from < 9000) {
            if (!inFront()) return Date.now() - from;
            await delay(100);
        }
        return null;
    };
    const told = [];
    const round = async (way, name) => {
        await tell('lock', true);
        await sayNo();
        turn(1);
        await delay(2000);
        slip();
        await delay(2000);
        const held = inFront();
        await tell('lock', false);
        await until(size, ({ width, height }) => width > height, 'Lying.');
        turn(0);
        await until(size, ({ height }) => height === still.height, 'Upright.');
        await delay(1000);
        const from = Date.now();
        way();
        const took = Date.now() - from;
        const got = finger();
        const after = await gone();
        told.push(
            `${name} ${took}ms ${got} ${after === null ? 'STAYED' : `gone ${after}`}${held ? '' : ' (LEFT LOCKED)'}`
        );
        if (after === null) {
            console.log(`SEEN stayed (${name}): ${bars()} ;; ${launcher()}`.slice(0, 1100));
            if (process.env.SHOTS)
                writeFileSync(
                    join(process.env.SHOTS, `95 ${me} ${told.length}.png`),
                    execFileSync(ADB, ['-s', serial, 'exec-out', 'screencap', '-p'], {
                        maxBuffer: 64 * 1024 * 1024,
                    })
                );
            const again = Date.now();
            slip();
            const second = await gone();
            told.push(`  the same again: ${second === null ? 'STAYED' : `gone ${second}`} (${Date.now() - again})`);
        }
        open();
        await until(inFront, Boolean, 'Back.');
        await delay(1000);
    };
    try {
        await round(ends, 'ENDS');
        await round(steps, 'STEPS');
        while (left() > 0) await round(slip, 'swipe');
    } catch (error) {
        console.log(`SEEN stopped: ${String(error.message).slice(0, 300)}`);
    }
    for (let at = 0; at < told.length; at += 6)
        console.log(`SEEN ${told.slice(at, at + 6).join(' ; ')}`);
} finally {
    load?.kill();
    try {
        adb('shell', 'pkill -f "while :" || true');
    } catch {
        // it was not there
    }
    await device?.close();
    adb('shell', 'am task lock stop || true');
    turn(0);
    adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '1');
    if (before !== '2') navigate('threebutton');
}
