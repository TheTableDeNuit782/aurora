/** Takes up to 900 s.
 * L'ALERTE DU SON D'ANDROID 16 (la 2, 28 déc. 2026, 15:12) — joue d'autres essais du téléphone l'un après l'autre, le journal du téléphone
 * enregistré à côté, et dit pour chaque ligne « AudioHardening » de l'app : quel essai, après quel pas, et ce qu'Android faisait à cet instant.
 * Posé par photo-son.cjs dans une photo pour GitHub, jamais dans l'app. Ses lignes commencent par SEEN ou PASS : le relevé ne garde qu'elles.
 */
import { execFileSync, spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { setTimeout as attendre } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const TOUR = ["joue-decodertest.mjs","joue-decodertest.mjs","joue-decodertest.mjs","joue-media-buttons.mjs"];
const serie = process.argv[2];
const outil = join(process.env.ANDROID_HOME, 'platform-tools/adb');
const ici = dirname(fileURLToPath(import.meta.url));
const adb = (...args) => {
    try {
        return execFileSync(outil, ['-s', serie, ...args], { encoding: 'utf8', maxBuffer: 1 << 27, timeout: 40000 });
    } catch (e) {
        return String(e.stdout ?? '');
    }
};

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
const ms = (t) => {
    const [, mois, jour, h, m, s, x] = /(\d\d)-(\d\d) (\d\d):(\d\d):(\d\d)[.:](\d{3})/.exec(t).map(Number);
    return Date.UTC(2026, mois - 1, jour, h, m, s, x);
};

adb('root');
await attendre(1500);
adb('wait-for-device');
const uid = /\b(?:userId|appId|uid)=(\d+)/.exec(adb('shell', 'dumpsys', 'package', 'aurora.app'))?.[1] ?? '?';
console.log(`SEEN SON uid ${uid}, Android ${adb('shell', 'getprop', 'ro.build.version.sdk').trim()}, ${adb('shell', 'getprop', 'ro.build.version.incremental').trim()}`);
enregistrer();

const DUR = /AudioHardening.*aurora\.app/;
const durs = () =>
    adb('shell', 'dumpsys', 'audio')
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => DUR.test(l) && /^\d\d-\d\d /.test(l));
const dejaVus = new Set(durs());
console.log(`SEEN SON avant de commencer : ${dejaVus.size}`);

const DIT = /\b(wm_|am_|screen_|power_)|ExoPlayerImpl|AS\.AudioService|AudioTrack|MediaSessionImpl|MediaButtons|DecoderTest|AudioFocus|setFocus|ActivityManager: (Force|Kill)/;
for (const fichier of TOUR) {
    const pas = [];
    const enfant = spawn(process.execPath, [join(ici, fichier), serie], { env: process.env });
    let reste = '';
    enfant.stdout.on('data', (morceau) => {
        const l = (reste + morceau).split('\n');
        reste = l.pop();
        for (const x of l) if (/^(PASS|SEEN|FAIL)/.test(x)) pas.push({ t: dernier, dit: x.slice(0, 70) });
    });
    let erreurs = '';
    enfant.stderr.on('data', (m) => (erreurs = (erreurs + m).slice(-1500)));
    const depart = dernier;
    const code = await new Promise((ok) => enfant.on('close', ok));
    await attendre(1500);
    const neufs = durs().filter((l) => !dejaVus.has(l));
    neufs.forEach((l) => dejaVus.add(l));
    console.log(`PASS ${fichier} : code ${code}, de ${depart} à ${dernier}, ${neufs.length} ligne(s) du son`);
    if (code) console.log(`SEEN SON tombé : ${erreurs.replace(/\s+/g, ' ').slice(-500)}`);
    for (const l of neufs.slice(0, 4)) {
        const quand = ms(l);
        console.log(`SEEN SON ${fichier} : ${l.slice(0, 170)}`);
        const avant = pas.filter(({ t }) => t && ms(t) <= quand).at(-1);
        const apres = pas.find(({ t }) => t && ms(t) > quand);
        console.log(`SEEN SON entre « ${avant ? `${avant.t.slice(6)} ${avant.dit}` : 'le départ'} » et « ${apres ? `${apres.t.slice(6)} ${apres.dit}` : 'la fin'} »`);
        const autour = journal.filter((x) => {
            const d = ms(x) - quand;
            return d >= -2500 && d <= 1200 && DIT.test(x) && !/DecoderTest.*\{/.test(x);
        });
        for (const x of autour.slice(-22)) console.log(`SEEN j ${x.slice(6, 170).replace(/\s+/g, ' ')}`);
        // l'historique qu'Android tient de l'état de l'app et de ses droits (AppOpsUidStateTracker)
        const etats = adb('shell', 'dumpsys', 'appops', '--uid-state-changes')
            .split('\n')
            .map((x) => x.trim())
            .filter((x) => x.includes(uid) || x.includes(`u0a${Number(uid) - 10000}`));
        console.log(`SEEN SON états d'Android, ${etats.length} ligne(s)`);
        const proches = etats.filter((x) => {
            const t = /\d\d-\d\d \d\d:\d\d:\d\d[.:]\d{3}/.exec(x)?.[0];
            return t && Math.abs(ms(t) - quand) <= 4000;
        });
        for (const x of (proches.length ? proches.slice(-14) : etats.slice(-6))) console.log(`SEEN e ${x.replace(/\s+/g, ' ').slice(0, 170)}`);
    }
}
fini = true;
lecteur.kill();
process.exit(0);
