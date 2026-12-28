// THROWAWAY (window 1, 28 Dec 2026), never on master: the old tool against the new one (painted-text.helpers.ts).
// A box is made just after a picture, in a message sent from it and received
// before the tool's own; its place and its name come as the next picture is
// prepared, or one picture later.
import type { Page } from '@playwright/test';
import {
    closeElectronApp,
    expect,
    launchElectronApp,
    test,
} from './electron-test-fixtures';
import * as ancien from './f1-painted-ancien.helpers';
import * as neuf from './painted-text.helpers';

type Scene = Window & { f1Go?: () => void; f1Fini?: () => boolean };

/** Before the tool: its message, sent first, comes first. */
const preparer = (page: Page, enHaut: number) =>
    page.evaluate((images) => {
        document.querySelector('#f1-boite')?.remove();
        const canal = new MessageChannel();
        let go = false;
        let faite = false;
        let placee = 0;
        canal.port1.onmessage = () => {
            if (faite) return;
            faite = true;
            const boite = document.createElement('div');
            boite.id = 'f1-boite';
            boite.title = 'f1';
            boite.style.cssText =
                'position:fixed;top:0;left:0;width:200px;height:100px;overflow:auto;z-index:9999';
            const nom = document.createElement('h1');
            const long = document.createElement('div');
            long.style.height = '1000px';
            boite.append(nom, long);
            document.body.append(boite);
            let reste = images;
            const placer = () => {
                if (reste-- > 0) {
                    requestAnimationFrame(placer);
                    return;
                }
                nom.textContent = 'Mara';
                boite.scrollTop = 150;
                placee = performance.now();
            };
            requestAnimationFrame(placer);
        };
        const tour = () => {
            if (faite) return;
            if (go) canal.port2.postMessage(0);
            requestAnimationFrame(tour);
        };
        requestAnimationFrame(tour);
        const scene = window as Scene;
        scene.f1Go = () => {
            go = true;
        };
        scene.f1Fini = () => placee > 0 && performance.now() - placee > 200;
    }, enHaut);

async function jouer(page: Page, outil: typeof neuf, enHaut: number) {
    await preparer(page, enHaut);
    const tops = await outil.watchPaintedTop(page, '#f1-boite');
    const noms = await outil.watchPaintedText(page, {
        items: '#f1-boite',
        named: 'f1',
        text: 'h1',
    });
    await page.evaluate(() => (window as Scene).f1Go?.());
    // not waitForFunction, which goes through the page's eval
    await expect
        .poll(() => page.evaluate(() => (window as Scene).f1Fini?.()))
        .toBe(true);
    return JSON.stringify([await tops(), await noms()]);
}

test('@electron what no picture shows: the old tool says it, the new one does not', async ({
    dataDir,
}) => {
    test.setTimeout(180_000);
    const app = await launchElectronApp(dataDir);
    try {
        const page = app.mainWindow;
        const dit: Record<string, string[]> = {};
        for (let i = 0; i < 10; i++)
            for (const [cas, outil, enHaut] of [
                ['ancien, jamais peinte en haut', ancien, 0],
                ['neuf, jamais peinte en haut', neuf, 0],
                ['ancien, peinte en haut une image', ancien, 1],
                ['neuf, peinte en haut une image', neuf, 1],
            ] as const)
                (dit[cas] ??= []).push(await jouer(page, outil, enHaut));
        const dix = (x: unknown) => Array(10).fill(JSON.stringify(x));
        expect(dit).toEqual({
            'ancien, jamais peinte en haut': dix([
                [0, 150],
                ['', 'Mara'],
            ]),
            'neuf, jamais peinte en haut': dix([[150], ['Mara']]),
            'ancien, peinte en haut une image': dix([
                [0, 150],
                ['', 'Mara'],
            ]),
            'neuf, peinte en haut une image': dix([
                [0, 150],
                ['', 'Mara'],
            ]),
        });
    } finally {
        await closeElectronApp(app);
    }
});
