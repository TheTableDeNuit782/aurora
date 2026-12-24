/** 2nd DIAGNOSTIC, never committed (la 4, 24 déc. 2026, 20:10): android-back.mjs:299, « Unlocked, the same finger
 * must go home », fell twice. Three kinds of rounds in turn, the finger of the test alone:
 *   lock+turn   the test's own steps
 *   turn        the same turn of the screen, WITHOUT the lock: the witness (staying there too: Android)
 *   lock        the lock closed and opened, WITHOUT any turn (staying there only: the app)
 * Each time the app stays, Android's own gesture journal is said. Always ends well: only SEEN lines matter.
 *   node android-back-diag2-<n>.mjs emulator-5554      <n> 1 to 3: the phone kept busy meanwhile
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { _android } from '@playwright/test';

const serial = process.argv[2];
const me = basename(import.meta.url, '.mjs');
const number = Number(/-(\d)$/.exec(me)?.[1] ?? 1);
const busy = number <= 3;
const ADB = join(process.env.ANDROID_HOME, 'platform-tools/adb');
const begun = Date.now();
const left = () => 195000 - (Date.now() - begun);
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

/** The last ten events Android handed out: « …9MU 12ms » = 9 moves, up, the longest silence between two. */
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

/** How the screen stands, what the app asks of it, the keyboard, who has the keys. */
const state = () => {
    const windows = adb('shell', 'dumpsys', 'window');
    const pick = (text, pattern) => pattern.exec(text)?.[1] ?? '?';
    const keyboard = adb('shell', 'dumpsys', 'input_method');
    return [
        `rotation ${pick(windows, /mCurrentRotation=(\w+)/)}`,
        `user ${pick(windows, /mUserRotation=(\w+)/)}`,
        `asked ${pick(windows, /mLastOrientation=(-?\w+)/)}`,
        `keyboard ${pick(keyboard, /mInputShown=(\w+)/)}`,
        `keys ${pick(windows, /mCurrentFocus=Window\{\w+ \w+ ([^}]*)\}/).split('/').at(-1)}`,
    ].join(', ');
};

