/** Why the app closes as it opens, in Android's own words. A probe for 4.1 (window 4, 23 Dec 2026): it judges nothing.
 * ANDROID_HOME=/path/to/sdk node mobile-shell/tests/android-trace.mjs emulator-5554
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const serial = process.argv[2];
const adb = (...args) =>
    execFileSync(join(process.env.ANDROID_HOME, 'platform-tools/adb'), ['-s', serial, ...args], {
        encoding: 'utf8',
        timeout: 30000,
        maxBuffer: 1 << 26,
    });
/** One annotation holds 3800 bytes, and cuts the middle of what is longer. */
const ROOM = 3300;
const FRAMES = 12;

/** The first crash alone: each error whole, the first frames of each. */
export function firstCrash(said) {
    const lines = said.split('\n').map((line) => line.trimEnd()).filter(Boolean);
    const start = lines.findIndex((line) => /FATAL EXCEPTION|^\*\*\* \*\*\*/.test(line));
    if (start < 0) return [];
    const next = lines.findIndex((line, at) => at > start && /FATAL EXCEPTION/.test(line));
    const kept = [];
    let frames = 0;
    for (const line of lines.slice(start, next < 0 ? undefined : next)) {
        if (/^\s+at /.test(line)) {
            if (++frames <= FRAMES) kept.push(line.trim().slice(0, 150));
        } else {
            frames = 0;
            kept.push(line.trim().slice(0, 420));
        }
    }
    return kept;
}

if (process.argv[1].endsWith('android-trace.mjs')) {
    if (!serial?.startsWith('emulator-') || !process.env.ANDROID_HOME) throw new Error('Set ANDROID_HOME and pass an emulator serial.');
    adb('logcat', '-b', 'crash', '-c');
    const started = adb('shell', 'am', 'start', '-W', '-n', 'aurora.app/fr.aurora.telephone.ui.MainActivity');
    await delay(9000);
    const front = adb('shell', 'dumpsys', 'activity', 'activities').split('\n').find((line) => line.includes('topResumedActivity')) ?? '';
    const crash = firstCrash(adb('logcat', '-b', 'crash', '-d', '-v', 'raw'));
    const end = adb('shell', 'dumpsys', 'activity', 'exit-info', 'aurora.app')
        .split('\n')
        .filter((line) => /reason=|description=/.test(line))
        .slice(0, 2);
    const all = [
        `ouverture : ${/Status: .*/.exec(started)?.[0] ?? started.slice(0, 200)}`,
        `devant : ${front.trim().slice(0, 160)}`,
        ...(crash.length ? crash : ['aucun plantage écrit par Android']),
        ...end.map((line) => `fin : ${line.trim().slice(0, 260)}`),
    ];
    let left = ROOM;
    for (const line of all) {
        left -= Buffer.byteLength(line) + 6;
        if (left < 0) break;
        console.log(`SEEN ${line}`);
    }
}
