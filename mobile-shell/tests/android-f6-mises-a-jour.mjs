/**
 * UN ESSAI JETABLE, jamais commité (la 6, 31 déc. 2026 ; 5-INSTABLE-TEL-SIMULE-VERSION-REPAREE-ANDROID-17-F3) : dix tours, sur chaque
 * téléphone simulé, de ce qui tombait — l'app ouverte devant l'utilisateur, une version posée par-dessus, qui la tue, puis la page lue.
 * v1 (reposée de force), v2, v3 à chaque tour : trente arrêts de suite par une mise à jour, là où trois ouvraient l'écran d'erreur avant 1065a7e4ea.
 * Takes up to 900 s.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as attendre } from 'node:timers/promises';
import { pageFinie } from '../../.github/scripts/aurora-mobile.mjs';

const TOURS = 10;
const serie = process.argv[2];
if (!serie?.startsWith('emulator-') || !process.env.ANDROID_HOME) throw new Error('un téléphone simulé et ANDROID_HOME');
const adb = (...a) => {
    const r = spawnSync(path.join(process.env.ANDROID_HOME, 'platform-tools/adb'), ['-s', serie, ...a], { encoding: 'utf8', timeout: 180000 });
    return `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
};
const { id, ...codes } = JSON.parse(readFileSync('dist/mobile/versions.json', 'utf8'));
const ecran = adb('shell', 'cmd', 'package', 'resolve-activity', '--brief', '-c', 'android.intent.category.LAUNCHER', id).split('\n').at(-1).trim();
const numero = () => Number(/versionCode=(\d+)/.exec(adb('shell', 'dumpsys', 'package', id))?.[1]);

let port;
const ouvrirPort = () => {
    if (port) adb('forward', '--remove', `tcp:${port}`);
    port = undefined;
    const pid = adb('shell', 'pidof', id).split(/\s+/)[0];
    if (!/^\d+$/.test(pid)) throw new Error(`l’app ne tourne pas : ${pid}`);
    const p = adb('forward', 'tcp:0', `localabstract:webview_devtools_remote_${pid}`);
    if (!/^\d+$/.test(p)) throw new Error(`pas de port : ${p}`);
    return (port = p);
};
/** Les mots montrés par Android lui-même : l'écran d'erreur n'est pas une page. */
const mots = () => {
    adb('shell', 'rm -f /data/local/tmp/ui.xml; uiautomator dump /data/local/tmp/ui.xml');
    return [...adb('shell', 'cat', '/data/local/tmp/ui.xml').matchAll(/ text="([^"]+)"/g)].map((m) => m[1]).join(' | ').slice(0, 700);
};

const ouverte = async (quoi) => {
    const t = Date.now();
    adb('shell', 'am', 'start', '-W', '-n', ecran);
    try {
        await pageFinie(ouvrirPort, 60);
        return `${((Date.now() - t) / 1000).toFixed(1)} s`;
    } catch (e) {
        const fins = adb('shell', 'dumpsys', 'activity', 'exit-info', id).split('\n').filter((l) => /timestamp=|reason=/.test(l)).slice(0, 12).map((l) => l.trim()).join('\n');
        console.log(`FAIL ${quoi} : ${e.message.slice(0, 500)}\nà l’écran : ${mots()}\nles fins de l’app :\n${fins}`);
        return null;
    }
};

let rates = 0;
let faits = 0;
adb('shell', 'am', 'force-stop', id);
await ouverte('la 1re ouverture');
for (let tour = 1; tour <= TOURS; tour++) {
    const temps = [];
    for (const v of ['v1', 'v2', 'v3']) {
        // le temps que le moteur pose ses fichiers : la mise à jour tue l'app, devant l'utilisateur
        await attendre(3000);
        // v1 sous v3 : permis avec -d sur un téléphone d'essai seulement
        const pose = adb('install', '-r', ...(v === 'v1' ? ['-d'] : []), `dist/mobile/${v}.apk`);
        if (!/Success/.test(pose) || numero() !== codes[v]) {
            console.log(`FAIL tour ${tour}, ${v} : pas posée (${pose.slice(0, 300)}), numéro ${numero()}`);
            rates++;
            continue;
        }
        const s = await ouverte(`tour ${tour}, ${v}`);
        faits++;
        if (s === null) {
            rates++;
            // l'écran d'erreur ne doit pas faire tomber les tours suivants : comme fermée par l'utilisateur
            adb('shell', 'am', 'force-stop', id);
        } else temps.push(`${v} ${s}`);
    }
    console.log(`SEEN tour ${tour} : ${temps.join(', ')}`);
}
if (port) adb('forward', '--remove', `tcp:${port}`);
// la suite du run part de v1
adb('install', '-r', '-d', 'dist/mobile/v1.apk');
adb('shell', 'am', 'force-stop', id);
console.log(`${rates ? 'FAIL' : 'PASS'} ${faits} mises à jour ouvertes en ${TOURS} tours, ${rates} ratée(s)`);
process.exit(rates ? 1 : 0);
