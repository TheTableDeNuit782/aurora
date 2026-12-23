/** Cases 57, 65, 67, 69, 71, 85, 93, 95 of TESTS.md, on the app's real pages (never committed). */
import {
    BACK, CARD, HOME, RECENTS, accounts, assert, at, back, byId, check, closeApp, delay, forgetShots, front, go, imported, inAccount,
    inFront, key, nodes, onScreen, openApp, openIt, phone, reach, shell, shot, touch, until, withAccount, words,
} from './cases-kit.mjs';

const made = () => phone.page.evaluate(() => performance.timeOrigin);
const loadingSeen = (selector) =>
    phone.page.evaluate((card) => {
        const seen = { loading: false, first: null, from: performance.now(), said: '' };
        window.syntheticLook = seen;
        const look = () => {
            const wait = document.querySelector('.aurora-loading, .aurora-loading-placeholder');
            if (wait) {
                seen.loading = true;
                seen.said ||= wait.innerText.slice(0, 80);
            }
            if (seen.first === null && document.querySelector(card)) seen.first = Math.round(performance.now() - seen.from);
            if (performance.now() - seen.from < 6000) requestAnimationFrame(look);
        };
        look();
    }, selector);
const looked = async () => {
    await phone.page.waitForFunction(() => performance.now() - window.syntheticLook.from > 6000, null, { timeout: 20000 });
    return phone.page.evaluate(() => window.syntheticLook);
};

