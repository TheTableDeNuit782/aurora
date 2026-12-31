/** Two cases of TESTS.md, in the app (never committed): the options gone from Settings (#3332), M3U hidden, shown, hidden again (#3309).
 * Takes up to 480 s. */
import {
    CARD, HOME, assert, byId, check, delay, film, forgetShots, go, inAccount, key, moves, phone, playFilm, shot, until, withAccount,
} from './cases-kit.mjs';

const TILE = 'app-grid-list#live-channel-tiles mat-card.grid-card--tile';
const GONE = /Format du flux|Stream Format|Afficher le tableau de bord|Show dashboard|Suspendre les requêtes/i;
const row = (id) => phone.page.locator(`[data-setting-id="${id}"]`);
const toggle = () => phone.page.locator('[data-test-id="show-m3u-playlists-toggle"] [role="switch"]');

/** One page of Settings, there once this row of it is. */
async function settings(part, id) {
    await go(`/workspace/settings/${part}`);
    await row(id).first().waitFor({ timeout: 25000 });
    await delay(1000);
}
const rows = () => phone.page.evaluate(() => [...document.querySelectorAll('[data-setting-id]')].map((one) => one.getAttribute('data-setting-id')));
/** What the page says of M3U: its words seen, the names of its buttons, and « ⋯ », whose panel is closed. */
const saysM3u = () =>
    phone.page.evaluate(() => {
        const named = [...document.querySelectorAll('[aria-label], [placeholder], [title]')]
            .filter((one) => one.getClientRects().length)
            .flatMap((one) => ['aria-label', 'placeholder', 'title'].map((name) => one.getAttribute(name) ?? ''));
        const more = document.querySelector('#rail-more-panel')?.textContent ?? '';
        return [...new Set([...document.body.innerText.split('\n'), ...named, more])]
            .map((line) => line.replace(/\s+/g, ' ').trim())
            .filter((line) => /m3u/i.test(line));
    });
const dialog = () => phone.page.getByRole('dialog');
async function addAccount() {
    await go('/workspace/sources');
    await byId('account-add').first().click({ timeout: 30000 });
    await dialog().locator('[data-test-id="welcome-account"]').waitFor({ timeout: 20000 });
    await delay(1200);
}
async function closeDialog() {
    await phone.page.keyboard.press('Escape');
    await until(() => dialog().count(), (count) => count === 0, 'The dialog must close.');
}
/** Settings, « Général »: its switch touched, then « Enregistrer », as he would. */
async function turn(on) {
    await settings('general', 'show-m3u-playlists');
    assert.equal(await toggle().getAttribute('aria-checked'), String(!on), 'Its switch before the touch.');
    await row('show-m3u-playlists').scrollIntoViewIfNeeded();
    await toggle().click();
    await until(() => toggle().getAttribute('aria-checked'), (is) => is === String(on), 'The switch must move.');
    const save = byId('save-settings').first();
    await save.waitFor({ timeout: 5000 });
    await save.click({ noWaitAfter: true });
    await save.waitFor({ state: 'hidden', timeout: 10000 });
    await delay(800);
}
/** Every screen where M3U could be read, but its own switch: all that says it. */
async function everywhere() {
    const said = {};
    const read = async (name) => {
        const found = await saysM3u();
        if (found.length) said[name] = found;
    };
    for (const [name, path] of [
        ['Accueil', '/workspace/dashboard'],
        ['Films', inAccount('vod')],
        ['Direct', inAccount('live')],
        ['Favoris', '/workspace/global-favorites'],
        ['Historique', '/workspace/global-recent'],
        ['Comptes', '/workspace/sources'],
        ['Réglages', '/workspace/settings'],
    ]) {
        await go(path);
        await until(() => phone.page.evaluate(() => location.pathname), (at) => at.startsWith(path), `${name} must open.`);
        await delay(2500);
        await read(name);
    }
    for (const part of ['appearance', 'playback', 'epg', 'dashboard', 'tmdb', 'phone-app', 'backup', 'about']) {
        await go(`/workspace/settings/${part}`);
        await delay(1800);
        const at = await phone.page.evaluate(() => location.pathname);
        if (!at.endsWith(part)) console.log(`SEEN « ${part} » opened ${at}`);
        await read(`Réglages, ${part}`);
    }
    await addAccount();
    await read('Ajouter un compte');
    await closeDialog();
    return said;
}

