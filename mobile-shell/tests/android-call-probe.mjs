/** A probe, for one photo only (photo-pause.cjs): what becomes of a call on a test emulator, answered in three
 * ways or left ringing.
 * ANDROID_HOME=/path/to/sdk node mobile-shell/tests/android-call-probe.mjs emulator-5554
 * Takes up to 180 s.
 */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const serial = process.argv[2];
const adb = (...args) =>
    execFileSync(
        join(process.env.ANDROID_HOME, 'platform-tools/adb'),
        ['-s', serial, ...args],
        { encoding: 'utf8', timeout: 20000, maxBuffer: 64 * 1024 * 1024 }
    );
const CALLER = '5550100';
const states = () =>
    [
        ...adb('shell', 'dumpsys', 'telephony.registry').matchAll(
            /mCallState=(\d)/g
        ),
    ]
        .map(([, state]) => state)
        .join('');
const holders = () =>
    [
        ...(
            /Audio Focus stack entries[\s\S]*?\n\s*\n/.exec(
                adb('shell', 'dumpsys', 'audio')
            )?.[0] ?? ''
        ).matchAll(/pack: (\S+)/g),
    ]
        .map(([, name]) => name)
        .join('+') || 'nobody';

async function follow(what, answer) {
    const said = [];
    let last = '';
    const began = Date.now();
    const look = async (ms) => {
        for (const end = Date.now() + ms; Date.now() < end; await delay(80)) {
            const now = `${states()} ${holders()}`;
            if (now === last) continue;
            last = now;
            said.push(`+${Date.now() - began} ms ${now}`);
        }
    };
    adb('emu', 'gsm', 'call', CALLER);
    await look(1000);
    if (answer) {
        answer();
        said.push(`+${Date.now() - began} ms ANSWER`);
    }
    await look(3000);
    const list = adb('emu', 'gsm', 'list').trim().replace(/\s+/g, ' ');
    try {
        adb('emu', 'gsm', 'cancel', CALLER);
    } catch {
        said.push('nothing to cancel');
    }
    said.push(`+${Date.now() - began} ms CANCEL (${list})`);
    await look(6000);
    console.log(`SEEN ${what}: ${said.join(' | ')}`);
}

const key = (code) => () => adb('shell', 'input', 'keyevent', String(code));
await follow('left ringing', null);
await follow('the call key', key(5));
await follow('a headset’s button', key(79));
await follow('the emulator accepts', () =>
    adb('emu', 'gsm', 'accept', CALLER)
);
for (const line of adb('logcat', '-d', '-t', '6000')
    .split('\n')
    .filter((one) =>
        /CALL key-down|Ignoring HOME|DISCONNECT|acceptRingingCall|answerCall|rejectCall/i.test(
            one
        )
    )
    .slice(-30))
    console.log(`SEEN ${line.trim().slice(0, 260)}`);
adb('shell', 'input', 'keyevent', '3');
console.log('PASS the probe came to its end');
