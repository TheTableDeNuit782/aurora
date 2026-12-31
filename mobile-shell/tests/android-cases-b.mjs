/** Cases 5, 6 and 7 of TESTS.md, on a real channel and real films in the app (never committed). Takes up to 480 s. */
import {
    CARD, HOME, assert, byId, check, colours, delay, film, front, go, inAccount, key, moves, onScreen, openIt, phone, playFilm, shell, shot,
    tapAt, until, withAccount, withControls,
} from './cases-kit.mjs';

const TILE = 'app-grid-list#live-channel-tiles mat-card.grid-card--tile';
const text = (selector) =>
    phone.page.evaluate((one) => document.querySelector(one)?.textContent?.replace(/\s+/g, ' ').trim() ?? null, selector);
const box = (selector) =>
    phone.page.evaluate((one) => {
        const seen = document.querySelector(one)?.getBoundingClientRect();
        return seen ? { x: seen.x, y: seen.y, width: seen.width, height: seen.height, bottom: seen.bottom } : null;
    }, selector);
const pinned = () => /mode=pinned/.test(shell('dumpsys', 'activity', 'activities'));

await withAccount(async () => {
    await check(7, 'the top of Films, then of Direct', async () => {
        const said = [];
        for (const [name, part, ready] of [['Films', 'vod', CARD], ['Direct', 'live', TILE]]) {
            await go(inAccount(part));
            await phone.page.locator(ready).first().waitFor({ timeout: 40000 });
            await delay(3000);
            const bar = await box('aside.app-rail');
            const wide = await phone.page.evaluate(() => innerWidth);
            const at = [0.03, 0.5, 0.97].flatMap((x) => [[x * wide, bar.bottom - 4], [x * wide, bar.bottom + 4]]);
            const seen = await colours(at);
            const jumps = [0, 2, 4].map((from) => Math.max(...seen[from].map((one, rank) => Math.abs(one - seen[from + 1][rank]))));
            await shot(`7 le haut de ${name}`, undefined, [0, 0.4]);
            said.push(`${name}: bar to ${bar.bottom}, ${JSON.stringify(seen)}, jump ${jumps.join('/')}`);
            if (name === 'Direct') assert.ok(Math.max(...jumps) <= 4, said.join(' ; '));
        }
        return said.join(' ; ');
    });

    await check(5, 'a finger from one channel to the next', async () => {
        await go(inAccount('live'));
        await phone.page.locator(TILE).first().waitFor({ timeout: 40000 });
        await delay(2500);
        await phone.page.locator(TILE).nth(1).click();
        await moves('The channel must play.');
        const NAME = '.live-player-phone__title';
        const BUBBLE = '.player-controls__feedback';
        const first = await text(NAME);
        const video = await phone.page.locator('video').first().boundingBox();
        const finger = async (what, x) =>
            shell('input', 'motionevent', what, ...(await onScreen(video.x + video.width * x, video.y + video.height * 0.3)));
        // Its buttons on the screen first: the name must be read above them.
        await tapAt(video.x + video.width / 2, video.y + video.height * 0.2);
        await delay(500);
        await finger('DOWN', 0.7);
        await finger('MOVE', 0.5);
        await finger('MOVE', 0.3);
        const aimed = await until(() => text(`${BUBBLE} span`), Boolean, 'The next channel must be named.', 12);
        const programme = await text(`${BUBBLE} small`);
        const [bubble, play] = [await box(BUBBLE), await box('.player-controls__play')];
        await shot('5 le doigt posé');
        assert.notEqual(aimed, first);
        assert.ok(programme, 'Its programme must be read too.');
        assert.equal(await text(NAME), first, 'The finger down, the channel stays.');
        await delay(2500);
        assert.equal(await text(`${BUBBLE} span`), aimed, 'Held by the finger, the name stays.');
        assert.ok(play && bubble.bottom <= play.y, `Above Play: ${JSON.stringify([bubble, play])}`);
        await finger('MOVE', 0.5);
        await finger('MOVE', 0.68);
        await finger('UP', 0.68);
        await delay(2500);
        assert.equal(await text(NAME), first, 'Brought back, the channel stays.');
        assert.equal(await text(BUBBLE), null, 'Brought back, nothing is named.');
        await moves('It must play on.');
        await finger('DOWN', 0.7);
        await finger('MOVE', 0.5);
        await finger('MOVE', 0.3);
        await finger('UP', 0.3);
        await until(() => text(NAME), (name) => name === aimed, 'Let go further, the channel changes.');
        await moves('The next channel must play.');
        const on = await until(() => text('.live-player-phone__now'), Boolean, 'Its programme must show.', 40);
        assert.equal(on, programme, 'The programme named is the one on air.');
        await shot('5 levé, la chaîne d’après');
        return `« ${first} » aimed « ${aimed} », « ${programme} », above Play (${Math.round(bubble.bottom)} <= ${Math.round(play.y)}); brought back: stays; let go: changes`;
    });

    await check(6, 'a film closed, Home at once', async () => {
        const said = [];
        for (const [turn, wait] of [0, 0.15, 0.4, 0.9].entries()) {
            await playFilm(turn);
            await delay(1500);
            await withControls(() => byId('inline-player-phone-back').first().click({ timeout: 1500 }));
            await delay(900);
            let how = 'its cross';
            let place = await byId('mini-close').first().boundingBox({ timeout: 1500 }).catch(() => null);
            if (!place) {
                // « ‹ » closes it by itself: played again, and « ‹ » is touched just before Home.
                how = '‹';
                if (!(await film())) await playFilm(turn);
                place = await withControls(async () => {
                    const seen = await byId('inline-player-phone-back').first().boundingBox({ timeout: 1500 });
                    assert.ok(seen);
                    return seen;
                });
            }
            const [x, y] = await onScreen(place.x + place.width / 2, place.y + place.height / 2);
            shell(`input tap ${x} ${y}; sleep ${wait}; input keyevent ${HOME}`);
            await delay(1200);
            const early = pinned();
            await delay(3000);
            const left = pinned();
            const top = front();
            if (turn === 0 || turn === 3 || left) await shot(`6 Accueil, fois ${turn + 1}`);
            said.push(`${turn + 1}: by ${how}, Home ${wait} s after, small window ${early} then ${left}`);
            assert.ok(!left, said.join(' ; '));
            assert.ok(!top.includes('aurora.app'), top);
            openIt();
            await until(
                () => phone.page.evaluate(() => !document.hidden && !document.querySelector('video')).catch(() => false),
                Boolean,
                `Back in the app, no film (${said.join(' ; ')}).`
            );
            await delay(800);
        }
        return said.join(' ; ');
    });
    key(HOME);
});
