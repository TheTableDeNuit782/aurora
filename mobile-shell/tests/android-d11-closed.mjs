/** The app closed by force, as android-film.mjs leaves it (window 5, 1 Jan 2027): never committed to master. */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const adb = (...args) =>
    execFileSync(join(process.env.ANDROID_HOME, 'platform-tools/adb'), ['-s', process.argv[2], ...args], { encoding: 'utf8', timeout: 20000 });
adb('shell', 'input', 'keyevent', 'HOME');
await delay(3000);
adb('shell', 'am', 'force-stop', 'aurora.app');
console.log('PASS the app is closed by force');
