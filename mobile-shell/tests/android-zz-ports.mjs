/** Takes up to 200 s.
 * LES PORTS DE L'APP TENUS PAR UNE CONNEXION D'ANDROID (la 2, 28 déc. 2026, 17:55 ; 5-ESSAI-TEL-ECRAN-ERREUR-PORT-PRIS-INSTABLE-F3) : une
 * connexion du téléphone vers cette machine, partie du port 43332 comme celle de Google le 28 déc. ; adb ne peut plus prendre ce port ;
 * la commande du relevé (aurora-mobile.mjs) la ferme, et adb le prend. Une sonde, jamais dans l'app.
 * La 1re (run 52330137312) ne tenait rien. La 2e (run 52334464404) et la 3e (run 52339494348) tenaient le port par « nc », mais adb le prenait
 * quand même, et « curl » n'existe pas sur ces téléphones. Celle-ci prend deux vrais clients : la page de l'app (le moteur Chrome) et son
 * serveur (Java, comme les services de Google). C'est Android qui donne le port : le seul de sa plage est 43332, la réservation ôtée le
 * temps de l'ouvrir.
 */
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as attendre } from 'node:timers/promises';
import { _android } from '@playwright/test';

const FERMER = "ss -K -t 'sport >= :43330 and sport <= :43334'";
const PLAGE = '/proc/sys/net/ipv4/ip_local_port_range';
const RESERVES = '/proc/sys/net/ipv4/ip_local_reserved_ports';
const serie = process.argv[2];
const outil = join(process.env.ANDROID_HOME, 'platform-tools/adb');
const adb = (...a) => {
    const r = spawnSync(outil, ['-s', serie, ...a], { encoding: 'utf8', timeout: 40000 });
    return `${r.stdout ?? ''}${r.stderr ?? ''}`.trim();
};
const prendre = () => adb('reverse', 'tcp:43332', 'tcp:9');
const refuse = (dit) => /Address already in use/i.test(dit);
/** Les connexions ouvertes qui partent du port 43332, et à quel compte d'Android elles sont. */
const tenu = () =>
    adb('shell', 'cat /proc/net/tcp /proc/net/tcp6')
        .split('\n')
        .map((l) => l.trim().split(/\s+/))
        .filter(([, ici, , etat]) => /:A944$/i.test(ici ?? '') && etat === '01')
        .map(([, ici, la, , , , , uid]) => `${ici} vers ${la} (compte ${uid})`);

// Il prend la connexion et ne répond jamais : elle reste ouverte.
let recues = 0;
const serveur = createServer((s) => {
    recues += 1;
    s.on('error', () => {});
});
serveur.listen(0, '0.0.0.0');
await new Promise((ok) => serveur.on('listening', ok));
const { port } = serveur.address();
const versMoi = new RegExp(`:${port.toString(16).padStart(4, '0')} `, 'i');
adb('root');
await attendre(1500);
adb('wait-for-device');
adb('reverse', '--remove-all');
const plage = adb('shell', `cat ${PLAGE}`).replace(/\s+/g, ' ');
const reserves = adb('shell', `cat ${RESERVES}`);
console.log(`SEEN avant : plage ${plage} ; réservés ${reserves || 'aucun'} ; qui : ${adb('shell', 'id -u')} ; noyau ${adb('shell', 'uname -r')}`);

adb('shell', 'am', 'start', '-W', '-n', 'aurora.app/fr.aurora.telephone.ui.MainActivity');
const telephone = (await _android.devices({ omitDriverInstall: true })).find((d) => d.serial() === serie);
const page = await (await telephone.webView({ pkg: 'aurora.app' })).page();
await page.waitForFunction(() => window.AuroraPhone && !document.getElementById('initial-splash'));
console.log(`SEEN l'app ouverte sur ${new URL(page.url()).host}`);

const CLIENTS = [
    ['la page (Chrome)', (url) => void fetch(url, { mode: 'no-cors' }).catch(() => {})],
    ['le serveur de l’app (Java)', (url) => void fetch(window.AuroraPhone.film(url, 'vorbis')).catch(() => {})],
];
let prouve = 0;
try {
    for (const [nom, ouvrir] of CLIENTS) {
        const deja = recues;
        adb('shell', `echo > ${RESERVES}; echo 43332 43332 > ${PLAGE}`);
        await page.evaluate(ouvrir, `http://10.0.2.2:${port}/film.mkv`);
        for (let i = 0; i < 50 && !tenu().some((l) => versMoi.test(l)); i++) await attendre(200);
        adb('shell', `echo ${plage} > ${PLAGE}; echo '${reserves}' > ${RESERVES}`);
        const avant = tenu();
        const pris = prendre();
        console.log(`SEEN ${nom} : ${recues - deja} reçue(s) ici ; tenu par ${avant.join(', ') || 'personne'} ; adb : ${pris}`);
        if (!refuse(pris)) adb('reverse', '--remove', 'tcp:43332');
        const ferme = adb('shell', FERMER);
        let rendu = prendre();
        let essais = 1;
        for (; essais < 25 && refuse(rendu); essais++) {
            await attendre(200);
            rendu = prendre();
        }
        const apres = tenu();
        console.log(`SEEN ${nom}, après : ${ferme.replace(/\s+/g, ' ')} ; tenu par ${apres.join(', ') || 'personne'} ; adb, à l'essai ${essais} : ${rendu}`);
        if (avant.some((l) => versMoi.test(l)) && refuse(pris) && rendu === '43332' && !apres.length) prouve += 1;
        adb('reverse', '--remove-all');
        await attendre(1000);
    }
} finally {
    adb('shell', `echo ${plage} > ${PLAGE}; echo '${reserves}' > ${RESERVES}`);
}
console.log(`SEEN à la fin : plage ${adb('shell', `cat ${PLAGE}`).replace(/\s+/g, ' ')} ; réservés ${adb('shell', `cat ${RESERVES}`) || 'aucun'}`);
serveur.close();
console.log(prouve === 2 ? 'PASS le port tenu, refusé à adb, est rendu par la commande (2 sortes sur 2)' : `FAIL ${prouve} sorte(s) sur 2 : tenue, refusée à adb, puis rendue`);
process.exit(prouve === 2 ? 0 : 1);
