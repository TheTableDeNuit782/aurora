/** Takes up to 999 s.
 * LES TROIS ESSAIS TOMBÉS DANS LA PILE (run 52356306924), REJOUÉS (la 2, 28 déc. 2026, 20:01) : le retour, la chaîne couchée et l'écran, deux fois
 * de plus chacun (le relevé les joue déjà une fois), puis LA PREUVE DU STYLET : le doigt pris pour un stylet, l'essai de l'écran avec le
 * réglage d'Android à 1 (la fenêtre « Try out your stylus » attendue) puis à 0 (le clavier attendu). Une sonde, jamais dans l'app.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const serie = process.argv[2];
const ici = dirname(fileURLToPath(import.meta.url));
const adb = (...args) =>
    spawnSync(join(process.env.ANDROID_HOME, 'platform-tools/adb'), ['-s', serie, ...args], {
        encoding: 'utf8',
        timeout: 20000,
        maxBuffer: 64 * 1024 * 1024,
    });
const debut = Date.now();
const secondes = () => Math.round((Date.now() - debut) / 1000);

function photo(nom) {
    if (!process.env.SHOTS) return;
    mkdirSync(process.env.SHOTS, { recursive: true });
    const png = spawnSync(join(process.env.ANDROID_HOME, 'platform-tools/adb'), ['-s', serie, 'exec-out', 'screencap', '-p'], {
        maxBuffer: 64 * 1024 * 1024,
        timeout: 20000,
    }).stdout;
    if (png?.length) writeFileSync(join(process.env.SHOTS, `${nom}.png`), png);
}

/** Un essai joué une fois : juste, ou ce qu'il a dit en tombant ; `vu` : l'écran gardé à sa fin. */
function jouer(fichier, vu) {
    adb('shell', 'am', 'force-stop', 'aurora.app');
    const r = spawnSync(process.execPath, [join(ici, fichier), serie], { encoding: 'utf8', timeout: 240000, maxBuffer: 64 * 1024 * 1024 });
    const tout = `${r.stdout ?? ''}${r.stderr ?? ''}`;
    if (vu) photo(vu);
    const erreur = /(AssertionError|FAIL )[^\n]*/.exec(tout)?.[0] ?? tout.trim().slice(-300);
    return { juste: r.status === 0, dit: r.status === 0 ? 'juste' : `TOMBÉ : ${erreur.slice(0, 420)}` };
}

let rouges = 0;
for (const nom of ['back', 'decodertest', 'screen']) {
    for (const tour of [2, 3]) {
        const { juste, dit } = jouer(`android-${nom}.mjs`, undefined);
        if (!juste) rouges++;
        console.log(`${juste ? 'PASS' : 'FAIL'} ${nom}, passage ${tour} (à ${secondes()} s) : ${dit}`);
    }
}

// La preuve du stylet : le même essai, son réglage changé, dans une copie que cette sonde efface.
const lu = (...args) => adb('shell', ...args).stdout?.trim();
const LIGNE = "set('secure', 'stylus_handwriting_enabled', 0);";
const source = readFileSync(join(ici, 'android-screen.mjs'), 'utf8');
if (source.split(LIGNE).length !== 2) throw new Error('le réglage du stylet n’est pas une fois dans l’essai');
console.log(`SEEN le réglage du stylet, après l’essai : ${lu('settings', 'get', 'secure', 'stylus_handwriting_enabled')}`);
const avant = lu('getprop', 'debug.input.simulate_stylus_with_touch');
const pose = adb('shell', 'setprop', 'debug.input.simulate_stylus_with_touch', 'true');
console.log(`SEEN le doigt pris pour un stylet : « ${avant} » puis « ${lu('getprop', 'debug.input.simulate_stylus_with_touch')} » ${pose.stderr?.trim() ?? ''}`);
const copie = 'joue-ecran-stylet.mjs';
try {
    for (const valeur of [1, 0]) {
        writeFileSync(join(ici, copie), source.replace(LIGNE, () => LIGNE.replace('0)', `${valeur})`)));
        const { dit } = jouer(copie, `80 stylet, réglage ${valeur}`);
        const fenetre = adb('shell', 'dumpsys', 'window').stdout?.split('\n').find((l) => l.includes('mCurrentFocus'))?.trim();
        console.log(`SEEN stylet, réglage à ${valeur} (à ${secondes()} s) : ${dit} — ${fenetre}`);
    }
} finally {
    rmSync(join(ici, copie), { force: true });
    adb('shell', 'setprop', 'debug.input.simulate_stylus_with_touch', 'false');
}
console.log(`${rouges ? 'FAIL' : 'PASS'} les rejeux : ${6 - rouges} justes sur 6, en ${secondes()} s`);
process.exit(rouges ? 1 : 0);
