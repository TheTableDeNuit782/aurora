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
    /** Where a finger touches this button: null while it is not there, or hidden. */
    const spot = (id) =>
        phone.page.evaluate((one) => {
            const button = document.querySelector(`[data-test-id="${one}"], [data-testid="${one}"]`);
            if (!button) return null;
            const { x, y, width, height } = button.getBoundingClientRect();
            const top = document.elementFromPoint(x + width / 2, y + height / 2);
            return top && button.contains(top) ? { x: x + width / 2, y: y + height / 2 } : null;
        }, id);
    const small = () =>
        phone.page.evaluate(() => {
            const seen = document.querySelector('video')?.getBoundingClientRect();
            return Boolean(seen) && seen.width < innerWidth * 0.8;
        });
    /** The picture is touched until this button shows. */
    const shown = async (id, enough = async () => false) => {
        for (let attempt = 0; attempt < 10; attempt++) {
            const at = await spot(id);
            if (at || (await enough())) return at;
            const seen = await phone.page.locator('video').first().boundingBox();
            if (seen) await tapAt(seen.x + seen.width * 0.5, seen.y + seen.height * 0.2);
            await delay(450);
        }
        return null;
    };
    /** What the page and Android say of a film that does not start; then « Lecture » by hand. */
    const stuck = async (name) => {
        const state = await phone.page.evaluate(() => {
            const video = document.querySelector('video');
            return video && { at: video.currentTime, paused: video.paused, ready: video.readyState, net: video.networkState, error: video.error?.message ?? null, src: String(video.currentSrc).slice(0, 60), seen: document.visibilityState, focus: document.hasFocus() };
        }).catch((error) => String(error).slice(0, 100));
        console.log(`SEEN stuck ${name}: ${JSON.stringify(state)} ; front ${front().trim().slice(0, 120)}`);
        await shot(`${name} en pause`);
        const log = shell('logcat', '-d', '-t', '6000').split('\n')
            .filter((line) => /TvShell|PhoneFilm|FilmPlayer|AudioFocus|MediaFocusControl|chromium|ExoPlayer|MediaCodec.*(rror|ail)|AndroidRuntime|ANR/.test(line)).slice(-40);
        console.log(`SEEN stuck ${name}, Android:\n${log.map((line) => line.slice(6, 260)).join('\n')}`);
        await withControls(() => byId('player-controls-play').first().click({ timeout: 1500 })).catch((error) => console.log(`SEEN stuck ${name}: no button (${String(error).slice(0, 120)})`));
        await delay(4000);
        console.log(`SEEN stuck ${name}, « Lecture » touched: ${JSON.stringify(await film())}`);
    };
    const plays = async (rank, name) => {
        await playFilm(rank).catch(async (error) => {
            await stuck(name);
            throw new Error(`${name}: ${error.message}`);
        });
        await delay(1500);
    };
    const closed = (title, first) => check(6, title, async () => {
        const said = [];
        for (const [turn, wait] of [0, 0.15, 0.4, 0.9].entries()) {
            const name = `6 ${title}, fois ${turn + 1}`;
            await plays(first + turn, name);
            const back = await shown('inline-player-phone-back', small);
            if (back) await tapAt(back.x, back.y);
            await until(small, Boolean, `${name}: « ‹ » must leave its small player.`, 20);
            await delay(900);
            // Its buttons are there once it is touched.
            const cross = await shown('mini-close');
            assert.ok(cross, `${name}: no cross on the small player.`);
            const [x, y] = await onScreen(cross.x, cross.y);
            shell(`input tap ${x} ${y}; sleep ${wait}; input keyevent ${HOME}`);
            await delay(1200);
            const early = pinned();
            await delay(3000);
            const left = pinned();
            const top = front();
            if (turn === 0 || turn === 3 || left) await shot(`6 Accueil, ${first + turn}`);
            said.push(`${turn + 1}: Home ${wait} s after its cross, small window ${early} then ${left}`);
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
    await closed('first', 0);
    await closed('once more', 8);
    key(HOME);
});
