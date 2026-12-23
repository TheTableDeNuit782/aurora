/** The rehearsal of the A55's session (3.34), window 4, 23 Dec 2026: never committed. Its sisters android-a55-2.mjs and -3.mjs are the same file.
 * One test is cut at 240 s: the first plays Films and the openings, the second the cards, the third Chrome.
 * Before the third, Chrome as probe-334 opened it, with its picture: what takes the finger there?
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const serial = process.argv[2];
if (!serial?.startsWith('emulator-') || !process.env.ANDROID_HOME) throw new Error('Set ANDROID_HOME and pass an emulator serial.');
const parts = { 1: 'films,openings', 2: 'cards', 3: 'chrome' }[/-(\d)\.mjs$/.exec(process.argv[1])?.[1]];
if (!parts) throw new Error(`Which part? ${process.argv[1]}`);
const bin = join(process.env.ANDROID_HOME, 'platform-tools/adb');
const adb = (...args) => execFileSync(bin, ['-s', serial, ...args], { encoding: 'utf8', timeout: 30000, maxBuffer: 1 << 26 }).trim();
const CHROME = 'com.android.chrome';
const PREFS = '/data/data/aurora.app/shared_prefs/tvshell.xml';

if (parts === 'chrome') {
    adb('shell', `echo '_ --disable-fre --no-first-run --no-default-browser-check' > /data/local/tmp/chrome-command-line`);
    adb('shell', 'am', 'set-debug-app', '--persistent', CHROME);
    adb('shell', 'am', 'force-stop', CHROME);
    adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', 'about:blank', CHROME);
    await delay(7000);
    const granted = /POST_NOTIFICATIONS: granted=\w+/.exec(adb('shell', 'dumpsys', 'package', CHROME))?.[0] ?? 'POST_NOTIFICATIONS : pas dit';
    const xml = adb('shell', 'rm -f /data/local/tmp/a55-before.xml; uiautomator dump /data/local/tmp/a55-before.xml >/dev/null 2>&1; cat /data/local/tmp/a55-before.xml; rm -f /data/local/tmp/a55-before.xml');
    const read = [...new Set([...xml.matchAll(/(?:text|content-desc)="([^"]+)"/g)].map(([, text]) => text))].join(' | ');
    console.log(`SEEN Chrome sans l’accord : ${granted} ; ${read.slice(0, 600)}`);
    if (process.env.SHOTS)
        writeFileSync(join(process.env.SHOTS, '94 Chrome sans l’accord.png'), execFileSync(bin, ['-s', serial, 'exec-out', 'screencap', '-p'], { maxBuffer: 1 << 26 }));
}

// The machine of GitHub turned the switch on, as root: off again, or the three touches of the A55 would not be rehearsed.
const before = adb('shell', 'cat', PREFS);
const write = (text) => {
    const file = join(mkdtempSync(join(tmpdir(), 'aurora-a55-')), 'tvshell.xml');
    writeFileSync(file, text);
    adb('push', file, '/data/local/tmp/a55-prefs.xml');
    // « cat > » keeps the file's owner and its label.
    adb('shell', `cat /data/local/tmp/a55-prefs.xml > ${PREFS}; rm /data/local/tmp/a55-prefs.xml`);
};
if (!/name="webDebug" value="true"/.test(before)) throw new Error(`The switch was not on: ${before.slice(0, 300)}`);
write(before.replace('name="webDebug" value="true"', 'name="webDebug" value="false"'));
try {
    const session = fileURLToPath(new URL('../tools/measure-a55-session.mjs', import.meta.url));
    const played = spawnSync(process.execPath, [session, serial, '2', parts], { encoding: 'utf8', timeout: 205000, maxBuffer: 1 << 26 });
    console.log(played.stdout);
    if (played.stderr) console.log(`SEEN stderr : ${played.stderr.trim().replace(/\s*\n\s*/g, ' | ').slice(0, 900)}`);
    const failed = played.stdout.split('\n').filter((line) => /RATÉ|ARRÊTÉE|PAS JOUÉE/.test(line)).join('\n');
    if (played.status !== 0) throw new Error(`The session ends with ${played.status ?? played.signal}\n${failed.slice(0, 2400)}`);
} finally {
    // The next step of GitHub reads the page by that door.
    adb('shell', 'am', 'force-stop', 'aurora.app');
    write(before);
}
