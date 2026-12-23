import type { Cas, Rendu } from '../../web-e2e/src/sonde-160.commun';
import {
    filmDeLaSonde,
    jouerLeCas,
    planche,
} from '../../web-e2e/src/sonde-160.commun';
import {
    closeElectronApp,
    launchElectronApp,
    test,
} from './electron-test-fixtures';

// SONDE, jamais commitée (idée n° 160) : voir `sonde-160.commun.ts`. Le moteur
// est celui de l'app ; la page, sa session et sa fenêtre sont à la sonde : les
// gardes de l'app (`media-redemand-gate.ts`) ne voient pas ses demandes.

// L'un après l'autre : une fenêtre couverte par une autre est « cachée ».
const CAS: Cas[] = [
    { nom: '1. Fenêtre, rien n’est fait' },
    { nom: '2. Fenêtre, petit par l’échelle', petit: 'echelle' },
    { nom: '3. Plein écran, petit par l’échelle', petit: 'echelle', pleinEcran: true },
];

test('SONDE 160 : un film en pause rendu petit un instant, dans le moteur de l’app', async ({
    dataDir,
}, testInfo) => {
    test.setTimeout(480_000);
    const film = filmDeLaSonde();
    const app = await launchElectronApp(dataDir);
    try {
        const ouvrir = async () => {
            const [page] = await Promise.all([
                app.electronApp.waitForEvent('window'),
                app.electronApp.evaluate(({ BrowserWindow }) => {
                    const fenetre = new BrowserWindow({
                        width: 1280,
                        height: 760,
                        webPreferences: { partition: 'sonde-160' },
                    });
                    void fenetre.loadURL('about:blank');
                }),
            ]);
            return page;
        };
        const rendus: Rendu[] = [];
        for (const cas of CAS) {
            const page = await ouvrir();
            rendus.push(await jouerLeCas(page, film, cas));
            await page.close();
        }
        const page = await ouvrir();
        await planche(
            page,
            rendus,
            testInfo.outputPath('sonde160-electron.png')
        );
        await page.close();
    } finally {
        await closeElectronApp(app);
    }
});
