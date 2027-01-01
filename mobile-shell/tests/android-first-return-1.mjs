/** Why the first return to the app takes two seconds (window 8, 1 Jan 2027): never committed to master. Takes up to 300 s. */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const serial = process.argv[2];
if (!serial?.startsWith('emulator-') || !process.env.ANDROID_HOME) throw new Error('Set ANDROID_HOME and pass an emulator serial.');
const bin = `${process.env.ANDROID_HOME}/platform-tools/adb`;
const adb = (...args) => execFileSync(bin, ['-s', serial, ...args], { encoding: 'utf8', timeout: 60000, maxBuffer: 1 << 26 }).trim();
// GitHub keeps 3800 characters of a test: whole, it goes by pieces (paquets.cjs).
const say = (what, value) => {
    console.log(`SEEN ${what} : ${value}`);
    appendFileSync(join(tmpdir(), 'aurora-a55-entier.txt'), `SEEN ${what} : ${value}\n`);
};
const OURS = 'aurora.app/fr.aurora.telephone.ui.MainActivity';
const SETTINGS = 'com.android.settings/.Settings';
const SCALES = ['animator_duration_scale', 'transition_animation_scale', 'window_animation_scale'];
const SLOW = 1000;

const home = () => adb('shell', 'input', 'keyevent', '3');
const start = (screen) => {
    const said = adb('shell', 'am', 'start', '-W', '-n', screen);
    return { state: /LaunchState: (\w+)/.exec(said)?.[1] ?? '?', ms: Number(/TotalTime: (\d+)/.exec(said)?.[1] ?? NaN), said };
};
const front = () => /mCurrentFocus=.*?(\S+)\}/.exec(adb('shell', 'dumpsys', 'window'))?.[1] ?? '?';
const clock = () => adb('shell', "date '+%m-%d %H:%M:%S.000'");
const written = (since) =>
    adb('logcat', '-d', '-b', 'main,system,events', '-v', 'time', '-T', since)
        .split('\n')
        .filter((line) => / [VDIWEF]\/(ActivityTaskManager|ActivityManager|WindowManager\w*|ShellTransitions|Transition\w*|BLASTSyncEngine|StartingWindow\w*|Choreographer|OpenGLRenderer|HWUI|Looper|TvShell|chromium|cr_\w+|wm_\w+|input_focus)\s*\(/.test(line))
        .map((line) => line.slice(6).replaceAll('fr.aurora.telephone.ui.', '').slice(0, 170).trim());

const cases = [
    { name: 'comme la séance', screen: OURS, stays: 2500, away: 1000, scale: '1' },
    { name: 'partie plus longtemps', screen: OURS, stays: 2500, away: 4000, scale: '1' },
    { name: 'devant plus longtemps', screen: OURS, stays: 10000, away: 1000, scale: '1' },
    { name: 'sans animation', screen: OURS, stays: 2500, away: 1000, scale: '0' },
    { name: 'les Réglages d’Android', screen: SETTINGS, stays: 4500, away: 1000, scale: '1' },
    { name: 'comme la séance, encore', screen: OURS, stays: 2500, away: 1000, scale: '1' },
];
const before = SCALES.map((name) => adb('shell', 'settings', 'get', 'global', name));
const missed = [];
try {
    for (const { name, screen, stays, away, scale } of /-2\.mjs$/.test(process.argv[1]) ? cases.reverse() : cases) {
        for (const one of SCALES) adb('shell', 'settings', 'put', 'global', one, scale);
        adb('shell', 'am', 'force-stop', screen.split('/')[0]);
        home();
        await delay(1500);
        adb('logcat', '-b', 'all', '-c');
        const opened = start(screen);
        if (screen === OURS) {
            const end = Date.now() + 60000;
            while (!/Fully drawn aurora\.app/.test(adb('logcat', '-d', '-s', 'ActivityTaskManager:I'))) {
                if (Date.now() > end) throw new Error(`${name}: the page never said it was ready.`);
                await delay(300);
            }
        }
        await delay(stays);
        home();
        await delay(away);
        const left = front();
        const since = clock();
        const first = start(screen);
        const during = first.ms > SLOW ? written(since) : [];
        await delay(1000);
        home();
        await delay(1500);
        const second = start(screen);
        say(name, `ouverte en ${opened.ms} (${opened.state}) ; 1er retour ${first.ms} ms (${first.state}), devant juste avant : ${left} ; 2e retour ${second.ms} ms (${second.state})`);
        if (!(first.ms >= 0 && second.ms >= 0)) missed.push(`${name}: ${first.said.replace(/\s*\n\s*/g, ' | ').slice(0, 200)}`);
        for (let at = 0; at < Math.min(during.length, 80); at += 4) say(`${name}, pendant ses ${first.ms} ms`, during.slice(at, at + 4).join(' | '));
        home();
        await delay(1000);
    }
} finally {
    SCALES.forEach((name, at) => adb('shell', 'settings', ...(before[at] === 'null' ? ['delete', 'global', name] : ['put', 'global', name, before[at]])));
}
if (missed.length) throw new Error(missed.join(' | '));
