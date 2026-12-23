import { test } from './fixtures';
import type { Cas } from './sonde-160.commun';
import { filmDeLaSonde, jouerLeCas, planche } from './sonde-160.commun';

// SONDE, jamais commitée (idée n° 160) : voir `sonde-160.commun.ts`.

const GRAND = { width: 1280, height: 720 };
const DEBOUT = { width: 390, height: 844 };

const CAS: (Cas & { ecran: typeof GRAND })[] = [
    { nom: '1. Plein cadre, rien n’est fait', ecran: GRAND },
    { nom: '2. Plein cadre, petit par l’échelle', ecran: GRAND, petit: 'echelle' },
    { nom: '3. Plein cadre, petit par la découpe', ecran: GRAND, petit: 'decoupe' },
    { nom: '4. Plein écran, petit par l’échelle', ecran: GRAND, petit: 'echelle', pleinEcran: true },
    { nom: '5. Plein écran, rien n’est fait', ecran: GRAND, pleinEcran: true },
    { nom: '6. Petit dès la pause', ecran: GRAND, petit: 'echelle', apres: 1 },
    { nom: '7. Un saut une fois endormi', ecran: GRAND, petit: 'echelle', saut: true },
    { nom: '8. Téléphone debout, rien n’est fait', ecran: DEBOUT },
];

test('SONDE 160 : un film en pause rendu petit un instant, sa connexion et son image', async ({
    browser,
}, testInfo) => {
    test.setTimeout(300_000);
    const film = filmDeLaSonde();
    const rendus = await Promise.all(
        CAS.map(async ({ ecran, ...cas }) => {
            const contexte = await browser.newContext({ viewport: ecran });
            try {
                return await jouerLeCas(await contexte.newPage(), film, cas);
            } finally {
                await contexte.close();
            }
        })
    );
    const contexte = await browser.newContext({
        viewport: { width: 1600, height: 900 },
    });
    await planche(
        await contexte.newPage(),
        rendus,
        testInfo.outputPath('sonde160-web.png')
    );
    await contexte.close();
});
