import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Page } from '@playwright/test';

// SONDE, jamais commitée (idée n° 160, « Une longue pause rend ta place »).
//
// La question : un film en pause qui remplit l'écran garde sa connexion ;
// rendu petit un instant sous une copie de son image, Chromium l'endort-il,
// la connexion se ferme-t-elle, et l'image est-elle encore là une fois remis à
// sa taille ? Une page à elle, sans l'app : c'est Chromium qu'on interroge.
// La façon et ses sources : film-coupe/CONCEPTION-160.md.

/** 40 s, 640 × 360, les secondes écrites dans l'image, l'index au début. */
export function filmDeLaSonde(): Buffer {
    const ffmpeg = require('ffmpeg-static') as string;
    const dossier = mkdtempSync(join(tmpdir(), 'aurora-sonde-160-'));
    const fichier = join(dossier, 'film.webm');
    try {
        execFileSync(
            ffmpeg,
            [
                ...'-hide_banner -loglevel error -f lavfi -i'.split(' '),
                'testsrc=size=640x360:rate=10',
                ...'-f lavfi -i sine=frequency=440:sample_rate=48000'.split(
                    ' '
                ),
                ...'-t 40 -g 10 -c:v libvpx -b:v 300k -c:a libopus'.split(' '),
                ...'-b:a 32k -cues_to_front 1'.split(' '),
                fichier,
            ],
            { windowsHide: true, stdio: 'ignore' }
        );
        return readFileSync(fichier);
    } finally {
        rmSync(dossier, { recursive: true, force: true });
    }
}

/**
 * Le poids annoncé : celui d'un vrai film, jamais entier dans la mémoire du
 * lecteur (50 Mo au plus) : en pause, sa connexion reste donc ouverte, la
 * suite retenue. Après le vrai film, des zéros : son en-tête dit où il finit.
 */
const POIDS = 200 * 1024 * 1024;
const ZEROS = Buffer.alloc(1024 * 1024);

const PAGE = `<!doctype html><meta charset="utf-8"><title>Sonde 160</title>
<style>
body { margin: 0; background: #000; overflow: hidden }
#cadre, #boite { position: absolute; inset: 0; background: #000 }
#cadre.debout { inset: 60px 0 auto 0; height: 220px }
video, canvas { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain }
</style>
<div id="cadre"><div id="boite"><video src="/film"></video></div></div>
<script>
const vu = (window.vu = []);
const cadre = document.getElementById('cadre');
const boite = document.getElementById('boite');
const video = document.querySelector('video');
if (innerWidth < innerHeight) cadre.className = 'debout';
const etat = (window.etat = () => {
    const bouts = [];
    for (let n = 0; n < video.buffered.length; n++)
        bouts.push(video.buffered.start(n).toFixed(1) + '-' + video.buffered.end(n).toFixed(1));
    return 'à ' + video.currentTime.toFixed(2) + ' s sur ' + video.duration.toFixed(2) +
        ', gardé [' + bouts.join(' ') + '], prêt ' + video.readyState + ', réseau ' + video.networkState +
        (video.paused ? ', en pause' : '') + (video.error ? ', erreur ' + video.error.code : '');
});
for (const nom of 'loadstart playing pause waiting stalled suspend error seeking seeked emptied abort resize'.split(' '))
    video.addEventListener(nom, () => vu.push({ t: Date.now(), quoi: 'page ' + nom + ', ' + etat() }));
new PerformanceObserver((liste) => {
    for (const { name, initiatorType, responseEnd } of liste.getEntries())
        vu.push({ t: Date.now(), quoi: 'page DEMANDE FINIE, dite ' + Math.round(performance.now() - responseEnd) +
            ' ms après, ' + new URL(name).pathname + ' « ' + initiatorType + ' », ' + etat() });
}).observe({ type: 'resource' });
const faire = {
    l: () => video.play(),
    p: () => video.pause(),
    f: () => cadre.requestFullscreen(),
    s: () => { video.currentTime = 25; },
    c: () => {
        const copie = document.createElement('canvas');
        copie.width = video.videoWidth;
        copie.height = video.videoHeight;
        copie.getContext('2d').drawImage(video, 0, 0);
        cadre.append(copie);
    },
    e: () => { video.style.transform = 'scale(0.05)'; },
    d: () => { boite.style.clipPath = 'inset(0 0 80% 0)'; },
    r: () => { video.style.transform = ''; boite.style.clipPath = ''; },
    o: () => cadre.querySelector('canvas')?.remove(),
};
document.addEventListener('keydown', ({ key }) => faire[key]?.());
</script>`;

type Vu = { t: number; quoi: string };

