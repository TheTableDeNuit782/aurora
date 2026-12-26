// THROWAWAY (window 8, 26 Dec 2026), never on master: does a menu or a list closed by a click on a page
// that does not move leave at once at 0s, or on Material's own timer of 200ms, as the toast did
// (5-MESSAGES-FERMENT-D-UN-COUP-F8, 5-MENUS-FERMENT-D-UN-COUP-F7)?
import type { Page } from '@playwright/test';
import {
    addXtreamPortal,
    closeElectronApp,
    expect,
    launchElectronApp,
    openSettings,
    openSettingsSection,
    test,
} from './electron-test-fixtures';
import { ecrire, milieu, pause } from './f8-mesures.support';
import { openActiveAccount } from './support/open-active-account';

const TOURS = 6;
/** L'app d'aujourd'hui (0 s) ; le remède du petit message ; le fondu de Material, le témoin. */
const FACONS = ['0s', '1ms-cache', 'fondu'] as const;
type Facon = (typeof FACONS)[number];
const FERMER = ['a-cote', 'choix', 'echap'] as const;
type Fermer = (typeof FERMER)[number];

const PANNEAUX = '.mat-mdc-menu-panel, .mat-mdc-select-panel';
const MENU =
    '.cdk-overlay-pane .mat-mdc-menu-panel.mat-menu-panel-exit-animation';
const LISTE =
    '.cdk-overlay-pane .mat-select-panel-animations-enabled.mat-select-panel-exit';
const STYLES = `
html[data-f8='1ms-cache'] ${MENU}, html[data-f8='1ms-cache'] ${LISTE} {
    animation-duration: 1ms !important;
    visibility: hidden !important;
}
html[data-f8='fondu'] ${MENU} { animation-duration: 125ms !important; }
html[data-f8='fondu'] ${LISTE} { animation-duration: 100ms !important; }
`;

interface Releve {
    geste: number;
    entree?: number;
    parti?: number;
    fin?: number;
}
type Fenetre = Window & { f8?: Releve };

/** Rien ici ne demande d'image (ni requestAnimationFrame, ni minuterie) : la page reste immobile. */
async function guetter(page: Page): Promise<void> {
    await page.addStyleTag({ content: STYLES });
    await page.evaluate((panneaux) => {
        const w = window as Fenetre;
        for (const type of ['click', 'keydown'])
            document.addEventListener(
                type,
                () => {
                    if (w.f8 && !w.f8.geste) w.f8.geste = performance.now();
                },
                true
            );
        for (const type of ['animationstart', 'animationend'])
            document.addEventListener(
                type,
                (event) => {
                    const nom = (event as AnimationEvent).animationName;
                    if (!w.f8?.geste) return;
                    if (type === 'animationstart' && /-enter$/.test(nom))
                        w.f8.entree ??= performance.now();
                    if (type === 'animationend' && /-exit$/.test(nom))
                        w.f8.fin ??= performance.now();
                },
                true
            );
        new MutationObserver((changements) => {
            for (const { removedNodes } of changements)
                for (const n of removedNodes)
                    if (
                        w.f8?.geste &&
                        n instanceof Element &&
                        (n.matches(panneaux) || n.querySelector(panneaux))
                    )
                        w.f8.parti ??= performance.now();
        }).observe(document.body, { childList: true, subtree: true });
    }, PANNEAUX);
}

const armer = (page: Page) =>
    page.evaluate(() => {
        (window as Fenetre).f8 = { geste: 0 };
    });

const lire = (page: Page) =>
    page.evaluate((panneaux) => {
        const { geste, entree, parti, fin } = (window as Fenetre).f8!;
        const depuis = (x?: number) => (x === undefined ? -1 : x - geste);
        const panneau = document.querySelector(panneaux);
        return {
            geste: geste > 0,
            entree: depuis(entree),
            parti: depuis(parti),
            fin: depuis(fin),
            la: !!panneau,
            clavier: !!panneau?.contains(document.activeElement),
            bouge: document
                .getAnimations()
                .filter((a) => a.playState === 'running').length,
        };
    }, PANNEAUX);

async function centre(page: Page, selecteur: string) {
    const boite = await page.locator(selecteur).first().boundingBox();
    if (!boite) throw new Error(`${selecteur} n'est pas à l'écran`);
    return { x: boite.x + boite.width / 2, y: boite.y + boite.height / 2 };
}

interface Mesure {
    ouvert: number;
    clavier: boolean;
    parti: number;
    fin: number;
    bouge: number;
}