let chosen = '';
forgetShots();
await withAccount(async () => {
    await check(57, 'the sort sheet, then Back to the phone', async () => {
        await closeApp();
        await openApp();
        await until(at, (path) => path === '/workspace/dashboard', 'It opens on Home.');
        await delay(1500);
        await byId('bottom-tab-movies').click();
        await imported();
        const films = await at();
        await byId('catalog-sort-pill').click({ timeout: 10000 });
        await byId('catalog-choice-sheet').waitFor({ timeout: 5000 });
        await delay(600);
        await shot('57 tri ouvert', 36);
        back();
        await byId('catalog-choice-sheet').waitFor({ state: 'detached', timeout: 5000 });
        assert.equal(await at(), films, 'The sheet closes first, Films stays.');
        const steps = [films];
        const before = await made();
        for (let step = 0; step < 6 && inFront(); step++) {
            back();
            await delay(1500);
            steps.push(inFront() ? await at() : 'the phone');
        }
        assert.equal(steps.at(-1), 'the phone', steps.join(' > '));
        const from = Date.now();
        openIt();
        await until(inFront, Boolean, 'It must come back.');
        const took = Date.now() - from;
        await delay(700);
        await shot('57 rouverte', 36);
        assert.equal(await made(), before, 'It must not start again.');
        return `${steps.join(' > ')}; back in ${took} ms, the same page`;
    });

    await check(71, 'a long press, the link copied', async () => {
        await go(inAccount('vod'));
        await imported();
        const box = await phone.page.locator(CARD).nth(1).boundingBox();
        chosen = (await phone.page.locator(CARD).nth(1).innerText()).trim().split('\n')[0];
        const point = await onScreen(box.x + box.width / 2, box.y + box.height / 3);
        const press = () => shell('input', 'swipe', ...point, ...point, '900');
        press();
        await byId('catalog-card-favorite').waitFor({ timeout: 5000 });
        await delay(400);
        await shot('71 menu', 37);
        await byId('catalog-card-favorite').click();
        await delay(1500);
        press();
        await byId('catalog-card-copy-link').click({ timeout: 5000 });
        await delay(900);
        await shot('71 lien copié', 37);
        const seen = nodes(true).filter((node) => /systemui/.test(node) && /clipboard/i.test(node)).map((node) => /text="([^"]+)"/.exec(node)?.[1]).filter(Boolean);
        const ours = await phone.page.evaluate(() => [...document.querySelectorAll('mat-snack-bar-container, .aurora-toast')].map((one) => one.innerText).join(' | '));
        assert.ok(!/synthetic-secret|\/movie\//.test(seen.join(' ')), `The address shows: ${seen}`);
        assert.equal(ours, '', 'Only Android says it.');
        return `Android's own bubble says: ${seen.join(' | ') || '(not read, see the picture)'}; none of ours`;
    });

    await check(65, '« Vider les images »', async () => {
        await go('/workspace/settings/phone-app');
        await byId('phone-space').waitFor({ timeout: 10000 });
        await delay(2500);
        const read = () => phone.page.evaluate(() => ['phone-space', 'phone-players', 'phone-log'].map((id) => document.querySelector(`[data-test-id="${id}"]`)?.innerText.replace(/\s+/g, ' ') ?? `(no ${id})`));
        const before = await read();
        await byId('phone-clear-images').click();
        await delay(4000);
        const after = await read();
        await shot('65 app après', 36);
        const kept = await accounts();
        assert.deepEqual(kept, ['Compte de test']);
        await go('/workspace/global-favorites');
        await delay(2500);
        const favorites = await words();
        const film = chosen.replace(/^(FR|EN|DE) - /, '').slice(0, 14).toLowerCase();
        assert.ok(film && favorites.toLowerCase().includes(film), `The favourite (${chosen}) must stay: ${favorites.slice(0, 200)}`);
        return `before: ${before.join(' / ')} — after: ${after[0]} — accounts ${kept}, the favourite is there`;
    });

    await check(85, 'the cast without TMDB', async () => {
        await go(inAccount('vod'));
        await imported();
        await phone.page.locator(CARD).nth(2).click();
        const cast = byId('detail-cast-crew').first();
        await cast.waitFor({ timeout: 20000 });
        await cast.scrollIntoViewIfNeeded();
        await delay(1200);
        await shot('85 acteurs', 37);
        const seen = await cast.evaluate((row) => ({
            text: row.innerText.replace(/\s+/g, ' '),
            buttons: row.querySelectorAll('button, a, [role="button"]').length,
            pictures: row.querySelectorAll('img, .avatar').length,
        }));
        assert.match(seen.text, /Jean Synthétique/);
        assert.equal(seen.buttons, 0, `Nothing to touch: ${JSON.stringify(seen)}`);
        return JSON.stringify(seen);
    });

    await check(69, 'the recent apps', async () => {
        const recents = async (name, api) => {
            await delay(1500);
            key(RECENTS);
            await delay(2500);
            await shot(name, api);
            key(HOME);
            await delay(1000);
            openIt();
            await delay(1500);
        };
        await go('/workspace/sources');
        await byId('account-phone-card').first().waitFor({ timeout: 15000 });
        await recents('69 récentes, Comptes', 36);
        await go(inAccount('vod'));
        await imported();
        await recents('69 récentes, Films', 36);
        return 'two pictures to look at: Comptes, then Films';
    });

    await check(95, '« Préparer »', async () => {
        await go('/workspace/sources');
        await byId('account-phone-card').first().waitFor({ timeout: 15000 });
        const prepare = byId('account-prepare').first();
        await prepare.waitFor({ timeout: 10000 });
        await phone.page.evaluate(() => {
            window.syntheticSaid = [];
            new MutationObserver(() => {
                for (const one of document.querySelectorAll('mat-snack-bar-container, [role="status"], [role="alert"]')) {
                    const text = one.innerText.trim().replace(/\s+/g, ' ');
                    if (text && !window.syntheticSaid.includes(text)) window.syntheticSaid.push(text);
                }
            }).observe(document.body, { childList: true, subtree: true, characterData: true });
        });
        await prepare.click();
        const waits = await prepare.isDisabled();
        await until(() => prepare.isDisabled(), (disabled) => !disabled, 'It must end.', 240);
        await delay(800);
        await shot('95 préparé', 37);
        const said = await phone.page.evaluate(() => window.syntheticSaid);
        const catalogue = byId('account-catalogue').first();
        await catalogue.scrollIntoViewIfNeeded();
        await delay(600);
        await shot('95 catalogue', 37);
        const counts = (await catalogue.innerText()).replace(/\s+/g, ' ');
        assert.ok(said.length, 'A message must say how it ended.');
        assert.match(counts, /\d/, counts);
        return `it waited: ${waits}; said: ${said.join(' | ')}; ${counts}`;
    });

    await check(67, '« Gérer l’espace »', async () => {
        await go('/workspace/dashboard');
        shell('am', 'start', '-W', '-a', 'android.settings.APPLICATION_DETAILS_SETTINGS', '-d', 'package:aurora.app');
        await delay(1500);
        await touch('Storage &amp; cache|Storage|Stockage et cache|Stockage');
        await delay(1500);
        await touch('Manage space|Gérer l.espace');
        await until(inFront, Boolean, 'Aurora must open.');
        await reach();
        await until(at, (path) => path === '/workspace/settings/phone-app', 'Its « L’app » page.');
        await delay(1500);
        await shot('67 l’app', 36);
        assert.deepEqual(await accounts(), ['Compte de test']);
        return `opened on ${await at()}, the account is there`;
    });

    await check(93, 'the lists are kept', async () => {
        await closeApp();
        await openApp();
        const seen = [];
        for (const [tab, name] of [['movies', 'Films'], ['series', 'Séries'], ['live', 'Direct']]) {
            const card = tab === 'live' ? 'app-grid-list mat-card' : CARD;
            await go('/workspace/dashboard');
            await delay(2000);
            await loadingSeen(card);
            await byId(`bottom-tab-${tab}`).click();
            const { loading, first, said } = await looked();
            seen.push(`${name}: first cards ${first} ms, loading screen ${loading ? `YES (${said})` : 'no'}`);
            if (tab === 'movies') await shot('93 Films rouvert', 37);
        }
        await go(inAccount('vod'));
        await imported();
        shell('am', 'start', '-W', '-n', 'aurora.app/fr.aurora.telephone.decodertest.DecoderTestActivity');
        await delay(3000);
        assert.match(front(), /DecoderTest/, 'The trial must open.');
        key(BACK);
        await until(() => /MainActivity/.test(front()), Boolean, 'Back to the app.');
        await loadingSeen(CARD);
        const again = await looked();
        seen.push(`back from the trial: cards ${again.first} ms, loading screen ${again.loading ? 'YES' : 'no'}, on ${await at()}`);
        assert.ok(!seen.join().includes('YES'), seen.join('; '));
        assert.ok(!seen.join().includes('null'), seen.join('; '));
        return seen.join('; ');
    });
});
