/** Cases 89 and 113 of TESTS.md: a channel while the screen is off, the Wi-Fi of a hotel (never committed). */
import { createServer } from 'node:http';
import {
    HOME, SLEEP, WAKE, asked, assert, at, byId, check, closeApp, delay, film, forgetAsked, front, go, inAccount, key, moves, nodes, openApp,
    openIt, phone, shell, shot, until, withAccount,
} from './cases-kit.mjs';

const wifi = (on) => shell('svc', 'wifi', on ? 'enable' : 'disable');
const mobileData = (on) => shell('svc', 'data', on ? 'enable' : 'disable');
const saver = (on) => shell('cmd', 'netpolicy', 'set', 'restrict-background', String(on));
const airplane = (on) => shell('cmd', 'connectivity', 'airplane-mode', on ? 'enable' : 'disable');
const network = () => phone.page.evaluate(() => window.AuroraPhone.network);

/** A hotel: every address answers its own page, until the guest has given a room number. */
let signed = false;
const hotel = createServer((request, response) => {
    if (signed) return response.writeHead(204).end();
    return response.end('<html><body><h1>Hotel. Your room number, please.</h1></body></html>');
});
const lookAt = (url) => {
    for (const name of ['captive_portal_http_url', 'captive_portal_https_url'])
        if (url) shell('settings', 'put', 'global', name, url);
        else shell('settings', 'delete', 'global', name);
};

await withAccount(async () => {
    await check(89, 'a channel, the screen off a minute', async () => {
        await go(inAccount('live'));
        const tile = phone.page.locator('app-grid-list#live-channel-tiles mat-card.grid-card--tile').first();
        await tile.waitFor({ timeout: 30000 });
        await tile.click();
        await moves('The channel must play.');
        await delay(3000);
        await shot('89 chaîne avant', 36);
        const before = await film();
        forgetAsked();
        const off = Date.now();
        key(SLEEP);
        await delay(60000);
        key(WAKE);
        shell('wm', 'dismiss-keyguard');
        await delay(500);
        if (!/aurora\.app/.test(front())) openIt();
        const back = Date.now();
        await moves('It must play again by itself.');
        const wait = Date.now() - back;
        await delay(2000);
        await shot('89 chaîne après', 36);
        const after = await film();
        assert.ok(asked.some((what) => what.startsWith('/live/')), 'It must be asked for anew: that is the live one.');
        return `at ${before.at.toFixed(0)} s, off ${((back - off) / 1000).toFixed(0)} s, plays again ${wait} ms after, asked anew (its own clock: ${after.at.toFixed(0)} s), on ${await at()}`;
    });

    await check(113, 'the Wi-Fi of a hotel', async () => {
        await new Promise((resolve) => hotel.listen(0, resolve));
        await closeApp();
        lookAt(`http://10.0.2.2:${hotel.address().port}/generate_204`);
        wifi(false);
        mobileData(false);
        await delay(2000);
        wifi(true);
        await delay(4000);
        await openApp();
        await until(network, (value) => value?.state === 'signIn', 'A hotel wants its own page first.', 120);
        const banner = byId('network-offline-banner').first();
        await banner.waitFor({ timeout: 10000 });
        const said = (await banner.innerText()).replace(/\s+/g, ' ');
        await delay(500);
        await shot('113 Wi-Fi d’hôtel', 36);
        await banner.locator('button').first().click();
        await delay(5000);
        const opened = front();
        await shot('113 ouvrir le Wi-Fi', 36);
        const screen = nodes().map((node) => /text="([^"]+)"/.exec(node)?.[1]).filter(Boolean).slice(0, 6).join(' | ');
        // The guest signs: every address answers as the Internet does, and Android looks again.
        signed = true;
        key(HOME);
        await delay(1000);
        lookAt(null);
        shell('cmd connectivity reevaluate 100 >/dev/null 2>&1; true');
        wifi(false);
        await delay(1500);
        wifi(true);
        openIt();
        await until(network, (value) => value?.state === 'internet', 'The Internet must be back.', 160);
        await until(() => byId('network-offline-banner').count(), (count) => count === 0, 'The banner must go by itself.');
        assert.match(said, /Ce Wi-Fi demande d’abord que tu t’y connectes/);
        assert.match(said, /Ouvrir le Wi-Fi/);
        return `« ${said} »; its button opens ${/u0 (\S+)/.exec(opened)?.[1]} (${screen}); signed, the banner goes by itself`;
    });
    for (const left of [() => lookAt(null), () => mobileData(true), () => wifi(true), () => saver(false), () => airplane(false), () => hotel.close(), () => hotel.closeAllConnections()]) {
        try {
            left();
        } catch (error) {
            console.log(`Not given back: ${error.message}`);
        }
    }
});