/** Le fournisseur : l'adresse du film en donne une autre (302), qui le sert. */
async function fournisseur(film: Buffer, dire: (quoi: string) => void) {
    let ouvertes = 0;
    let demandes = 0;
    const serveur = createServer((demande, reponse) => {
        if (demande.url === '/') {
            reponse.writeHead(200, { 'content-type': 'text/html' });
            reponse.end(PAGE);
            return;
        }
        if (demande.url === '/film') {
            reponse.writeHead(302, { location: '/parti' });
            reponse.end();
            return;
        }
        if (demande.url !== '/parti') {
            reponse.writeHead(404);
            reponse.end();
            return;
        }
        const n = ++demandes;
        const debut = Number(
            /^bytes=(\d+)-/.exec(demande.headers.range ?? '')?.[1] ?? 0
        );
        ouvertes++;
        dire(`SERVEUR connexion ${n} ouverte, depuis l'octet ${debut}`);
        reponse.writeHead(206, {
            'accept-ranges': 'bytes',
            'content-type': 'video/webm',
            'content-length': POIDS - debut,
            'content-range': `bytes ${debut}-${POIDS - 1}/${POIDS}`,
        });
        let lu = debut;
        const envoyer = () => {
            while (lu < POIDS && !reponse.destroyed) {
                const bout =
                    lu < film.length
                        ? film.subarray(lu)
                        : ZEROS.subarray(0, Math.min(ZEROS.length, POIDS - lu));
                lu += bout.length;
                if (reponse.write(bout)) continue;
                reponse.once('drain', envoyer);
                return;
            }
            if (!reponse.destroyed) reponse.end();
        };
        reponse.on('close', () => {
            ouvertes--;
            dire(
                `SERVEUR connexion ${n} FERMÉE, ${Math.round((lu - debut) / 1024 / 1024)} Mo donnés`
            );
        });
        envoyer();
    });
    await new Promise<void>((ok) => serveur.listen(0, '127.0.0.1', ok));
    return {
        adresse: `http://127.0.0.1:${(serveur.address() as AddressInfo).port}/`,
        ouvertes: () => ouvertes,
        demandes: () => demandes,
        fermer: () => {
            serveur.closeAllConnections();
            serveur.close();
        },
    };
}

export type Cas = {
    nom: string;
    /** Rendu petit par l'échelle ou par la découpe ; sans : rien n'est fait. */
    petit?: 'echelle' | 'decoupe';
    /** Combien de secondes de pause avant de le rendre petit. */
    apres?: number;
    pleinEcran?: boolean;
    /** Un saut une fois endormi, encore en pause, avant « Lecture ». */
    saut?: boolean;
};

export type Rendu = { nom: string; texte: string; images: string[] };

