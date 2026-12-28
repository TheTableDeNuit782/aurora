/** Takes up to 999 s.
 * L'ESSAI DE L'ÉCRAN JOUÉ VINGT FOIS (la 2, 28 déc. 2026, 17:40) : tombé deux fois sur Android 16 au clavier (runs 52311737505 et 52331279322),
 * Au run 52339703132, le téléphone simulé d'Android 16 a disparu avant ou pendant le 1er passage (« device not found ») : elle s'arrête alors et dit la fin
 * du journal de l'émulateur. Android 17 : 20 verts sur 20.
 * corrigé : le champ se retouche si rien ne vient. Dit à quelle touche le clavier est venu, chaque fois. Une sonde, jamais dans l'app.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const serie = process.argv[2];
const essai = join(dirname(fileURLToPath(import.meta.url)), 'android-screen.mjs');
const adb = join(process.env.ANDROID_HOME, 'platform-tools/adb');
const debut = Date.now();
const venus = new Map();
let joues = 0;
let verts = 0;
while (joues < 20 && Date.now() - debut < 900_000) {
    spawnSync(adb, ['-s', serie, 'shell', 'am', 'force-stop', 'aurora.app'], { timeout: 20000 });
    const r = spawnSync(process.execPath, [essai, serie], { encoding: 'utf8', timeout: 90000 });
    joues += 1;
    const tout = `${r.stdout ?? ''}${r.stderr ?? ''}`;
    if (r.status === 0) verts += 1;
    else console.log(`SEEN n° ${joues} TOMBÉ : ${(/AssertionError[^\n]*/.exec(tout)?.[0] ?? tout.trim().slice(-300)).slice(0, 300)}`);
    if (/device '[^']*' not found/.test(tout)) {
        let fin = 'journal illisible';
        try {
            fin = readFileSync(join(process.env.GITHUB_WORKSPACE ?? '.', 'emulateur.txt'), 'utf8').trim().slice(-1500);
        } catch {}
        const vit = spawnSync('pgrep', ['-fa', 'qemu-system|emulator64'], { encoding: 'utf8' }).stdout.trim().slice(0, 300);
        console.log(`FAIL le téléphone simulé a disparu au n° ${joues}, à ${Math.round((Date.now() - debut) / 1000)} s ; ses processus : ${vit || 'aucun'} ; la fin de son journal :\n${fin}`);
        process.exit(1);
    }
    const dit = /SEEN the keyboard over the page: (.*)/.exec(tout)?.[1] ?? 'pas arrivé au clavier';
    venus.set(dit, [...(venus.get(dit) ?? []), joues]);
}
for (const [dit, quand] of venus) console.log(`SEEN le clavier, ${quand.length} fois (n° ${quand.join(', ')}) : ${dit}`);
const juste = verts === joues && joues >= 18;
console.log(`${juste ? 'PASS' : 'FAIL'} l'essai de l'écran : ${verts} verts sur ${joues}, en ${Math.round((Date.now() - debut) / 1000)} s`);
process.exit(juste ? 0 : 1);
