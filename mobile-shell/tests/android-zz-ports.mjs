/** Takes up to 200 s.
 * LES PORTS DE L'APP TENUS PAR UNE CONNEXION D'ANDROID (la 2, 28 déc. 2026, 17:30 ; 5-ESSAI-TEL-ECRAN-ERREUR-PORT-PRIS-INSTABLE-F3) : une
 * connexion du téléphone vers cette machine, partie du port 43332 comme celle de Google le 28 déc. ; adb ne peut plus prendre ce port ;
 * la commande du relevé (aurora-mobile.mjs) la ferme, et adb le prend. Une sonde, jamais dans l'app.
 * La 1re (run 52330137312) ne tenait rien : « nc -p » ne vaut que pour écouter. La 2e (run 52334464404) tenait le port, la commande le
 * fermait bien, mais adb le prenait quand même. Celle-ci compare deux clients : « nc » (le témoin, celui de la 2e) et « curl », et dit où
 * adb écoute. C'est Android qui donne le port, comme à Google : le seul de sa plage est 43332, la réservation ôtée le temps de l'ouvrir.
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
/** Ce qui part du port 43332 ou y écoute : 01 une connexion ouverte, 0A une écoute. */
const lignes = (voulu) =>
    adb('shell', 'cat /proc/net/tcp /proc/net/tcp6')
        .split('\n')
        .map((l) => l.trim().split(/\s+/))
        .filter(([, ici, , etat]) => /:A944$/i.test(ici ?? '') && etat === voulu)
        .map(([, ici, la]) => `${ici} vers ${la}`);
const tenu = () => lignes('01');

const serveur = createServer((s) => s.on('error', () => {}));
serveur.listen(0, '0.0.0.0');
await new Promise((ok) => serveur.on('listening', ok));
const { port } = serveur.address();
adb('root');
await attendre(1500);
adb('wait-for-device');
adb('reverse', '--remove-all');
const plage = adb('shell', `cat ${PLAGE}`).replace(/\s+/g, ' ');
const reserves = adb('shell', `cat ${RESERVES}`);
console.log(`SEEN avant : plage ${plage} ; réservés ${reserves || 'aucun'} ; qui : ${adb('shell', 'id -u')} ; ${adb('shell', 'command -v curl') || 'curl absent'} ; noyau ${adb('shell', 'uname -r')}`);

const CLIENTS = [
    ['nc, IPv4', `sleep 40 | toybox nc -4 10.0.2.2 ${port}`, false],
    ['curl, IPv4', `curl -s -m 40 http://10.0.2.2:${port}/`, true],
    ['curl, IPv6', `curl -s -g -m 40 'http://[::ffff:10.0.2.2]:${port}/'`, true],
];
let prouve = 0;
for (const [nom, commande, compte] of CLIENTS) {
    const pose = adb('shell', `echo > ${RESERVES}; echo 43332 43332 > ${PLAGE}; cat ${PLAGE}`).replace(/\s+/g, ' ');
    const tuyau = spawn(outil, ['-s', serie, 'shell', commande]);
    let mot = '';
    tuyau.stdout.on('data', (d) => (mot += d));
    tuyau.stderr.on('data', (d) => (mot += d));
    for (let i = 0; i < 50 && !tenu().length; i++) await attendre(200);
    adb('shell', `echo ${plage} > ${PLAGE}; echo '${reserves}' > ${RESERVES}`);
    const avant = tenu();
    const pris = prendre();
    const ecoute = lignes('0A');
    console.log(`SEEN ${nom} : plage ${pose} ; tenu par ${avant.join(', ') || 'personne'} ; adb : ${pris} ; il écoute sur ${ecoute.join(', ') || 'rien'} ${mot.trim()}`);
    if (!refuse(pris)) adb('reverse', '--remove', 'tcp:43332');
    const ferme = adb('shell', FERMER);
    let rendu = prendre();
    for (let i = 0; i < 25 && refuse(rendu); i++) {
        await attendre(200);
        rendu = prendre();
    }
    const apres = tenu();
    console.log(`SEEN ${nom}, après : ${ferme.replace(/\s+/g, ' ')} ; tenu par ${apres.join(', ') || 'personne'} ; adb : ${rendu} ; il écoute sur ${lignes('0A').join(', ') || 'rien'}`);
    if (compte && avant.length && refuse(pris) && !refuse(rendu) && !apres.length) prouve += 1;
    adb('reverse', '--remove-all');
    tuyau.kill();
    await attendre(1000);
}
console.log(`SEEN à la fin : plage ${adb('shell', `cat ${PLAGE}`).replace(/\s+/g, ' ')} ; réservés ${adb('shell', `cat ${RESERVES}`) || 'aucun'}`);
serveur.close();
console.log(prouve === 2 ? 'PASS le port tenu, refusé à adb, est rendu par la commande (2 sortes sur 2)' : `FAIL ${prouve} sorte(s) sur 2 : tenue, refusée à adb, puis rendue`);
process.exit(prouve === 2 ? 0 : 1);
