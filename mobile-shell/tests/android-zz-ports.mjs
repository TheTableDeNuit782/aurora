/** Takes up to 200 s.
 * LES PORTS DE L'APP TENUS PAR UNE CONNEXION D'ANDROID (la 2, 28 déc. 2026, 17:13 ; 5-ESSAI-TEL-ECRAN-ERREUR-PORT-PRIS-INSTABLE-F3) : une
 * connexion du téléphone vers cette machine, partie du port 43332 comme celle de Google le 28 déc. ; adb ne peut plus prendre ce port ;
 * la commande du relevé (aurora-mobile.mjs) la ferme, et adb le prend. Une sonde, jamais dans l'app.
 * La 1re (run 52330137312) ne tenait rien : « nc -p » ne vaut que pour écouter. Ici, c'est Android qui donne le port, comme à Google : le
 * seul de sa plage est 43332, et la réservation est ôtée le temps de l'ouvrir.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { setTimeout as attendre } from 'node:timers/promises';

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
const refuse = (dit) => /error/i.test(dit);
/** Les connexions ouvertes (01) qui partent de 43332 ; l'écoute d'adb (0A) n'en est pas une. */
const tenu = () =>
    adb('shell', 'cat /proc/net/tcp /proc/net/tcp6')
        .split('\n')
        .map((l) => l.trim().split(/\s+/))
        .filter(([, ici, , etat]) => /:A944$/i.test(ici ?? '') && etat === '01')
        .map(([, ici, la]) => `${ici} vers ${la}`);

let venues = [];
const serveur = createServer((s) => {
    venues.push(s.remotePort);
    s.on('error', () => {});
});
serveur.listen(0, '0.0.0.0');
await new Promise((ok) => serveur.on('listening', ok));
const { port } = serveur.address();
adb('root');
await attendre(1500);
adb('wait-for-device');
adb('reverse', '--remove-all');
const plage = adb('shell', `cat ${PLAGE}`).replace(/\s+/g, ' ');
const reserves = adb('shell', `cat ${RESERVES}`);
console.log(`SEEN avant : plage ${plage} ; réservés ${reserves || 'aucun'} ; qui : ${adb('shell', 'id -u')}`);

let prouve = 0;
for (const [sorte, vers] of [['-4', '10.0.2.2'], ['-6', '::ffff:10.0.2.2']]) {
    venues = [];
    const pose = adb('shell', `echo > ${RESERVES}; echo 43332 43332 > ${PLAGE}; cat ${PLAGE}`).replace(/\s+/g, ' ');
    const tuyau = spawn(outil, ['-s', serie, 'shell', `sleep 40 | toybox nc ${sorte} ${vers} ${port}`]);
    let mot = '';
    tuyau.stdout.on('data', (d) => (mot += d));
    tuyau.stderr.on('data', (d) => (mot += d));
    for (let i = 0; i < 50 && !tenu().length; i++) await attendre(200);
    adb('shell', `echo ${plage} > ${PLAGE}; echo '${reserves}' > ${RESERVES}`);
    const avant = tenu();
    const pris = prendre();
    console.log(`SEEN ${sorte} : plage ${pose} ; ${venues.length} connexion ; tenu par ${avant.join(', ') || 'personne'} ; adb : ${pris} ${mot.trim()}`);
    if (!refuse(pris)) adb('reverse', '--remove', 'tcp:43332');
    const ferme = adb('shell', FERMER);
    let rendu = prendre();
    for (let i = 0; i < 25 && refuse(rendu); i++) {
        await attendre(200);
        rendu = prendre();
    }
    const apres = tenu();
    console.log(`SEEN ${sorte}, après : ${ferme.replace(/\s+/g, ' ')} ; tenu par ${apres.join(', ') || 'personne'} ; adb : ${rendu}`);
    if (avant.length && refuse(pris) && !refuse(rendu) && !apres.length) prouve += 1;
    adb('reverse', '--remove-all');
    tuyau.kill();
    await attendre(1000);
}
console.log(`SEEN à la fin : plage ${adb('shell', `cat ${PLAGE}`).replace(/\s+/g, ' ')} ; réservés ${adb('shell', `cat ${RESERVES}`) || 'aucun'}`);
serveur.close();
console.log(prouve === 2 ? 'PASS le port tenu, refusé à adb, est rendu par la commande (2 sortes sur 2)' : `FAIL ${prouve} sorte(s) sur 2 : tenue, refusée à adb, puis rendue`);
process.exit(prouve === 2 ? 0 : 1);
