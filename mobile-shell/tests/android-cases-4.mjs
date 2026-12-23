/** Cases 107, 109 and 111 of TESTS.md: the networks (never committed). */
import {
    CARD, assert, byId, check, delay, forgetAsked, go, imported, inAccount, openIt, phone, reach, reverseOff, reverseOn, shell, shot,
    swipeAway, until, withAccount, words,
} from './cases-kit.mjs';

const wifi = (on) => shell('svc', 'wifi', on ? 'enable' : 'disable');
const saver = (on) => shell('cmd', 'netpolicy', 'set', 'restrict-background', String(on));
const airplane = (on) => shell('cmd', 'connectivity', 'airplane-mode', on ? 'enable' : 'disable');
const network = () => phone.page.evaluate(() => window.AuroraPhone.network);
const openFilm = async (rank) => {
    await go(inAccount('vod'));
    await imported();
    await phone.page.locator(CARD).nth(rank).click({ timeout: 15000 });
};
const trailer = () =>
    phone.page.evaluate(() => [...document.querySelectorAll('iframe')].map((one) => one.src).filter((src) => /youtube/.test(src)).map((src) => src.split('?')[0]));

await withAccount(async () => {
    await check(107, 'the data saver, no Wi-Fi', async () => {
        const seen = [];
        const fiche = async (name, rank, picture) => {
            await openFilm(rank);
            await byId('vod-primary-action').first().waitFor({ timeout: 20000 });
            await delay(9000);
            const frames = await trailer();
            seen.push(`${name}: ${JSON.stringify(await network())}, trailer ${frames.join() || 'none'}`);
            if (picture) await shot(picture, 36);
            return frames.length;
        };
        const free = await fiche('Wi-Fi', 0);
        wifi(false);
        saver(true);
        await until(network, (value) => value?.saving === true, `It must be known. ${seen}`, 80);
        const saving = await fiche('saver, no Wi-Fi', 4, '107 économiseur');
        saver(false);
        await until(network, (value) => value?.saving === false, `It must be known. ${seen}`, 80);
        const after = await fiche('saver off', 8, '107 sans économiseur');
        wifi(true);
        assert.equal(saving, 0, seen.join('; '));
        assert.ok(free && after, `The trailer must come otherwise: ${seen.join('; ')}`);
        return seen.join('; ');
    });
    saver(false);
    wifi(true);

    await check(109, 'a new film in airplane mode', async () => {
        await go(inAccount('vod'));
        await imported();
        reverseOff();
        airplane(true);
        await until(network, (value) => value?.state === 'none', 'No network.', 80);
        await phone.page.locator(CARD).nth(12).click({ timeout: 15000 });
        await delay(4000);
        const without = await words();
        await shot('109 mode avion', 36);
        const said = without.split('\n').filter((line) => /connexion|Internet|\bPC\b|serveur|fournisseur/i.test(line));
        forgetAsked();
        reverseOn();
        airplane(false);
        await until(words, (text) => text.includes('lu chez le fournisseur'), `The whole page must come back by itself. Said: ${said.join(' | ')}`, 160);
        await delay(1000);
        await shot('109 revenu', 36);
        assert.ok(said.some((line) => /Pas de connexion Internet/.test(line)), said.join(' | '));
        assert.ok(!said.some((line) => /\bPC\b/.test(line)), `Not a word on the PC: ${said.join(' | ')}`);
        return `said: ${said.join(' | ')}; then the whole page, by itself`;
    });
    airplane(false);
    reverseOn();

    await check(111, 'Home in airplane mode', async () => {
        await go('/workspace/dashboard');
        await byId('dashboard-hero').first().waitFor({ timeout: 30000 });
        const read = async () => {
            await delay(2500);
            return phone.page.evaluate(async () => {
                const all = [];
                for (const row of document.querySelectorAll('[data-test-id^="dashboard-"][data-test-id$="-rail"]')) {
                    row.scrollIntoView({ block: 'center', behavior: 'instant' });
                    await new Promise((done) => setTimeout(done, 1200));
                    const cards = [...row.querySelectorAll('.rail__card img')].slice(0, 3);
                    all.push(`${row.dataset.testId} ${cards.filter((one) => one.naturalWidth > 0).length}/${cards.length}`);
                }
                const top = document.querySelector('[data-test-id="dashboard-hero"]');
                top.scrollIntoView({ block: 'center', behavior: 'instant' });
                await new Promise((done) => setTimeout(done, 800));
                all.push(`top ${[...top.querySelectorAll('img')].some((one) => one.naturalWidth > 0)}`);
                return all;
            });
        };
        const connected = await read();
        await swipeAway();
        reverseOff();
        airplane(true);
        await delay(1500);
        openIt();
        await reach();
        await until(network, (value) => value?.state === 'none', 'No network.', 80);
        await byId('dashboard-hero').first().waitFor({ timeout: 30000 });
        await delay(1500);
        await shot('111 Accueil sans réseau', 36);
        const alone = await read();
        assert.deepEqual(alone, connected);
        assert.ok(connected.length > 2 && !/ 0\/|false/.test(connected.join()), connected.join(', '));
        return alone.join(', ');
    });
    airplane(false);
    reverseOn();
    await delay(3000);
});
