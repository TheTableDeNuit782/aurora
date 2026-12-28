/** Takes up to 900 s.
 * LES ALERTES « FULL » DU SON D'ANDROID 16 (la 2, 28 déc. 2026, 16:10) — la suite d'enregistreur.mjs : l'essai du décodeur seul, et pour chaque
 * ligne « AudioHardening … level: full » de l'app, LA COMMANDE que l'essai envoyait au téléphone à cet instant, son pas, et huit lignes d'Android.
 * L'essai passe par un faux dossier d'Android : son « adb » note l'heure et la commande, puis lance le vrai, sans rien changer d'autre.
 * Posé par photo-son.cjs dans une photo pour GitHub, jamais dans l'app. Ses lignes commencent par SEEN ou PASS : le relevé ne garde qu'elles.
 */
import { execFileSync, spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { setTimeout as attendre } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const TOUR = ["joue-decodertest.mjs","joue-decodertest.mjs","joue-decodertest.mjs"];
const serie = process.argv[2];
const vrai = process.env.ANDROID_HOME;
const outil = join(vrai, 'platform-tools/adb');
const ici = dirname(fileURLToPath(import.meta.url));
const adb = (...args) => {
    try {
        return execFileSync(outil, ['-s', serie, ...args], { encoding: 'utf8', maxBuffer: 1 << 27, timeout: 40000 });
    } catch (e) {
        return String(e.stdout ?? '');
    }
};

// --- le faux dossier d'Android : tout y mène au vrai, sauf adb, qui note d'abord sa commande
const faux = mkdtempSync(join(tmpdir(), 'android-note-'));
const note = join(faux, 'commandes.txt');
for (const nom of readdirSync(vrai)) if (nom !== 'platform-tools') symlinkSync(join(vrai, nom), join(faux, nom));
mkdirSync(join(faux, 'platform-tools'));
for (const nom of readdirSync(join(vrai, 'platform-tools'))) if (nom !== 'adb') symlinkSync(join(vrai, 'platform-tools', nom), join(faux, 'platform-tools', nom));
const passe = join(faux, 'platform-tools/adb');
writeFileSync(passe, `#!/bin/bash\nprintf '%s %s\\n' "$(date +%s%3N)" "\${*//$'\\n'/ }" >> '${note}'\nexec '${outil}' "$@"\n`);
chmodSync(passe, 0o755);
const commandes = () =>
    (existsSync(note) ? readFileSync(note, 'utf8') : '')
        .split('\n')
        .map((l) => /^(\d{13}) (.*)$/.exec(l))
        .filter(Boolean)
        .map(([, t, dit]) => ({ t: Number(t), dit: dit.replace(`-s ${serie} `, '') }));

// --- le journal du téléphone, en continu : « adb root » et une coupure le relancent d'où il en était
const QUAND = /^(\d\d-\d\d \d\d:\d\d:\d\d\.\d{3})/;
const journal = [];
let dernier = '';
let fini = false;
let lecteur;
function enregistrer() {
    lecteur = spawn(outil, ['-s', serie, 'logcat', '-b', 'main,system,events', '-v', 'threadtime', '-T', dernier || '1']);
    let reste = '';
    lecteur.stdout.on('data', (morceau) => {
        const l = (reste + morceau).split('\n');
        reste = l.pop();
        for (const ligne of l) {
            const t = QUAND.exec(ligne)?.[1];
            if (!t) continue;
            dernier = t;
            journal.push(ligne.trimEnd());
        }
    });
    lecteur.on('error', () => {});
    lecteur.on('close', () => !fini && setTimeout(enregistrer, 400));
}
/** L'heure écrite par le téléphone, en ms (son horloge murale lue comme de l'UTC). */
const ms = (t) => {
    const [, mois, jour, h, m, s, x] = /(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)[.:](\d{3})/.exec(t).map(Number);
    return Date.UTC(2026, mois - 1, jour, h, m, s, x);
};

adb('root');
await attendre(1500);
adb('wait-for-device');
const uid = /\b(?:userId|appId|uid)=(\d+)/.exec(adb('shell', 'dumpsys', 'package', 'aurora.app'))?.[1] ?? '?';
// L'écart des deux horloges : la plus courte de cinq demandes, prise à son milieu.
let ecart = 0;
let duree = Infinity;
for (let i = 0; i < 5; i++) {
    const avant = Date.now();
    const dit = /(\d\d-\d\d \d\d:\d\d:\d\d)\.(\d{3})/.exec(adb('shell', 'date "+%m-%d %H:%M:%S.%N"'));
    const apres = Date.now();
    if (!dit || apres - avant >= duree) continue;
    duree = apres - avant;
    ecart = ms(`${dit[1]}.${dit[2]}`) - (avant + apres) / 2;
}
console.log(`SEEN SON uid ${uid}, Android ${adb('shell', 'getprop', 'ro.build.version.sdk').trim()}, écart des horloges ${Math.round(ecart)} ms (à ${duree} ms près)`);
enregistrer();

const DUR = /AudioHardening.*aurora\.app/;
const durs = () =>
    adb('shell', 'dumpsys', 'audio')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => DUR.test(l) && /^\d\d-\d\d /.test(l));
