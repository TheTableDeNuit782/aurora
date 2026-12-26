import { closeElectronApp, expect, test } from './electron-test-fixtures';
import {
    changer,
    ecrire,
    IDLE,
    milieu,
    pause,
    preparer,
    type Releve,
} from './f5-mesures.support';

// UNE MESURE JETABLE, jamais commitée (la 5, 26 déc. 2026) : changer de chaîne,
// sa liste demandée de plus en plus tôt avant le clic.
const AVANCES = [80, 180, 300, 600];
const LISTES = [150, 218];
const CHAUFFE = 1;
const CHACUN = 9;
const IMAGE = "L'IMAGE EST LÀ (la mesure de l'exe)";
const fin = (r: Releve) => r.marques[IMAGE] ?? 0;

test("@electron @aurora changer de chaîne, sa liste demandée avant le clic (la 5, une mesure)", async ({
    dataDir,
    request,
}) => {
    test.setTimeout(900_000);
    const { app, page, serveur } = await preparer(dataDir, request);
    const mesures: string[] = [];
    const details: string[] = [];
    try {
        for (const liste of LISTES) {
            serveur.etat.liste = liste;
            const par: Releve[][] = AVANCES.map(() => []);
            for (let i = 0; i < CHAUFFE + CHACUN; i++)
                for (let k = 0; k < AVANCES.length; k++) {
                    const v = (k + i) % AVANCES.length;
                    const appui = AVANCES[v];
                    await pause(1800);
                    serveur.etat.traces = [];
                    const { origine, ...r } = await page.evaluate(changer, {
                        cible: IDLE,
                        appui,
                    });
                    for (const { quoi, a } of serveur.etat.traces)
                        if (a >= origine - appui - 5 && !(quoi in r.marques))
                            r.marques[quoi] = a - origine;
                    if (i >= CHAUFFE) par[v].push(r);
                }
            const l = (v: number, nom: string) =>
                par[v].flatMap(({ marques }) =>
                    nom in marques ? [marques[nom]] : []
                );
            const noms = [
                ...new Set(
                    par.flat().flatMap(({ marques }) => Object.keys(marques))
                ),
            ]
                .filter((nom) => l(0, nom).length > 5)
                .sort((a, b) => milieu(l(0, a)) - milieu(l(0, b)));
            const dire = (ms: number[]) =>
                (ms.length
                    ? `${milieu(ms).toFixed(0).padStart(5)} (${Math.min(...ms).toFixed(0)} à ${Math.max(...ms).toFixed(0)})`
                    : '    -'
                ).padEnd(22);
            mesures.push(
                `=== LA LISTE EN ${liste} ms (${par[0].length} changements chacun, ms après le clic : milieu, le plus court, le plus long ; la liste demandée ${AVANCES.join(' | ')} ms avant le clic)`,
                ...noms.map(
                    (nom) =>
                        `${AVANCES.map((_, v) => dire(l(v, nom))).join(' ')} ${nom}`
                )
            );
            par.forEach((tous, v) =>
                details.push(
                    `=== liste ${liste}, demandée ${AVANCES[v]} ms avant : l'image de chaque changement : ${tous.map((r) => fin(r).toFixed(0)).join(', ')}`
                )
            );
        }
        expect(mesures.length).toBeGreaterThan(20);
    } finally {
        console.log([...mesures, ...details].join('\n'));
        await ecrire(test.info().outputPath('mesures.png'), mesures);
        await ecrire(test.info().outputPath('details.png'), details);
        await closeElectronApp(app);
        serveur.fermer();
    }
});
