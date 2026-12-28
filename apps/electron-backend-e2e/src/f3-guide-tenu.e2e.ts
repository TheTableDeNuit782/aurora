import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { closeElectronApp, expect, test } from './electron-test-fixtures';
import {
    ecrire,
    fermerLeGuide,
    gesteDuGuide,
    GUIDE,
    milieu,
    pause,
    preparer,
} from './f5-mesures.support';

// UNE MESURE JETABLE, jamais commitée (la 3, 28 déc. 2026) : la 1re ouverture
// du Guide TV d'un lancement, pendant qu'une chaîne joue, trois côtés à tour
// de rôle : construit au clic (le témoin) ; construit d'avance à une taille
// estimée (jamais ouvert) ; construit d'avance à sa taille, retenue.
const TOURS = 6;
const COTES = ['temoin', 'estimee', 'retenue'] as const;
type Cote = (typeof COTES)[number];
const TITRES: Record<Cote, string> = {
    temoin: 'construit au clic',
    estimee: 'd’avance, taille estimée',
    retenue: 'd’avance, taille retenue',
};
const MARQUES = {
    'le clic est traité': 'page : le clic est traité',
    "1res lignes à l'écran": "guide : 1res lignes À L'ÉCRAN",
    "1res émissions à l'écran": "guide : 1res émissions À L'ÉCRAN",
    'tout affiché': "guide : TOUT AFFICHÉ (l'écran ne change plus)",
};
type Ligne = Record<string, number>;

/** Dans la page : ce que la construction a coûté pendant que la chaîne joue. */
function construction() {
    const r = globalThis as unknown as Partial<Record<string, number>>;
    return {
        bati: !!r['__f3Bati'],
        guides: document.querySelectorAll('app-epg-guide').length,
        pire: r['__f3Pire'] ?? -1,
        perdues: r['__f3Perdues'] ?? -1,
        fenetre: `${innerWidth} ${innerHeight}`,
    };
}
const tailleRetenue = (page: Page) =>
    page.evaluate(() => localStorage.getItem('epg-guide:size'));

test('@electron @aurora le Guide TV construit avant sa 1re ouverture (la 3, une mesure)', async ({
    dataDir,
    request,
}) => {
    test.setTimeout(1_700_000);
    const tours: Record<Cote, Ligne[]> = {
        temoin: [],
        estimee: [],
        retenue: [],
    };
    const lignes: string[] = [];
    let taille: string | null = null;

    /** Un lancement : le Guide ouvert deux fois. */
    async function lancer(cote: Cote, dossier: string): Promise<Ligne> {
        mkdirSync(dossier, { recursive: true });
        const { app, page, serveur } = await preparer(dossier, request, {
            temoin: cote === 'temoin',
            taille: cote === 'retenue' ? taille : null,
        });
        try {
            await pause(3000);
            const fait = await page.evaluate(construction);
            expect(fait).toMatchObject({ bati: cote !== 'temoin', guides: 0 });
            const ligne: Ligne = {
                'construction : la plus longue image': fait.pire,
                'construction : images vidéo perdues': fait.perdues,
            };
            for (const fois of ['1re', '2e']) {
                const vu = await page.evaluate(gesteDuGuide, {
                    sur: GUIDE,
                    duree: 900,
                });
                for (const [nom, marque] of Object.entries(MARQUES))
                    ligne[`${fois} fois : ${nom}`] = vu.marques[marque] ?? -1;
                ligne[`${fois} fois : la plus longue image`] = Math.max(
                    ...vu.images
                );
                if (fois === '1re' && lignes.length < 3)
                    lignes.push(
                        `${TITRES[cote]}, fenêtre ${fait.fenetre}, 1re ouverture (ms : lignes / émissions [à l'écran]) : ${vu.remplissage.join(' | ')}`
                    );
                await fermerLeGuide(page);
            }
            const fermee = await tailleRetenue(page);
            // La taille retenue est la vraie, ou ce côté ne prouve rien.
            if (cote === 'retenue') expect(fermee).toBe(taille);
            taille = fermee;
            expect(taille).toMatch(/^\d+ \d+ \d+ \d+$/u);
            return ligne;
        } finally {
            await closeElectronApp(app);
            serveur.fermer();
        }
    }

    try {
        // Un lancement pour rien : la machine se chauffe, et dit la taille.
        await lancer('temoin', join(dataDir, 'pour-rien'));
        lignes.length = 0;
        for (let i = 0; i < TOURS * COTES.length; i++) {
            const tour = Math.floor(i / COTES.length);
            const cote = COTES[(i + tour) % COTES.length];
            tours[cote].push(await lancer(cote, join(dataDir, `lancement-${i}`)));
        }
        expect(tours.retenue).toHaveLength(TOURS);
    } finally {
        const dire = (l: Ligne[], quoi: string) => {
            const ms = l.map((t) => t[quoi]);
            return ms.length
                ? `${milieu(ms).toFixed(1)} (${Math.min(...ms).toFixed(1)} à ${Math.max(...ms).toFixed(1)})`
                : '-';
        };
        const tableau = [
            `LA 1RE OUVERTURE DU GUIDE TV, ${COTES.map((c) => tours[c].length).join(', ')} lancements (milieu, du plus petit au plus grand, en ms)`,
            COTES.map((c) => TITRES[c].padEnd(26)).join(' | '),
            ...Object.keys(tours.temoin[0] ?? {}).map(
                (quoi) =>
                    `${COTES.map((c) => dire(tours[c], quoi).padEnd(26)).join(' | ')} ${quoi}`
            ),
            `taille retenue : ${taille}`,
            ...lignes,
        ];
        console.log(tableau.join('\n'));
        await ecrire(test.info().outputPath('guide-tenu.png'), tableau);
    }
});
