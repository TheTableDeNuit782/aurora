/** Provisoire, jamais pour master : la page de ménage d’Android ne s’ouvre pas. Takes up to 420 s. */
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const serial = process.argv[2];
const shell = (...args) =>
    execFileSync(join(process.env.ANDROID_HOME, 'platform-tools/adb'), ['-s', serial, 'shell', ...args], { encoding: 'utf8', timeout: 20000 });
shell('pm', 'clear', 'aurora.app');
shell('settings', 'put', 'global', 'aurora_fault', '10');
const played = spawnSync(process.execPath, [fileURLToPath(new URL('android-films.mjs', import.meta.url)), serial], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 400000,
});
shell('settings', 'delete', 'global', 'aurora_fault');
shell('pm', 'clear', 'aurora.app');
const said = played.stdout + played.stderr;
const reached = said.split('\n').filter((line) => line.startsWith('PASS')).length;
if (played.status === 0) throw new Error("PAS TOMBÉE : la page de ménage d’Android ne s’ouvre pas");
if (!said.includes("Android must show where to make room.")) throw new Error("TOMBÉE AILLEURS : la page de ménage d’Android ne s’ouvre pas" + '\n' + said.slice(-6000));
console.log("PASS TOMBÉE : la page de ménage d’Android ne s’ouvre pas — « Android must show where to make room. »" + ` (après ${reached} justes)`);
