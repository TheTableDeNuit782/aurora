/** Provisoire, jamais pour master : un transfert ne sert que si l’app se voit. Takes up to 420 s. */
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const serial = process.argv[2];
const shell = (...args) =>
    execFileSync(join(process.env.ANDROID_HOME, 'platform-tools/adb'), ['-s', serial, 'shell', ...args], { encoding: 'utf8', timeout: 20000 });
shell('pm', 'clear', 'aurora.app');
shell('settings', 'put', 'global', 'aurora_fault', '2');
const played = spawnSync(process.execPath, [fileURLToPath(new URL('android-films.mjs', import.meta.url)), serial], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 400000,
});
shell('settings', 'delete', 'global', 'aurora_fault');
shell('pm', 'clear', 'aurora.app');
const said = played.stdout + played.stderr;
const reached = said.split('\n').filter((line) => line.startsWith('PASS')).length;
if (played.status === 0) throw new Error("PAS TOMBÉE : un transfert ne sert que si l’app se voit");
if (!said.includes("The app killed, Android must start it again for the film.")) throw new Error("TOMBÉE AILLEURS : un transfert ne sert que si l’app se voit" + '\n' + said.slice(-6000));
console.log("PASS TOMBÉE : un transfert ne sert que si l’app se voit — « The app killed, Android must start it again for the film. »" + ` (après ${reached} justes)`);
