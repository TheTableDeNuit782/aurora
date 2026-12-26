// THROWAWAY (window 8, 26 Dec 2026), never on master: « Démarrer le serveur » after a 200 ms hover, the app's own
// part as before (three settings written, the network read each time) or not, in turn, in the same app
// (5-REGLAGES-DEMARRER-SERVEUR-314MS-F8).
import type { Page } from '@playwright/test';
import {
    closeElectronApp,
    expect,
    launchElectronApp,
    openSettings,
    openSettingsSection,
    test,
} from './electron-test-fixtures';
import { ecrire, milieu, pause } from './f8-mesures.support';

const TOURS = 17;
const SURVOL = 200;
const FACONS = ['comme avant', 'neuf'] as const;
const DEMARRER = '[data-test-id="hosted-server-start"]';
const ARRETER = '[data-test-id="hosted-server-stop"]';

type Fenetre = Window & { f8?: { clic?: number; pret?: number } };

async function guetter(page: Page): Promise<void> {
    await page.evaluate(
        ([demarrer, arreter]) => {
            const w = window as Fenetre;
            document.addEventListener(
                'click',
                (event) => {
                    if (
                        w.f8 &&
                        event.target instanceof Element &&
                        event.target.closest(demarrer)
                    )
                        w.f8.clic ??= performance.now();
                },
                true
            );
            new MutationObserver(() => {
                if (w.f8?.clic && document.querySelector(arreter))
                    w.f8.pret ??= performance.now();
            }).observe(document.body, { childList: true, subtree: true });
        },
        [DEMARRER, ARRETER]
    );
}

async function mesurer(page: Page): Promise<number> {
    const bouton = page.locator(DEMARRER);
    await expect(bouton).toBeVisible();
    const boite = (await bouton.boundingBox())!;
    await page.evaluate(() => {
        (window as Fenetre).f8 = {};
    });
    await page.mouse.move(
        boite.x + boite.width / 2,
        boite.y + boite.height / 2
    );
    await pause(SURVOL);
    await page.mouse.down();
    await page.mouse.up();
    await expect(page.locator(ARRETER)).toBeVisible({ timeout: 25_000 });
    const { clic, pret } = await page.evaluate(() => (window as Fenetre).f8!);
    // Loin des boutons, puis arrêté sans la souris : le tour suivant repart d'un serveur arrêté, que rien n'a préparé.
    await page.mouse.move(4, 300);
    await page
        .locator(ARRETER)
        .evaluate((el) => (el as HTMLButtonElement).click());
    await expect(bouton).toBeVisible({ timeout: 10_000 });
    await pause(400);
    return (pret ?? NaN) - clic!;
}

/** Un aller-retour avec le programme principal : l'état seul, ou l'état et UN réglage écrit. */
const allers = (page: Page, commande: 'status' | 'forget-previous-address') =>
    page.evaluate(async (c) => {
        const { electron } = window as unknown as {
            electron: { hostedServerControl(c: string): Promise<unknown> };
        };
        const temps: number[] = [];
        for (let n = 0; n < 15; n++) {
            const avant = performance.now();
            await electron.hostedServerControl(c);
            temps.push(performance.now() - avant);
        }
        return temps;
    }, commande);

const rond = (x: number) => x.toFixed(1).replace(/\.0$/, '');
const dit = (l: number[]) =>
    `${rond(milieu(l))} (${rond(Math.min(...l))} à ${rond(Math.max(...l))})`;

export async function jouer(dataDir: string): Promise<void> {
    test.setTimeout(12 * 60_000);
    const lignes: string[] = [];
    const tous = new Map<string, number[]>();
    const app = await launchElectronApp(dataDir);
    try {
        const page = app.mainWindow;
        await openSettings(page);
        await openSettingsSection(page, 'server');
        await guetter(page);
        await page.mouse.move(4, 300);
        await pause(1_500);
        for (let tour = 0; tour < TOURS; tour++)
            for (let n = 0; n < FACONS.length; n++) {
                const facon = FACONS[(tour + n) % FACONS.length];
                await app.electronApp.evaluate((_, avant) => {
                    if (avant) process.env['F8_COMME_AVANT'] = '1';
                    else delete process.env['F8_COMME_AVANT'];
                }, facon === 'comme avant');
                tous.set(facon, [
                    ...(tous.get(facon) ?? []),
                    await mesurer(page),
                ]);
            }
        lignes.push(
            `un aller-retour « status » : ${dit(await allers(page, 'status'))} ms`,
            `le même, avec UN réglage écrit : ${dit(await allers(page, 'forget-previous-address'))} ms`
        );
    } finally {
        await closeElectronApp(app);
    }
    // Le premier tour prépare.
    const l = (facon: string) => tous.get(facon)!.slice(1);
    for (const facon of FACONS)
        lignes.push(
            `${facon} : du clic au bouton « Arrêter » ${dit(l(facon))} ms`,
            `   chaque tour : ${tous.get(facon)!.map(rond).join(' ')}`
        );
    lignes.push(
        `gagné ${rond(milieu(l('comme avant')) - milieu(l('neuf')))} ms au milieu`
    );
    console.log(lignes.join('\n'));
    await ecrire(test.info().outputPath('app.png'), lignes);
    for (const facon of FACONS)
        for (const ms of tous.get(facon)!) expect(ms).toBeGreaterThan(0);
}
