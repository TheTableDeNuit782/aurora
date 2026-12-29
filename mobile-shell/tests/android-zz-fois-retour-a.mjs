/** Takes up to 999 s. (zz-fois-retour-a)
 * UN ESSAI DU TÉLÉPHONE JOUÉ PLUSIEURS FOIS À LA SUITE (la 2, 29 déc. 2026, 06:58 ; d'après mobile-2812/rejeu-41/sonde-fois.mjs) : la correction d'un essai instable
 * se prouve par vingt passages (CLAUDE.md, C618 B), ici sur deux téléphones simulés. L'écran est redressé et l'app fermée entre deux : le 28 déc., un essai
 * d'avant avait laissé le téléphone couché (run 52364193089). Une sonde, jamais dans l'app.
 */
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ESSAI = 'back';
const FOIS = Number('5');
const serie = process.argv[2];
const essai = join(dirname(fileURLToPath(import.meta.url)), `android-${ESSAI}.mjs`);
const adb = join(process.env.ANDROID_HOME, 'platform-tools/adb');
const tel = (...a) => spawnSync(adb, ['-s', serie, 'shell', ...a], { encoding: 'utf8', timeout: 20000 });
const debut = Date.now();
const secondes = () => Math.round((Date.now() - debut) / 1000);
const temps = [];
let joues = 0;
let verts = 0;
while (joues < FOIS && secondes() < 900) {
    // 29 déc. 2026, 08:26 : l'app comme neuve. Ce qu'elle ne propose qu'une fois par installation (la fenêtre du cadenas, « Pas maintenant ») ne revenait plus au 2e
    // passage, et l'essai « back » l'attendait : 0 vert sur 5 sur les deux téléphones, alors qu'il est juste seul (run 52464659585).
    tel('pm', 'clear', 'aurora.app');
    tel('settings', 'put', 'system', 'user_rotation', '0');
    tel('settings', 'put', 'system', 'accelerometer_rotation', '1');
    tel('input', 'keyevent', 'KEYCODE_HOME');
    const t = Date.now();
    const r = spawnSync(process.execPath, [essai, serie], { encoding: 'utf8', timeout: 240000 });
    joues += 1;
    temps.push(Math.round((Date.now() - t) / 1000));
    if (r.status === 0) {
        verts += 1;
        continue;
    }
    const tout = `${r.stdout ?? ''}${r.stderr ?? ''}`;
    const dit = /^FAIL[^\n]*/m.exec(tout)?.[0] ?? /AssertionError[^\n]*/.exec(tout)?.[0] ?? tout.trim().slice(-300);
    console.log(`FAIL ${ESSAI}, n° ${joues} (à ${secondes()} s, code ${r.status}) : ${dit.slice(0, 400)}`);
    if (/device '[^']*' not found/.test(tout)) break;
}
const juste = verts === FOIS && joues === FOIS;
console.log(`${juste ? 'PASS' : 'FAIL'} VINGT ${ESSAI} : ${verts} verts sur ${joues} (${FOIS} voulus), en ${secondes()} s ; chacun : ${temps.join(', ')} s`);
process.exit(juste ? 0 : 1);