async function mesurer(
    page: Page,
    declencheur: string,
    choix: string,
    facon: Facon,
    fermer: Fermer
): Promise<Mesure> {
    await page.evaluate((f) => {
        document.documentElement.dataset['f8'] = f;
    }, facon);
    const bouton = await centre(page, declencheur);
    await page.mouse.move(bouton.x, bouton.y);
    await pause(700);
    await armer(page);
    await page.mouse.down();
    await page.mouse.up();
    await pause(600);
    const ouverture = await lire(page);
    if (!ouverture.la) throw new Error(`${declencheur} : rien ne s'est ouvert`);

    // La souris est déjà à sa place : le clic ne fait bouger que lui.
    if (fermer === 'choix') {
        const la = await centre(page, choix);
        await page.mouse.move(la.x, la.y);
    } else {
        const coin = await page.evaluate((panneaux) => {
            const p = document.querySelector(panneaux)!.getBoundingClientRect();
            const y = innerHeight - 12;
            return [12, innerWidth - 12]
                .map((x) => ({ x, y }))
                .find((c) => c.x < p.left || c.x > p.right || c.y > p.bottom)!;
        }, PANNEAUX);
        await page.mouse.move(coin.x, coin.y);
    }
    await pause(700);
    const { bouge } = await lire(page);
    await armer(page);
    if (fermer === 'echap') await page.keyboard.press('Escape');
    else {
        await page.mouse.down();
        await page.mouse.up();
    }
    await pause(700);
    const fermeture = await lire(page);
    if (!fermeture.geste) throw new Error(`${fermer} : le geste n'est pas vu`);
    if (fermeture.la) throw new Error(`${fermer} : le panneau est resté`);
    return {
        ouvert: ouverture.entree,
        clavier: ouverture.clavier,
        parti: fermeture.parti,
        fin: fermeture.fin,
        bouge,
    };
}

const rond = (x: number) => x.toFixed(1).replace(/\.0$/, '');
const dit = (l: number[]) =>
    `${rond(milieu(l))} (${rond(Math.min(...l))} à ${rond(Math.max(...l))})`;

export async function jouer(dataDir: string): Promise<void> {
    test.setTimeout(14 * 60_000);
    const app = await launchElectronApp(dataDir);
    const page = app.mainWindow;
    const lignes: string[] = [];
    try {
        await addXtreamPortal(page);
        for (const [quoi, ouvrir, declencheur, choix] of [
            [
                'menu',
                () => openActiveAccount(page, 'live'),
                'button[aria-label="Sort categories"]',
                '.mat-mdc-menu-panel .mat-mdc-menu-item',
            ],
            [
                'liste',
                async () => {
                    await openSettings(page);
                    await openSettingsSection(page, 'general');
                },
                '[data-test-id="select-language"]',
                '.mat-mdc-select-panel .mat-mdc-option.mdc-list-item--selected',
            ],
        ] as [string, () => Promise<void>, string, string][]) {
            await ouvrir();
            await expect(page.locator(declencheur).first()).toBeVisible();
            // Une seule page, jamais rechargée : on ne guette qu'une fois.
            if (quoi === 'menu') await guetter(page);
            await pause(2_000);
            const tous = new Map<string, Mesure[]>();
            for (let tour = 0; tour < TOURS; tour++)
                for (const fermer of FERMER)
                    for (let n = 0; n < FACONS.length; n++) {
                        const facon = FACONS[(tour + n) % FACONS.length];
                        const cle = `${quoi}, ${fermer}, ${facon}`;
                        const m = await mesurer(
                            page,
                            declencheur,
                            choix,
                            facon,
                            fermer
                        );
                        tous.set(cle, [...(tous.get(cle) ?? []), m]);
                    }
            for (const [cle, tours] of [...tous].sort(([a], [b]) =>
                a.localeCompare(b)
            )) {
                // Le premier tour prépare.
                const l = tours.slice(1);
                lignes.push(
                    `${cle} : parti ${dit(l.map((m) => m.parti))} ms ; sa fin dite ${l.filter((m) => m.fin >= 0).length} fois sur ${l.length}`,
                    `   chaque tour ${tours.map((m) => rond(m.parti)).join(' ')} ; à l'ouverture, l'entrée commence à ${dit(l.map((m) => m.ouvert))} ms, le clavier dedans ${l.filter((m) => m.clavier).length} fois ; ${dit(l.map((m) => m.bouge))} animation(s) dans la page`
                );
            }
        }
    } finally {
        await closeElectronApp(app);
    }
    console.log(lignes.join('\n'));
    await ecrire(test.info().outputPath('menus.png'), lignes);
}
