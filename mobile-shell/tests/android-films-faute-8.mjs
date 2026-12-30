/** Provisoire, jamais pour master : la carte d’un film parti avant son « oui » ne revient pas. Takes up to 420 s. */
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const serial = process.argv[2];
const shell = (...args) =>
    execFileSync(join(process.env.ANDROID_HOME, 'platform-tools/adb'), ['-s', serial, 'shell', ...args], { encoding: 'utf8', timeout: 20000 });
shell('pm', 'clear', 'aurora.app');
shell('settings', 'put', 'global', 'aurora_fault', '8');
const played = spawnSync(process.execPath, [fileURLToPath(new URL('android-films.mjs', import.meta.url)), serial], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    timeout: 400000,
});
shell('settings', 'delete', 'global', 'aurora_fault');
shell('pm', 'clear', 'aurora.app');
const said = played.stdout + played.stderr;
const reached = said.split('\n').filter((line) => line.startsWith('PASS')).length;
if (played.status === 0) throw new Error("PAS TOMBÉE : la carte d’un film parti avant son « oui » ne revient pas");
if (!said.includes("He agreed: the film that comes must have its card.")) throw new Error("TOMBÉE AILLEURS : la carte d’un film parti avant son « oui » ne revient pas" + '\n' + said.slice(-6000));
console.log("PASS TOMBÉE : la carte d’un film parti avant son « oui » ne revient pas — « He agreed: the film that comes must have its card. »" + ` (après ${reached} justes)`);