/** Un cas, dans sa page ; rend son journal et ses captures. */
export async function jouerLeCas(
    page: Page,
    film: Buffer,
    cas: Cas
): Promise<Rendu> {
    const journal: Vu[] = [];
    const dire = (quoi: string) => journal.push({ t: Date.now(), quoi });
    const serveur = await fournisseur(film, dire);
    const images: string[] = [];
    const attendre = (secondes: number) => page.waitForTimeout(secondes * 1000);
    const capture = async (nom: string) => {
        images.push((await page.screenshot()).toString('base64'));
        dire(`CAPTURE ${images.length} : ${nom}`);
    };
    const note = async (quoi: string) => {
        const etat = await page.evaluate(() =>
            (window as unknown as { etat: () => string }).etat()
        );
        dire(`${quoi} : ${serveur.ouvertes()} ouverte(s), ${etat}`);
    };
    /** Jusqu'à la fermeture vue par le serveur ; faux après `secondes`. */
    const fermee = async (secondes: number) => {
        const debut = Date.now();
        while (serveur.ouvertes() > 0) {
            if (Date.now() - debut > secondes * 1000) return false;
            await page.waitForTimeout(100);
        }
        return true;
    };
    const temps = () =>
        page.evaluate(() => document.querySelector('video')?.currentTime ?? 0);
    try {
        await page.goto(serveur.adresse);
        if (cas.pleinEcran) await page.keyboard.press('f');
        await page.keyboard.press('l');
        for (let n = 0; n < 200 && (await temps()) < 6; n++)
            await page.waitForTimeout(100);
        await page.keyboard.press('p');
        dire('PAUSE');
        await page.waitForTimeout(500);
        const enPause = await temps();
        await capture('en pause');
        if (!cas.petit) {
            for (const seconde of [15, 30, 45, 60]) {
                await attendre(15);
                await note(`${seconde} s de pause, rien n'est fait`);
            }
        } else {
            await attendre(cas.apres ?? 25);
            await note(`${cas.apres ?? 25} s de pause`);
            await page.keyboard.press('c');
            await page.keyboard.press(cas.petit === 'echelle' ? 'e' : 'd');
            dire('PETIT, sous sa copie');
            await page.waitForTimeout(300);
            await capture('petit sous sa copie');
            dire((await fermee(40)) ? 'LÂCHÉ' : 'JAMAIS LÂCHÉ en 40 s');
            await page.keyboard.press('r');
            dire('REMIS à sa taille');
            // Chromium le dit « ce qui remplit l'écran » après 5 s.
            await attendre(12);
            await note('12 s après, remis');
            await page.keyboard.press('o');
            await page.waitForTimeout(300);
        }
        await capture(
            cas.petit ? 'remis, sans sa copie' : 'après 60 s de pause'
        );
        if (cas.saut) {
            await page.keyboard.press('s');
            dire('SAUT à 25 s, toujours en pause');
            await attendre(30);
            await note('30 s après le saut');
            await capture('après le saut');
        }
        const avant = serveur.demandes();
        await page.evaluate(() => {
            const video = document.querySelector('video') as HTMLVideoElement;
            const debut = performance.now();
            const depart = video.currentTime;
            const voir = () => {
                if (video.currentTime === depart)
                    return void requestAnimationFrame(voir);
                (window as unknown as { vu: Vu[] }).vu.push({
                    t: Date.now(),
                    quoi: `page AVANCE, ${Math.round(performance.now() - debut)} ms après, depuis ${depart.toFixed(2)} s`,
                });
            };
            voir();
        });
        dire('LECTURE');
        await page.keyboard.press('l');
        await attendre(6);
        await note(
            `6 s après « Lecture », ${serveur.demandes() - avant} demande(s) neuve(s), en pause il était à ${enPause.toFixed(2)} s`
        );
        await capture('6 s après « Lecture »');
    } catch (raison) {
        dire(`ARRÊTÉ : ${String(raison).split('\n')[0]}`);
    } finally {
        const vu = await page
            .evaluate(() => (window as unknown as { vu: Vu[] }).vu)
            .catch(() => []);
        journal.push(...vu);
        serveur.fermer();
    }
    journal.sort((a, b) => a.t - b.t);
    const zero = journal.find(({ quoi }) => quoi === 'PAUSE')?.t ?? 0;
    return {
        nom: cas.nom,
        images,
        texte: journal
            .map(({ t, quoi }) => String(t - zero).padStart(7) + ' ms  ' + quoi)
            .join('\n'),
    };
}

/** Tous les cas sur une planche ; l'écart entre l'image en pause et remise. */
export async function planche(
    page: Page,
    rendus: Rendu[],
    chemin: string
): Promise<void> {
    await page.setContent(
        '<meta charset="utf-8"><style>body{font:12px monospace;margin:12px;width:1560px}pre{white-space:pre-wrap;margin:4px 0}img{width:370px;margin-right:8px}h3{margin:14px 0 2px}</style>'
    );
    await page.evaluate(async (tous) => {
        const pixels = async (source: string) => {
            const image = new Image();
            image.src = 'data:image/png;base64,' + source;
            await image.decode();
            const toile = document.createElement('canvas');
            toile.width = image.width;
            toile.height = image.height;
            const dessin = toile.getContext('2d') as CanvasRenderingContext2D;
            dessin.drawImage(image, 0, 0);
            return dessin.getImageData(0, 0, image.width, image.height).data;
        };
        for (const { nom, texte, images } of tous) {
            const titre = document.createElement('h3');
            titre.textContent = nom;
            const lignes = document.createElement('pre');
            lignes.textContent = texte;
            document.body.append(titre);
            for (const source of images) {
                const image = new Image();
                image.src = 'data:image/png;base64,' + source;
                await image.decode();
                document.body.append(image);
            }
            const ecarts: string[] = [];
            const pause = images[0] ? await pixels(images[0]) : null;
            for (let n = 1; pause && n < images.length; n++) {
                const autre = await pixels(images[n]);
                let differents = 0;
                let plusGrand = 0;
                for (let i = 0; i < pause.length; i += 4) {
                    const ecart = Math.max(
                        Math.abs(pause[i] - autre[i]),
                        Math.abs(pause[i + 1] - autre[i + 1]),
                        Math.abs(pause[i + 2] - autre[i + 2])
                    );
                    if (ecart > 8) differents++;
                    plusGrand = Math.max(plusGrand, ecart);
                }
                ecarts.push(
                    `capture ${n + 1} contre la 1 : ${((400 * differents) / pause.length).toFixed(2)} % des points changés, écart le plus grand ${plusGrand}`
                );
            }
            lignes.textContent += '\n' + ecarts.join('\n');
            document.body.append(lignes);
        }
    }, rendus);
    await page.screenshot({ path: chemin, fullPage: true });
}