const dejaVus = new Set(durs());

const DIT = /\b(wm_on_|wm_stop|wm_pause|wm_resume|wm_set_resumed|wm_finish|wm_destroy|am_kill|am_proc|am_uid|screen_|power_)|Force stopping|ActivityManager: Kill|AudioFocus|MediaSessionImpl|DecoderTest(?!.*\{)/;
for (const fichier of TOUR) {
    const pas = [];
    const enfant = spawn(process.execPath, [join(ici, fichier), serie], { env: { ...process.env, ANDROID_HOME: faux } });
    let reste = '';
    enfant.stdout.on('data', (morceau) => {
        const l = (reste + morceau).split('\n');
        reste = l.pop();
        for (const x of l) if (/^(PASS|SEEN|FAIL)/.test(x)) pas.push({ t: Date.now() + ecart, dit: x.slice(0, 60) });
    });
    let erreurs = '';
    enfant.stderr.on('data', (m) => (erreurs = (erreurs + m).slice(-1500)));
    const code = await new Promise((ok) => enfant.on('close', ok));
    await attendre(1500);
    const neufs = durs().filter((l) => !dejaVus.has(l));
    neufs.forEach((l) => dejaVus.add(l));
    const pleines = neufs.filter((l) => /level: full/.test(l));
    console.log(`PASS ${fichier} : code ${code}, ${neufs.length} ligne(s) du son, dont ${pleines.length} « full »`);
    if (code) console.log(`SEEN SON tombé : ${erreurs.replace(/\s+/g, ' ').slice(-400)}`);
    const envoyees = commandes();
    for (const l of neufs) {
        const quand = ms(l);
        const pleine = pleines.includes(l);
        const avant = pas.filter(({ t }) => t <= quand).at(-1);
        console.log(`SEEN SON ${pleine ? 'FULL' : 'partial'} ${l.slice(6, 18)} après « ${avant?.dit ?? 'le départ'} »`);
        const ici = envoyees.map(({ t, dit }) => ({ d: Math.round(t + ecart - quand), dit })).filter(({ d }) => d >= -5000 && d <= 500);
        for (const { d, dit } of ici.slice(pleine ? -7 : -2)) console.log(`SEEN c ${d} ms : ${dit.slice(0, 110)}`);
        if (!pleine) continue;
        const autour = journal.map((x) => ({ d: ms(x) - quand, x })).filter(({ d, x }) => d >= -3000 && d <= 600 && DIT.test(x));
        const choisies = [...autour.filter(({ d }) => d <= 0).slice(-6), ...autour.filter(({ d }) => d > 0).slice(0, 2)];
        for (const { d, x } of choisies) console.log(`SEEN j ${d} ms : ${x.slice(31, 170).replace(/\s+/g, ' ')}`);
    }
}
fini = true;
lecteur.kill();
process.exit(0);
