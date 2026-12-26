// THROWAWAY (window 8, 26 Dec 2026), never on master. On Hugo's PC the second
// card of Films still asks for one drawing program on the way down (2387ef): a
// poster in three planes, held inside its edges both ways. Which size of picture
// asks for it, and does one small poster cut on its four sides get it ready?
import { createHash } from 'node:crypto';
import { mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { APIRequestContext, Page } from '@playwright/test';
import sharp = require('sharp');
import {
    addXtreamPortal,
    closeElectronAppAndConfirmExit,
    expect,
    launchElectronApp,
    resetMockServers,
    test,
    waitForXtreamWorkspaceReady,
} from './electron-test-fixtures';
import { ecrire, pause } from './f8-mesures.support';

/** No graphics card at GitHub's: Windows' software one, behind the same ANGLE. */
const CARD = [
    '--ignore-gpu-blocklist',
    '--enable-gpu-rasterization',
    '--use-angle=d3d11-warp',
    '--enable-angle-features=dumpShaderSource',
    '--disable-gpu-sandbox',
];
const CIBLE = '2387ef';

interface Sorte {
    readonly taille: readonly [large: number, haut: number];
    readonly jpeg?: true;
    /** Added to the picture's own style. */
    readonly css?: string;
    /** One card, not one in each column at both roundings. */
    readonly seule?: true;
}
/** What the remedy paints today, in each column. */
const ORDINAIRE: Sorte = { taille: [342, 513] };
const BORNEE: Sorte = { ...ORDINAIRE, css: 'object-view-box:inset(1%)' };

const enWebp = (large: number, haut: number): [string, Sorte] => [
    `${large}x${haut} webp`,
    { taille: [large, haut] },
];
const enJpeg = (large: number, haut: number): [string, Sorte] => [
    `${large}x${haut} jpeg`,
    { jpeg: true, taille: [large, haut] },
];
const TAILLES: Readonly<Record<string, Sorte>> = Object.fromEntries([
    enWebp(300, 450),
    enWebp(400, 600),
    enWebp(500, 750),
    enWebp(600, 900),
    enWebp(667, 1000),
    enWebp(680, 1000),
    enWebp(1000, 1426),
    enWebp(1000, 1500),
    enWebp(2000, 3000),
    enJpeg(342, 513),
    enJpeg(600, 900),
    // The second card's poster is a JPEG of m.media-amazon.com, its size not
    // read: cinema posters are 27 by 40, there 300 or 1000 px wide, or whole.
    enJpeg(300, 444),
    enJpeg(300, 445),
    enJpeg(1000, 1481),
    enJpeg(2025, 3000),
]);
const SORTES: Readonly<Record<string, Sorte>> = {
    ...TAILLES,
    bornée: BORNEE,
    'bornée, une seule carte': { ...BORNEE, seule: true },
};

const images = new Map<string, Promise<string>>();
function adresse({ jpeg, taille: [large, haut] }: Sorte): Promise<string> {
    const cle = `${large}x${haut}${jpeg ? ' jpeg' : ''}`;
    let faite = images.get(cle);
    if (!faite) {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${large}" height="${haut}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#c0602c"/><stop offset="1" stop-color="#2c4a80"/></linearGradient></defs><rect width="100%" height="100%" fill="url(#g)"/><circle cx="50%" cy="40%" r="28%" fill="#6a5cff"/></svg>`;
        const dessin = sharp(Buffer.from(svg)).flatten();
        faite = (
            jpeg ? dessin.jpeg({ quality: 82 }) : dessin.webp({ quality: 82 })
        )
            .toBuffer()
            .then(
                (octets) =>
                    `data:image/${jpeg ? 'jpeg' : 'webp'};base64,${octets.toString('base64')}`
            );
        images.set(cle, faite);
    }
    return faite;
}

/** As the remedy draws them (`poster-paint-ahead.ts`): its frame, its box, its six strokes. */
async function peindre(page: Page, sorte: Sorte): Promise<void> {
    await page.evaluate(
        async ({ css, seule, src }) => {
            const boite = document.createElement('div');
            boite.style.cssText =
                'position:fixed;inset:0;z-index:2147483647;pointer-events:none;opacity:.001;will-change:opacity;contain:layout paint';
            // His cards: 158.2 px every 174.2, each column with its own part of
            // a pixel; two rows, the two roundings of their height.
            for (const [rang, part] of [31 / 64, 1 / 2].entries())
                for (let colonne = 0; colonne < 5; colonne++) {
                    if (seule && rang + colonne > 0) continue;
                    const cadre = document.createElement('div');
                    cadre.style.cssText = `position:absolute;box-sizing:border-box;border:1px solid #24242e;border-radius:14px;overflow:hidden;isolation:isolate;background:#1a1a22;left:${340 + colonne * 174.2}px;top:${40 + rang * 258 + part}px;width:158.2px;height:237.3px`;
                    const img = new Image();
                    img.style.cssText = `display:block;width:100%;height:100%;object-fit:cover;${css}`;
                    img.src = src;
                    cadre.append(img);
                    boite.append(cadre);
                }
            const SVG = 'http://www.w3.org/2000/svg';
            const traits = document.createElementNS(SVG, 'svg');
            traits.setAttribute('viewBox', '0 0 8 8');
            traits.style.cssText =
                'position:absolute;right:0;bottom:0;width:8px;height:8px';
            for (let n = 0; n < 6; n++) {
                const trait = document.createElementNS(SVG, 'path');
                trait.setAttribute('d', 'M1 1H7L4 4L7 7H1');
                trait.setAttribute('fill', 'none');
                trait.setAttribute('stroke', '#fff');
                traits.append(trait);
            }
            boite.append(traits);
            for (const img of boite.querySelectorAll('img')) await img.decode();
            document.body.append(boite);
            for (let n = 0; n < 24; n++)
                await new Promise((ok) => requestAnimationFrame(ok));
            boite.remove();
        },
        {
            css: sorte.css ?? '',
            seule: sorte.seule ?? false,
            src: await adresse(sorte),
        }
    );
    await pause(500);
}

interface Programme {
    /** As on Hugo's PC (`tuiles-remontee/nommer-dessins.cjs`). */
    readonly empreinte: string;
    readonly numero: string;
    readonly texte: string;
}
const serrer = (texte: string) =>
    texte
        .replace(/^\s*(#|precision ).*$/gm, '')
        .replace(/\b(highp|mediump|lowp) /g, '')
        .replace(/\s+/g, ' ')
        .replace(/ ?([{}();,=+*/<>?:-]) ?/g, '$1')
        .trim();

/** The drawing programs ANGLE wrote since the last time, in its order. */
function neufs(dossier: string, vus: Set<string>): Programme[] {
    return readdirSync(dossier)
        .filter((nom) => !vus.has(nom))
        .map((nom) => {
            vus.add(nom);
            return {
                nom,
                quand: statSync(join(dossier, nom)).birthtimeMs,
                texte: serrer(readFileSync(join(dossier, nom), 'utf8')),
            };
        })
        .sort((a, b) => a.quand - b.quand)
        .filter(({ texte }) => !texte.includes('gl_Position'))
        .map(({ nom, texte }) => ({
            empreinte: createHash('sha1')
                .update(texte)
                .digest('hex')
                .slice(0, 6),
            numero: nom.slice(0, 8),
            texte,
        }));
}

export async function jouer(
    dataDir: string,
    request: APIRequestContext,
    noms: readonly string[],
    voulus: number,
    /** The other kinds painted after each one: what does it leave to them? */
    puis: boolean
): Promise<void> {
    test.setTimeout(19 * 60_000);
    const depuis = Date.now();
    await resetMockServers(request, ['xtream']);
    const premiere = await launchElectronApp(dataDir, { args: CARD });
    await addXtreamPortal(premiere.mainWindow);
    await waitForXtreamWorkspaceReady(premiere.mainWindow);
    await closeElectronAppAndConfirmExit(premiere);

    const lignes: string[] = [];
    const textes = new Map<string, string>();
    /** Of each kind, one sign a turn: does it ask for the target? */
    const demande = new Map<string, string>();
    const noter = (nom: string, faits: readonly Programme[]) => {
        for (const { empreinte, texte } of faits) textes.set(empreinte, texte);
        const oui = faits.some(({ empreinte }) => empreinte === CIBLE);
        demande.set(nom, `${demande.get(nom) ?? ''}${oui ? 'O' : '-'}`);
        return (
            faits
                .map(({ empreinte, numero }) => `${empreinte} (${numero})`)
                .join(', ') || 'rien de neuf'
        );
    };
    let plusLong = 0;
    let lancements = 0;
    for (let tour = 0; tour < voulus; tour++)
        for (const nom of noms) {
            const debut = Date.now();
            if (debut - depuis + plusLong > 17 * 60_000) break;
            const dossier = test
                .info()
                .outputPath(`programmes-${tour}-${noms.indexOf(nom)}`);
            mkdirSync(dossier, { recursive: true });
            const app = await launchElectronApp(dataDir, {
                args: CARD,
                env: { ANGLE_SHADER_DUMP_PATH: dossier },
            });
            const page = app.mainWindow;
            try {
                await page.setViewportSize({ width: 1440, height: 860 });
                // The six drawings the app has today come first, at its rest.
                await pause(6000);
                const vus = new Set<string>();
                lignes.push(
                    `== ${nom}, tour ${tour + 1} : ${neufs(dossier, vus).length} dessins au départ`
                );
                await peindre(page, ORDINAIRE);
                lignes.push(
                    `  342x513, l’ordinaire : ${noter('342x513, d’abord', neufs(dossier, vus))}`
                );
                await peindre(page, SORTES[nom]);
                lignes.push(`  ${nom} : ${noter(nom, neufs(dossier, vus))}`);
                if (puis) {
                    const autres = Object.keys(TAILLES);
                    if (tour % 2) autres.reverse();
                    for (const autre of autres) {
                        await peindre(page, TAILLES[autre]);
                        lignes.push(
                            `  puis ${autre} : ${noter(`${autre}, après ${nom}`, neufs(dossier, vus))}`
                        );
                    }
                }
                expect(vus.size, 'ANGLE wrote its programs').toBeGreaterThan(5);
            } finally {
                await closeElectronAppAndConfirmExit(app);
            }
            lancements++;
            plusLong = Math.max(plusLong, Date.now() - debut);
        }
    const tete = [
        `${lancements} lancements sur ${voulus * noms.length}, ${Math.round(plusLong / 1000)} s le plus long`,
        `QUI DEMANDE ${CIBLE} (O oui, - non ; un signe par tour) :`,
        ...[...demande].map(([nom, signes]) => `${signes} ${nom}`),
    ];
    console.log([...tete, ...lignes].join('\n'));
    await ecrire(test.info().outputPath('carte.png'), [...tete, ...lignes]);
    const cible = textes.get(CIBLE);
    await ecrire(test.info().outputPath('textes-1.png'), [
        `### ${CIBLE}`,
        cible ?? 'jamais demandé',
        ...[...textes]
            .filter(
                ([empreinte, texte]) =>
                    empreinte !== CIBLE &&
                    texte.includes('uTextureSampler_2_S1') &&
                    texte.includes('varccoord_S0')
            )
            .flatMap(([empreinte, texte]) => [`### ${empreinte}`, texte]),
    ]);
}
