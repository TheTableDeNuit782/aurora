/** Cases 75 and 81 of TESTS.md: the largest letters, a pasted title (never committed). */
import { CARD, assert, at, check, closeApp, delay, go, inAccount, openApp, phone, reach, shell, shot, until, withAccount } from './cases-kit.mjs';

const names = () =>
    phone.page.evaluate(() =>
        [...document.querySelectorAll('app-search-results app-content-card, app-search-results [data-test-id^="search-phone-channel-"]')]
            .map((one) => one.innerText.trim().split('\n')[0])
            .slice(0, 6)
    );

await withAccount(async () => {
    await check(81, 'a pasted title', async () => {
        const seen = [];
        for (const text of ['Mission : Impossible - Dead Reckoning Partie 1 (2023)', 'mission impossible']) {
            const from = Date.now();
            await go(`${inAccount('search')}?q=${encodeURIComponent(text)}`);
            const first = await until(names, (list) => list.length > 0, 'It must be found.');
            seen.push(`« ${text} » in ${Date.now() - from} ms: ${first.slice(0, 3).join(' | ')}`);
            assert.match(first[0], /Mission : Impossible/, seen.join('; '));
        }
        await shot('81 recherche', 37);
        return seen.join('; ');
    });

    await check(75, 'the largest letters', async () => {
        const large = [];
        const look = (name) =>
            phone.page.evaluate((screen) => {
                const wide = innerWidth;
                const seen = [];
                const shown = (one) => {
                    const box = one.getBoundingClientRect();
                    return box.width > 0 && box.height > 0 && box.bottom > 0 && box.top < innerHeight && getComputedStyle(one).visibility === 'visible';
                };
                const scrolls = (one) => {
                    for (let up = one.parentElement; up; up = up.parentElement)
                        if (/(auto|scroll)/.test(getComputedStyle(up).overflowX) && up.scrollWidth > up.clientWidth) return true;
                    return false;
                };
                for (const one of document.querySelectorAll('button, a, [role="button"], [role="switch"], input')) {
                    if (!shown(one) || scrolls(one)) continue;
                    const box = one.getBoundingClientRect();
                    if (box.right > wide + 1 || box.left < -1) seen.push(`out: ${(one.innerText || one.getAttribute('aria-label') || one.tagName).trim().slice(0, 30)}`);
                }
                for (const one of document.querySelectorAll('body *')) {
                    if (one.children.length || !one.textContent.trim() || !shown(one)) continue;
                    const style = getComputedStyle(one);
                    if (one.scrollWidth > one.clientWidth + 1 && one.clientWidth && style.overflowX !== 'visible')
                        seen.push(`${style.textOverflow === 'ellipsis' ? 'dots' : 'cut'}: ${one.textContent.trim().slice(0, 30)}`);
                }
                return `${screen} [letters ${getComputedStyle(document.body).fontSize}, ${document.documentElement.scrollWidth}/${wide}]: ${[...new Set(seen)].slice(0, 6).join(', ') || 'nothing'}`;
            }, name);
        const everywhere = async (picture) => {
            const seen = [];
            for (const [name, path] of [
                ['Accueil', '/workspace/dashboard'],
                ['Films', inAccount('vod')],
                ['Fiche', null],
                ['Séries', inAccount('series')],
                ['Direct', inAccount('live')],
                ['Recherche', `${inAccount('search')}?q=voyage`],
                ['Favoris', '/workspace/global-favorites'],
                ['Réglages', '/workspace/settings/overview'],
                ['Général', '/workspace/settings/general'],
                ['L’app', '/workspace/settings/phone-app'],
                ['Comptes', '/workspace/sources'],
            ]) {
                if (path) await go(path);
                else await phone.page.locator(CARD).nth(2).click({ timeout: 15000 });
                await delay(2500);
                seen.push(await look(name));
                if (picture && !['Séries', 'Favoris', 'Général'].includes(name)) await shot(`75 ${name}`, 37);
            }
            return seen;
        };
        shell('settings', 'put', 'system', 'font_scale', '2.0');
        shell('wm', 'size', '1080x2340');
        shell('wm', 'density', '450');
        try {
            await delay(2000);
            await closeApp();
            await openApp();
            large.push(...(await everywhere(true)));
        } finally {
            shell('settings', 'put', 'system', 'font_scale', '1.0');
        }
        await delay(2000);
        await reach();
        await go('/workspace/dashboard');
        await delay(2000);
        const usual = await look('Accueil, normal');
        shell('wm', 'size', 'reset');
        shell('wm', 'density', 'reset');
        console.log(`SEEN case 75: ${[...large, usual].join(' // ').slice(0, 2600)}`);
        assert.ok(!large.join().includes('out:') && !large.join().includes('cut:'), 'Something is cut or out, see the line above.');
        return `nothing cut nor out of the screen, ${await at()}`;
    });
});