/** Android's own journal of the gestures: the last two, said in pieces an annotation can hold. */
const journal = (name) => {
    let lines;
    try {
        lines = adb('shell', 'dumpsys activity service TouchInteractionService')
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean);
    } catch (error) {
        console.log(`SEEN ${name}: no journal, ${String(error.message).slice(0, 120)}`);
        return;
    }
    const from = lines.findIndex((line) => /ActiveGestureLog history/i.test(line));
    if (from < 0) {
        const heads = lines.filter((line) => /gesture/i.test(line)).slice(0, 12);
        console.log(`SEEN ${name}: no history ; ${heads.join(' | ').slice(0, 700)}`);
        return;
    }
    const history = lines.slice(from + 1);
    const starts = history.flatMap((line, at) => (/logId/i.test(line) ? [at] : []));
    const last = history
        .slice(starts.at(-2) ?? 0, (starts.at(-1) ?? 0) + 45)
        .map((line) => line.replace(/^\d\d:\d\d:(\d\d\.\d{3})[+-]?\d*\s*/, '$1 ').slice(0, 170));
    const said = last.join(' | ');
    for (let at = 0; at < Math.min(said.length, 2700); at += 380)
        console.log(`SEEN ${name} [${at / 380 + 1}] ${said.slice(at, at + 380)}`);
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
    const tell = (order, on) =>
        page.evaluate(
            ([to, value]) => window.AuroraPhone.tell(to, value),
            [order, on]
        );
    const size = () =>
        page.evaluate(() => ({ width: innerWidth, height: innerHeight }));
    const lying = ({ width, height }) => width > height;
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
    const upright = ({ height }) => height === still.height;

    /** From the finger's end to the app gone, in ms; null after 5 s (it was always under 1.1 s). */
    const gone = async () => {
        const from = Date.now();
        while (Date.now() - from < 5000) {
            if (!inFront()) return Date.now() - from;
            await delay(100);
        }
        return null;
    };
    const told = [];
    const KINDS = {
        'lock+turn': async () => {
            await tell('lock', true);
            await sayNo();
            turn(1);
            await delay(2000);
            slip();
            await delay(2000);
            await tell('lock', false);
            await until(size, lying, 'Lying.');
            turn(0);
            await until(size, upright, 'Upright.');
        },
        turn: async () => {
            turn(1);
            await until(size, lying, 'Lying.');
            turn(0);
            await until(size, upright, 'Upright.');
        },
        lock: async () => {
            await tell('lock', true);
            await sayNo();
            await delay(2000);
            slip();
            await delay(2000);
            await tell('lock', false);
        },
    };
    const round = async (kind, saidWell) => {
        // A finger that lost its moves is a tap for the page: a field would keep the keyboard open.
        await page.evaluate(() => document.activeElement?.blur?.());
        await delay(300);
        try {
            await KINDS[kind]();
        } catch (error) {
            throw new Error(`${kind}: ${error.message} ${state()}`);
        }
        await delay(1000);
        const from = Date.now();
        slip();
        const took = Date.now() - from;
        const got = finger();
        const after = await gone();
        told.push(`${kind} ${took}ms ${got} ${after === null ? 'STAYED' : `gone ${after}`}`);
        if (after === null) {
            console.log(`SEEN stayed (${told.length}, ${kind}, ${took}ms ${got}): ${state()}`);
            journal(`stayed ${told.length}`);
            if (process.env.SHOTS)
                writeFileSync(
                    join(process.env.SHOTS, `95 ${me} ${told.length}.png`),
                    execFileSync(ADB, ['-s', serial, 'exec-out', 'screencap', '-p'], {
                        maxBuffer: 64 * 1024 * 1024,
                    })
                );
            slip();
            const second = await gone();
            told.push(`  again: ${second === null ? 'STAYED' : `gone ${second}`}`);
        } else if (saidWell) journal(`well ${told.length}`);
        open();
        await until(inFront, Boolean, 'Back.');
        await delay(1000);
    };
    const names = Object.keys(KINDS);
    try {
        for (let at = number - 1; left() > 0; at++) await round(names[at % 3], at === number - 1);
    } catch (error) {
        console.log(`SEEN stopped: ${String(error.message).slice(0, 380)}`);
    }
    for (let at = 0; at < told.length; at += 6)
        console.log(`SEEN ${told.slice(at, at + 6).join(' ; ')}`);
    if (!busy) {
        // The doubt left by the 1st one: the keyboard open, does the screen still turn?
        try {
            const field = await page.evaluate(() => {
                const box = document.querySelector('input')?.getBoundingClientRect();
                return box && { x: box.x + box.width / 2, y: box.y + box.height / 2 };
            });
            const { height, dots } = await page.evaluate(() => ({
                height: innerHeight,
                dots: devicePixelRatio,
            }));
            adb(
                'shell',
                'input',
                'tap',
                String(Math.round(field.x * dots)),
                String(Math.round(high - (height - field.y) * dots))
            );
            await delay(2500);
            const opened = state();
            turn(1);
            await delay(4000);
            const turned = `${state()} ${JSON.stringify(await size())}`;
            turn(0);
            await delay(3000);
            console.log(`SEEN keyboard first: ${opened}`);
            console.log(`SEEN then turned: ${turned}`);
        } catch (error) {
            console.log(`SEEN keyboard: ${String(error.message).slice(0, 300)}`);
        }
    }
} finally {
    load?.kill();
    try {
        // « [w] »: the pattern must not match the shell that carries it.
        adb('shell', 'pkill -f "[w]hile :" || true');
    } catch {
        // it was not there
    }
    await device?.close();
    adb('shell', 'am task lock stop || true');
    turn(0);
    adb('shell', 'settings', 'put', 'system', 'accelerometer_rotation', '1');
    if (before !== '2') navigate('threebutton');
}
