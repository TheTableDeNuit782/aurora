/** Takes up to 200 s.
 * LES PORTS DE L'APP TENUS PAR UNE CONNEXION D'ANDROID (la 2, 28 déc. 2026, 16:50 ; 5-ESSAI-TEL-ECRAN-ERREUR-PORT-PRIS-INSTABLE-F3) : une
 * connexion du téléphone vers cette machine, partie du port 43332 comme celle de Google le 28 déc. ; adb ne peut plus prendre ce port ;
 * la commande du relevé (aurora-mobile.mjs) la ferme, et adb le prend. Une sonde, jamais dans l'app.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as attendre } from 'node:timers/promises';

const FERMER = "ss -K -t 'sport >= :43330 and sport <= :43334'";
const serie = process.argv[2];
const outil = join(process.env.ANDROID_HOME, 'platform-tools/adb');
const adb = (...a) => {
    const r = spawnSync(outil, ['-s', serie, ...a], { encoding: 'utf8', timeout: 40000 });
    return `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
};
const prendre = () => adb('reverse', 'tcp:43332', 'tcp:9');
const refuse = (dit) => /error/i.test(dit);
const tenu = () => adb('shell', "cat /proc/net/tcp /proc/net/tcp6 | grep -i ':a944 '").replace(/\s+/g, ' ');

let venues = 0;
const serveur = createServer((s) => {
    venues += 1;
    s.on('error', () => {});
});
serveur.listen(0, '0.0.0.0');
await new Promise((ok) => serveur.on('listening', ok));
const { port } = serveur.address();
adb('root');
await attendre(1500);
adb('wait-for-device');
adb('reverse', '--remove-all');

let prouve = 0;
for (const [sorte, vers] of [['-4', '10.0.2.2'], ['-6', '::ffff:10.0.2.2']]) {
    const avant = venues;
    const tuyau = spawn(outil, ['-s', serie, 'shell', `sleep 40 | toybox nc ${sorte} -p 43332 ${vers} ${port}`]);
    let mot = '';
    tuyau.stdout.on('data', (d) => (mot += d));
    tuyau.stderr.on('data', (d) => (mot += d));
    for (let i = 0; i < 50 && venues === avant; i++) await attendre(200);
    const pris = prendre();
    console.log(`SEEN ${sorte} : ${venues - avant} connexion ; tenu par ${tenu() || 'personne'} ; adb : ${pris} ${mot.trim()}`);
    if (!refuse(pris)) adb('reverse', '--remove', 'tcp:43332');
    const ferme = adb('shell', FERMER);
    let rendu = prendre();
    for (let i = 0; i < 25 && refuse(rendu); i++) {
        await attendre(200);
        rendu = prendre();
    }
    console.log(`SEEN ${sorte}, après : ${ferme.replace(/\s+/g, ' ')} ; tenu par ${tenu() || 'personne'} ; adb : ${rendu}`);
    if (venues > avant && refuse(pris) && !refuse(rendu)) prouve += 1;
    adb('reverse', '--remove-all');
    tuyau.kill();
    await attendre(1000);
}
serveur.close();
console.log(prouve ? `PASS le port tenu, refusé à adb, est rendu par la commande (${prouve} sorte(s) sur 2)` : 'FAIL aucune connexion tenue puis rendue');
process.exit(prouve ? 0 : 1);