await withAccount(async () => {
    forgetShots();
    console.log(`SEEN language ${await phone.page.evaluate(() => `${document.documentElement.lang}, ${innerWidth} x ${innerHeight}`)}`);

    await check('A1', 'the options gone from « Lecture » and « Tableau de bord »', async () => {
        const said = [];
        for (const [part, id, gone] of [['playback', 'show-captions', 'stream-format'], ['dashboard', 'dashboard-hero', 'show-dashboard'], ['general', 'show-m3u-playlists', 'portal-connectivity-guard']]) {
            await settings(part, id);
            const ids = await rows();
            said.push(`${part}: ${ids.join(' ')}`);
            await shot(`A ${part}, en haut`);
            await phone.page.locator('[data-setting-id]').last().scrollIntoViewIfNeeded();
            await delay(600);
            await shot(`A ${part}, en bas`);
            assert.ok(!ids.includes(gone), `${gone} is still there: ${ids}`);
            const words = await phone.page.evaluate(() => document.body.innerText);
            assert.ok(!GONE.test(words), `Still said: ${GONE.exec(words)?.[0]}`);
        }
        console.log(`SEEN rows ${said.join(' ; ')}`);
        return 'none of the three is there, by its row or by its words';
    });
    await check('A2', 'a channel then a film play as before, Home is there', async () => {
        await go('/workspace/dashboard');
        await until(() => phone.page.evaluate(() => location.pathname), (at) => at === '/workspace/dashboard', 'Home must open.');
        await go(inAccount('live'));
        await phone.page.locator(TILE).first().waitFor({ timeout: 40000 });
        await delay(2000);
        await phone.page.locator(TILE).nth(1).click();
        await moves('The channel must play.');
        await shot('A chaîne');
        const channel = await film();
        await go(inAccount('vod'));
        await phone.page.locator(CARD).first().waitFor({ timeout: 40000 });
        await delay(1500);
        await playFilm(2);
        await shot('A film');
        const played = await film();
        return `channel at ${channel.at.toFixed(1)} s, film at ${played.at.toFixed(1)} s`;
    });

    await check('B1', 'M3U off from the start: nothing says it', async () => {
        await settings('general', 'show-m3u-playlists');
        assert.equal(await toggle().getAttribute('aria-checked'), 'false', 'Off from the start.');
        const own = await saysM3u();
        await row('show-m3u-playlists').scrollIntoViewIfNeeded();
        await delay(500);
        await shot('B1 Général, éteint');
        const said = await everywhere();
        await addAccount();
        await shot('B1 Ajouter un compte, éteint');
        const kinds = await byId('welcome-kind-m3u').count();
        await closeDialog();
        assert.deepEqual(said, {}, `Still said: ${JSON.stringify(said)}`);
        assert.equal(kinds, 0, 'No choice between two kinds.');
        return `its own row alone: ${JSON.stringify(own)}`;
    });
    await check('B2', 'switched on: the choice comes back, and « ⋯ », and « Métadonnées »', async () => {
        await turn(true);
        await shot('B2 Général, allumé');
        await addAccount();
        await byId('welcome-kind-xtream').first().waitFor({ timeout: 5000 });
        await byId('welcome-kind-m3u').first().waitFor({ timeout: 5000 });
        await shot('B2 Ajouter un compte, allumé');
        await byId('welcome-kind-m3u').first().click();
        await delay(1000);
        await shot('B2 Ajouter un compte, M3U touché');
        const form = await dialog().innerText();
        await closeDialog();
        const more = await phone.page.evaluate(() => ({
            button: Boolean(document.querySelector('[data-test-id="rail-more"]')?.getClientRects().length),
            tab: document.querySelector('[data-test-id="rail-more-tab-m3u"]')?.textContent.trim() ?? null,
        }));
        await settings('tmdb', 'tmdb-m3u-vod-details');
        assert.match(form, /m3u/i);
        assert.equal(more.tab !== null, true, 'Its page must be under « ⋯ ».');
        return `« ⋯ » ${JSON.stringify(more)}; « Métadonnées » has its row; the form: ${form.replace(/\s+/g, ' ').slice(0, 160)}`;
    });
    await check('B3', 'switched off again: nothing says it any more', async () => {
        await turn(false);
        await shot('B3 Général, éteint de nouveau');
        const said = await everywhere();
        await addAccount();
        await shot('B3 Ajouter un compte, éteint de nouveau');
        const kinds = await byId('welcome-kind-m3u').count();
        await closeDialog();
        assert.deepEqual(said, {}, `Still said: ${JSON.stringify(said)}`);
        assert.equal(kinds, 0, 'No choice between two kinds.');
        return 'nothing left';
    });
    key(HOME);
});
