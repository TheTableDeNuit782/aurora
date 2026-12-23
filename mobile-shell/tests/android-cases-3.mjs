/** Cases 77 and 79 of TESTS.md: French only, Home (never committed). */
import {
    CARD, assert, byId, check, closeApp, delay, go, imported, inAccount, openApp, phone, shot, withAccount, words,
} from './cases-kit.mjs';

/** By their words too: the app may show a title without its mark. */
const FOREIGN = /[^\n]*(\b(EN|DE) - |long journey|lange Reise)[^\n]*/g;
const foreign = async () => [...new Set((await words()).match(FOREIGN) ?? [])];
const search = async (text) => {
    await go(`${inAccount('search')}?q=${encodeURIComponent(text)}`);
    await delay(3500);
};
const names = () =>
    phone.page.evaluate(() =>
        [...document.querySelectorAll('app-search-results app-content-card, app-search-results [data-test-id^="search-phone-channel-"]')]
            .map((one) => one.innerText.trim().split('\n')[0])
            .slice(0, 6)
    );
const frenchOnly = async (on) => {
    await go('/workspace/settings/general');
    const toggle = phone.page.locator('[data-test-id="show-french-content-only-toggle"] [role="switch"]');
    await toggle.waitFor({ timeout: 15000 });
    if ((await toggle.getAttribute('aria-checked')) !== String(on)) await toggle.click();
    await delay(1500);
    assert.equal(await toggle.getAttribute('aria-checked'), String(on));
};

await withAccount(async () => {
    await check(79, 'Home, its five titles', async () => {
        await go('/workspace/dashboard');
        await byId('dashboard-hero').first().waitFor({ timeout: 30000 });
        const titles = new Set();
        for (const end = Date.now() + 62000; Date.now() < end; await delay(1000)) {
            const title = await phone.page.evaluate(() => {
                const top = document.querySelector('[data-test-id="dashboard-hero"]');
                return (top?.querySelector('h1, h2, [class*="title"]') ?? top)?.textContent.trim().replace(/\s+/g, ' ').slice(0, 60);
            });
            if (title) titles.add(title);
        }
        const rows = () =>
            phone.page.evaluate(() => ({
                dots: document.querySelectorAll('[data-test-id="dashboard-hero-dot"]').length,
                rows: [...document.querySelectorAll('[data-test-id^="dashboard-"][data-test-id$="-rail"]')].map(
                    (row) => `${row.querySelector('h2, h3')?.textContent.trim() ?? row.dataset.testId} (${row.querySelectorAll('.rail__card').length})`
                ),
            }));
        const first = await rows();
        await shot('79 Accueil', 37);
        await closeApp();
        await openApp();
        await byId('dashboard-hero').first().waitFor({ timeout: 15000 });
        await delay(500);
        const again = await rows();
        await shot('79 Accueil rouvert', 37);
        const said = `${titles.size} titles in a minute (${[...titles].join(' | ')}); ${JSON.stringify(first)}; reopened: ${JSON.stringify(again)}`;
        assert.equal(first.dots, 5, said);
        assert.ok(/Nouveaux films/i.test(first.rows.join()) && /Nouvelles séries/i.test(first.rows.join()), said);
        assert.deepEqual(again.rows, first.rows, said);
        return said;
    });

    await check(77, 'French only', async () => {
        const seen = [];
        for (const on of [true, false]) {
            const before = await phone.page.evaluate(() => performance.timeOrigin);
            await frenchOnly(on);
            await search('journey');
            const journey = await names();
            await search('Reise');
            const reise = await names();
            await search('voyage');
            const found = await names();
            const others = await foreign();
            await shot(`77 recherche ${on ? 'coché' : 'décoché'}`, 37);
            await go(inAccount('vod'));
            await imported();
            await phone.page.locator(CARD).first().click();
            await byId('vod-primary-action').first().waitFor({ timeout: 20000 });
            await delay(2500);
            await phone.page.evaluate(() => document.querySelector('app-similar-titles, [class*="similar"], [data-test-id*="similar"]')?.scrollIntoView({ block: 'center' }));
            await delay(1500);
            await shot(`77 fiche ${on ? 'coché' : 'décoché'}`, 37);
            const sheet = await foreign();
            const now = await phone.page.evaluate(() => performance.timeOrigin);
            assert.equal(now, before, 'The app must not load again.');
            seen.push({ on, journey, reise, found, others, sheet });
            if (on) assert.deepEqual([...journey, ...reise, ...found, ...others, ...sheet].filter((name) => /^(EN|DE) - |long journey|lange Reise/.test(name)), [], JSON.stringify(seen));
            else assert.ok(/long journey/.test(journey.join()) && /lange Reise/.test(reise.join()), JSON.stringify(seen));
        }
        return JSON.stringify(seen);
    });
});
