/** Never committed (TESTS.md, the six boxes a window can try, 1 Jan 2027): the categories, the small player over « Enregistrer », and the films kept on the phone
 * (their card, its « Pause », without internet, on the Wi-Fi alone), each by a real finger. What is seen is said, and photographed. Takes up to 900 s. */
import {
    API, CARD, adb, assert, byId, check, closeApp, delay, film, filmSize, filmsAsked, footColours, forgetShots, go, imported, inAccount, inFront, moves, nodes,
    openApp, pace, phone, playFilm, reverseOff, reverseOn, shell, shot, swipeAway, tapAt, touch, until, withAccount, withControls,
} from './cases-kit.mjs';

const began = Date.now();
const LONGEST = 800000;
/** The second time (1 Jan 2027, 03:45): A, C and D were right on both phones. */
const PLAYED = ['G', 'B'];
const said = (text) => console.log(`SEEN ${text}`);
const flat = (text) => String(text ?? '').replace(/[\s\u00a0\u202f]+/g, ' ').trim();
const tried = (what) => {
    try {
        return what();
    } catch (error) {
        return said(`not done: ${flat(error.message).slice(0, 200)}`);
    }
};
const shade = (what) => shell('cmd', 'statusbar', what);
const wifi = (on) => shell('svc', 'wifi', on ? 'enable' : 'disable');
const plane = (on) => shell('cmd', 'connectivity', 'airplane-mode', on ? 'enable' : 'disable');

/** A real finger in the middle of it, once it is still and nothing is over it. */
async function finger(locator, what) {
    const one = locator.first();
    await one.waitFor({ state: 'visible', timeout: 25000 });
    const middle = () =>
        one.evaluate((node) => {
            const box = node.getBoundingClientRect();
            const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
            const hit = document.elementFromPoint(x, y);
            return { x, y, free: !!hit && (node.contains(hit) || hit.contains(node)), over: hit ? `${hit.tagName}.${hit.className}`.slice(0, 90) : 'the edge' };
        });
    if (!(await middle()).free) await one.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    let spot = await middle();
    for (let turn = 0; turn < 12; turn++) {
        await delay(150);
        const now = await middle();
        const still = Math.abs(now.x - spot.x) + Math.abs(now.y - spot.y) < 1;
        spot = now;
        if (still && turn > 0) break;
    }
    assert.ok(spot.free, `${what} is under ${spot.over}`);
    await tapAt(spot.x, spot.y);
    return [Math.round(spot.x), Math.round(spot.y)];
}

// ------------------------------------------------------------------ the films
const order = (what) =>
    phone.page.evaluate(async (body) => (await fetch('/api/films', { method: 'POST', body })).json(), JSON.stringify(what));
const list = async () => (await order({ do: 'list' })).films;
const row = async (id) => (await list()).find((one) => one.id === id);
const number = (one) => String(one.xtreamId);
/** What the phone itself asked of this film: the page reads its first seconds ahead. */
const asks = (one) => filmsAsked.filter(({ film: which, page }) => which === number(one) && !page);
const far = (one) => Math.max(0, ...asks(one).map(({ to }) => to));
const told = (one) => asks(one).map(({ from, to, done }) => `${from}>${to}${done ? ' whole' : ''}`).join(', ');
const slow = () => Math.ceil(filmSize() / 240);

/** The page of a film, then « Télécharger »: its line in the list. */
async function ask(rank, then = async () => undefined) {
    const before = new Set((await list()).map(({ id }) => id));
    await go(inAccount('vod'));
    await imported();
    // The same ranks each time, whatever category was chosen before.
    const all = await byId('catalog-category-pill').evaluateAll((pills) => {
        const one = pills.find(({ dataset }) => !dataset.categoryId);
        if (one && !one.classList.contains('is-chosen')) one.click();
        return one?.innerText.trim() ?? 'none';
    });
    await delay(800);
    await imported();
    await finger(phone.page.locator(CARD).nth(rank), `film ${rank} of « ${all} »`);
    const start = byId('vod-download-start').first();
    await start.waitFor({ state: 'visible', timeout: 30000 });
    await until(() => start.isEnabled(), Boolean, '« Télécharger » must be ready.');
    await finger(start, '« Télécharger »');
    await then();
    return until(async () => (await list()).find(({ id }) => !before.has(id)), Boolean, `Film ${rank} must be in the list.`, 80);
}
/** Nothing under way, the app in front, for the next one. */
async function settle() {
    pace.all = 0;
    pace.of = {};
    shade('collapse');
    if (!phone.device || !inFront()) await openApp();
    await until(list, (all) => all.every(({ status }) => status !== 'queued' && status !== 'downloading'), 'The films must be done.', 200);
}
const tab = async (which) => {
    await go('/workspace/downloads');
    await finger(byId(`downloads-tab-${which}`), which);
    await delay(900);
};
const line = (one) => byId(`download-queue-item-${one.id}`).first();
/** Android asks once, at the first « Télécharger » since the app opened. */
let agreed = false;
const allowed = async () => {
    if (API < 33 || agreed) return;
    await until(() => written().find(({ text }) => /^(Autoriser|Allow)$/i.test(text)), Boolean, 'Android must ask about the notifications.', 30);
    await touch('Autoriser|Allow');
    agreed = true;
};

/** From now on: what each finger lands on, where the buttons of the lines are then, and each time the page moves by itself. */
const watchFingers = () =>
    phone.page.evaluate(() => {
        window.syntheticFingers = [];
        if (window.syntheticWatched) return;
        window.syntheticWatched = true;
        const place = (box) => [box.x, box.y, box.width, box.height].map(Math.round).join(',');
        const buttons = () =>
            [...document.querySelectorAll('[data-test-id^="download-queue-item-"] :is([data-test-action="resume"],[data-test-action="pause"])')].map(
                (one) => `${one.dataset.testAction}${one.disabled ? ' off' : ''} ${place(one.getBoundingClientRect())}`
            );
        for (const kind of ['pointerdown', 'pointercancel', 'click'])
            addEventListener(
                kind,
                ({ target, timeStamp, clientX, clientY }) =>
                    window.syntheticFingers.push({
                        kind,
                        at: Math.round(timeStamp),
                        to: [clientX, clientY].map(Math.round),
                        on: target?.closest?.('[data-test-action]')?.dataset.testAction ?? `${target?.nodeName}.${String(target?.className ?? '').slice(0, 40)}`,
                        buttons: buttons(),
                    }),
                { capture: true }
            );
        new PerformanceObserver((entries) => {
            for (const { startTime, sources } of entries.getEntries())
                window.syntheticFingers.push({
                    kind: 'moved',
                    at: Math.round(startTime),
                    what: sources.slice(0, 2).map(({ node, previousRect, currentRect }) => `${node?.nodeName}.${String(node?.className ?? '').slice(0, 30)} ${place(previousRect)} > ${place(currentRect)}`),
                    slow: !!document.querySelector('[data-test-id="downloads-throughput-slow"]'),
                });
        }).observe({ type: 'layout-shift' });
    });
const fingers = (size) => phone.page.evaluate(() => window.syntheticFingers.splice(0)).then((all) => JSON.stringify(all).slice(0, size));
/** A finger on this button of its line, and again if nothing came of it in 5 s: how many were needed. What a missed one landed on is said, and seen. */
async function press(one, action, right) {
    for (let turn = 1; turn <= 3; turn++) {
        if (turn > 1 && right(await row(one.id))) {
            said(`B « ${action} » came, but after 5 s`);
            return turn - 1;
        }
        await fingers(0);
        const aimed = await finger(line(one).locator(`[data-test-action="${action}"]:visible`), `« ${action} »`);
        for (let wait = 0; wait < 20; wait++) {
            if (right(await row(one.id))) return turn;
            await delay(250);
        }
        said(`B MISSED « ${action} », finger ${turn} aimed at ${aimed}: ${await fingers(1400)}`);
        await shot(`B ${action} missed ${turn} ${Date.now() % 100000}`);
    }
    return assert.fail(`« ${action} » did nothing, three times.`);
}

// ------------------------------------------------------------------- its card
const written = () =>
    nodes().map((node) => {
        const box = /bounds="\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]"/.exec(node).slice(1).map(Number);
        const text = (/ text="([^"]*)"/.exec(node)?.[1] ?? '').replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code))).replace(/&amp;/g, '&');
        return { text: flat(text), opens: node.includes('android:id/expand_button'), at: [(box[0] + box[2]) >> 1, (box[1] + box[3]) >> 1] };
    });
/** The shade down, its card unfolded: what it says, and its « Pause ». It stays down, for the picture. */
async function card(one) {
    const title = flat(one.title);
    let texts = [];
    for (let turn = 0; turn < 12; turn++) {
        shade('expand-notifications');
        await delay(900);
        const all = written();
        texts = all.map(({ text }) => text).filter(Boolean);
        const name = all.find(({ text }) => text.length > 6 && title.startsWith(text.replace(/…$/, '')));
        const pause = all.find(({ text }) => /^Pause$/i.test(text));
        if (name && pause) return { texts, pause: pause.at };
        const away = ({ at }) => Math.abs(at[1] - name.at[1]);
        const [folded] = name ? all.filter(({ opens }) => opens).sort((a, b) => away(a) - away(b)) : [];
        if (folded) shell('input', 'tap', ...folded.at.map(String));
        await delay(600);
    }
    return assert.fail(`The card of « ${title} » is not there. On the screen: ${texts.join(' / ')}`);
}

// ------------------------------------------------------------- what a finger does
/** From the finger lifted: when each of these is there (`text`: when its words are others), and all that moved by itself. */
const look = (marks) =>
    phone.page.evaluate((wanted) => {
        const words = (css) => document.querySelector(css)?.innerText ?? '';
        const before = Object.fromEntries(Object.entries(wanted).map(([name, { css }]) => [name, words(css)]));
        const seen = { up: null, at: {}, moved: [] };
        window.syntheticLook = seen;
        addEventListener('pointerup', (event) => (seen.up = event.timeStamp), { capture: true, once: true });
        new PerformanceObserver((entries) => {
            for (const entry of entries.getEntries())
                seen.moved.push({
                    at: entry.startTime,
                    size: entry.value,
                    what: entry.sources.slice(0, 3).map(({ node, previousRect: from, currentRect: to }) => `${node?.nodeName}.${String(node?.className ?? '').slice(0, 40)} ${[from.x, from.y, from.width, from.height].map(Math.round)} > ${[to.x, to.y, to.width, to.height].map(Math.round)}`),
                });
        }).observe({ type: 'layout-shift' });
        const end = performance.now() + 12000;
        const turn = () => {
            for (const [name, { css, text }] of Object.entries(wanted)) {
                if (seen.at[name] !== undefined) continue;
                const box = document.querySelector(css)?.getBoundingClientRect();
                if (box && box.width * box.height > 0 && (!text || words(css) !== before[name])) seen.at[name] = performance.now();
            }
            if (performance.now() < end) requestAnimationFrame(turn);
        };
        requestAnimationFrame(turn);
    }, marks);
const looked = () =>
    phone.page.evaluate(() => {
        const { up, at, moved } = window.syntheticLook;
        return {
            up: up !== null,
            at: Object.fromEntries(Object.entries(at).map(([name, when]) => [name, Math.round(when - up)])),
            moved: moved.filter(({ at: when }) => when >= up).map(({ at: when, size, what }) => `${Math.round(when - up)} ms ${size.toFixed(4)} ${what.join(' ; ')}`),
        };
    });
const both = (id) => `:is([data-test-id="${id}"],[data-testid="${id}"])`;

const boxes = () =>
    phone.page.evaluate(() => {
        const drawn = (node) => {
            if (!node) return null;
            const at = node.getBoundingClientRect();
            if (at.width * at.height > 0) return at;
            for (const child of node.children) {
                const one = drawn(child);
                if (one) return one;
            }
            return null;
        };
        const of = (css) => {
            const at = drawn(document.querySelector(css));
            return at && { x: Math.round(at.x), y: Math.round(at.y), w: Math.round(at.width), h: Math.round(at.height) };
        };
        const save = document.querySelector('[data-test-id="settings-unsaved-bar"] [data-test-id="save-settings"]');
        const at = save?.getBoundingClientRect();
        const points = at ? [[0.5, 0.5], [0.05, 0.2], [0.95, 0.2], [0.05, 0.8], [0.95, 0.8]].map(([x, y]) => [at.x + at.width * x, at.y + at.height * y]) : [];
        return {
            mini: of('app-inline-player-mini'),
            bar: of('[data-test-id="settings-unsaved-bar"]'),
            save: of('[data-test-id="settings-unsaved-bar"] [data-test-id="save-settings"]'),
            free: points.filter(([x, y]) => save.contains(document.elementFromPoint(x, y))).length,
            page: `${innerWidth}x${innerHeight}`,
        };
    });
const meet = (a, b) => a && b && a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

/** A finger on the line of time, at this part of the film. */
async function seek(part) {
    const place = () => phone.page.evaluate(() => { const video = document.querySelector('video'); return video ? video.currentTime / video.duration : -1; });
    await withControls(async () => {
        const bar = phone.page.locator('app-player-timeline').first();
        await bar.waitFor({ state: 'visible', timeout: 1500 });
        const inner = bar.locator('input[type="range"], [role="slider"]').first();
        const box = await ((await inner.count()) ? inner : bar).boundingBox();
        await tapAt(box.x + box.width * part, box.y + box.height / 2);
        await until(place, (now) => Math.abs(now - part) < 0.08, `A finger at ${part} must take the film there.`, 12);
    });
    await moves(`The film must go on from ${part}.`);
    return (await film()).at.toFixed(0);
}

const CASES = {
    E: ['l. 13, the categories of Live, then another one of Films', async () => {
        await finger(byId('bottom-tab-live'), 'Live');
        await byId('context-drawer-toggle').first().waitFor({ state: 'visible', timeout: 30000 });
        await delay(3000);
        const open = 'app-workspace-shell-context-sidebar.drawer-open .category-item';
        await look({ open: { css: open } });
        await finger(byId('context-drawer-toggle'), '« Catégories »');
        await until(() => phone.page.locator(open).count(), (count) => count > 0, 'The categories must open.');
        // A simulated phone draws later than its page changes.
        await delay(800);
        await shot('E1 the categories of Live');
        await delay(1500);
        const live = await looked();
        said(`E live ${JSON.stringify(live).slice(0, 900)}`);
        await finger(byId('context-category-page-back'), 'back');
        await delay(800);
        await finger(byId('bottom-tab-movies'), 'Films');
        await imported();
        await delay(1500);
        const pills = await byId('catalog-category-pill').evaluateAll((all) => all.map((one) => ({ id: one.dataset.categoryId, chosen: one.classList.contains('is-chosen'), text: one.innerText.trim() })));
        said(`E pills ${JSON.stringify(pills)}`);
        // The last one: the first film of « Tout » is the first of « FR | Action » too.
        const other = pills.filter(({ id, chosen }) => id && !chosen).at(-1);
        assert.ok(other, 'Another category must be there.');
        const pill = `${both('catalog-category-pill')}[data-category-id="${other.id}"]`;
        // Its films in sight, under the pills.
        await phone.page.locator(pill).first().evaluate((node) => {
            node.style.scrollMarginTop = '190px';
            node.scrollIntoView({ block: 'start', inline: 'center' });
        });
        await delay(1200);
        await shot('E2 before');
        await look({ lit: { css: `${pill}.is-chosen` }, films: { css: CARD, text: true } });
        await finger(phone.page.locator(pill), other.text);
        await until(() => phone.page.locator(`${pill}.is-chosen`).count(), (count) => count > 0, 'It must light up.');
        await delay(800);
        await shot('E3 just after');
        await delay(2000);
        const films = await looked();
        said(`E films ${JSON.stringify(films).slice(0, 900)}`);
        await shot('E4 two seconds after');
        assert.ok(live.up && films.up && films.at.films !== undefined, 'Its films must come.');
        return `live open at ${live.at.open} ms, ${live.moved.length} moves ; « ${other.text} » lit at ${films.at.lit} ms, its films at ${films.at.films} ms, ${films.moved.length} moves`;
    }],
    F: ['l. 15, the small player over « Enregistrer »', async () => {
        await playFilm(0);
        await phone.page.locator('[data-testid="inline-player-phone-back"]').first().evaluate((one) => one.click());
        await phone.page.locator('app-inline-player-mini').first().waitFor({ state: 'attached', timeout: 15000 });
        await go('/workspace/settings/playback');
        // « Les sous-titres quand le son est coupé » is not on a phone (settings-playback-section.component.html).
        const toggle = byId('show-captions-toggle').locator('button');
        await toggle.first().waitFor({ state: 'visible', timeout: 30000 });
        await delay(1500);
        const before = await boxes();
        said(`F the foot of the screen, at rest: ${await footColours()}`);
        await shot('F0 the small player at rest');
        await finger(toggle, 'a setting');
        await until(boxes, ({ bar }) => bar, 'The bar must come.');
        await delay(1200);
        const over = await boxes();
        said(`F before ${JSON.stringify(before)}`);
        said(`F with the bar ${JSON.stringify(over)}`);
        await shot('F1 the small player and the bar');
        assert.ok(over.mini, 'The small player must be there.');
        assert.ok(!meet(over.mini, over.bar) && !meet(over.mini, over.save), 'The small player must be off the bar.');
        assert.equal(over.free, 5, '« Enregistrer » must be free, its corners too.');
        assert.ok(over.mini.y + over.mini.h <= over.bar.y, 'The small player must be above the bar.');
        await finger(phone.page.locator('[data-test-id="settings-unsaved-bar"] [data-test-id="save-settings"]'), '« Enregistrer »');
        await until(boxes, ({ bar }) => !bar, 'Saved, the bar must go.', 80);
        await delay(1500);
        const after = await boxes();
        said(`F saved ${JSON.stringify(after)}`);
        said(`F the foot of the screen, saved: ${await footColours()}`);
        await shot('F2 saved');
        assert.ok(after.mini && Math.abs(after.mini.y - before.mini.y) < 3 && Math.abs(after.mini.x - before.mini.x) < 3, 'It must be back at its place.');
        await moves('The film must still play.');
        return `small player ${before.mini.y} > ${over.mini.y} (the bar from ${over.bar.y}) > ${after.mini.y}`;
    }, async () => {
        // A film that plays would keep the account's only place from the films that come.
        await closeApp();
        await openApp();
    }],
    A: ['l. 29, a film goes on without the app', async () => {
        pace.all = slow();
        const first = await ask(0, async () => {
            if (API < 33) return;
            await until(() => written().find(({ text }) => /^(Autoriser|Allow)$/i.test(text)), Boolean, 'Android must ask about the notifications.', 30);
            await shot('A1 the question');
            await touch('Autoriser|Allow');
        });
        said(`A its line ${JSON.stringify(first).slice(0, 600)}`);
        const second = await ask(1);
        await until(() => far(first), (bytes) => bytes > filmSize() * 0.02, 'The first film must come.', 200);
        said(`A asked ${JSON.stringify(filmsAsked.slice(-4)).slice(0, 500)}`);
        await swipeAway();
        const gone = far(first);
        const { texts } = await card(first);
        await shot('A2 its card, the app swiped away');
        said(`A card ${texts.join(' / ').slice(0, 500)}`);
        shade('collapse');
        const later = far(first);
        assert.ok(later > gone, `It must go on without the app: ${gone} then ${later}.`);
        assert.ok(texts.some((text) => /\d.* (sur|of) \d/.test(text)), 'The card must say how much has come.');
        assert.ok(texts.some((text) => /(En attente|Waiting) ?: 1/.test(text)), 'The card must say how many wait.');
        pace.all = 0;
        await until(() => [first, second].map((one) => asks(one).at(-1)?.done === true), (all) => all.every(Boolean), 'Both must come whole, the app away.', 300);
        said(`A asked, first ${told(first)} ; second ${told(second)}`);
        await openApp();
        await until(list, (all) => [first, second].every(({ id }) => all.find((one) => one.id === id)?.status === 'completed'), 'Both must be done.', 120);
        await tab('disk');
        const cards = await until(() => phone.page.locator('.download-library__card').allInnerTexts(), (all) => all.length > 1, 'Both must be on the phone.');
        await delay(1200);
        await shot('A3 on the phone');
        return `${gone} bytes as it was swiped, ${later} then ; on the phone: ${cards.map(flat).join(' | ')}`;
    }],
    B: ['l. 31, « Pause » on its card', async () => {
        pace.all = slow();
        const first = await ask(2, allowed);
        const second = await ask(3);
        await until(() => far(first), (bytes) => bytes > filmSize() * 0.03, 'The first film must come.', 200);
        await tab('active');
        await watchFingers();
        const { texts, pause } = await card(first);
        await shot('B1 its card');
        said(`B card ${texts.join(' / ').slice(0, 400)}`);
        shell('input', 'tap', ...pause.map(String));
        // Shut at once, the shade takes the touch back before the button has it.
        await delay(1200);
        shade('collapse');
        await until(list, (all) => all.find(({ id }) => id === first.id)?.status === 'paused' && all.find(({ id }) => id === second.id)?.status === 'downloading', 'The first must stop, the second must start.', 160);
        const stopped = (await row(first.id)).bytesDownloaded;
        const asked = asks(first).length;
        await until(async () => flat(await line(first).innerText()), (text) => text.includes('En pause'), 'The page must say it.');
        await delay(1000);
        await shot('B2 paused, the other comes');
        said(`B since its card: ${await fingers(900)}`);
        let missed = (await press(first, 'resume', ({ status }) => status !== 'paused')) - 1;
        pace.of[number(second)] = 0;
        const again = await until(() => asks(first)[asked], Boolean, 'It must be asked again.', 240);
        await delay(1500);
        await shot('B3 it comes again');
        // In the page alone, six times: a finger missed is counted.
        const rounds = [];
        for (let round = 1; round <= 6; round++) {
            const stops = await press(first, 'pause', ({ status }) => status === 'paused');
            await delay(700);
            const comes = await press(first, 'resume', ({ status }) => status !== 'paused');
            await until(() => row(first.id), ({ status }) => status === 'downloading', 'It must come again.', 80);
            await delay(1500);
            rounds.push(`${stops}+${comes}`);
            missed += stops + comes - 2;
        }
        said(`B fingers by round ${rounds.join(' ')}, ${missed} missed in all ; the last ones: ${await fingers(700)}`);
        pace.all = 0;
        await until(() => row(first.id), (one) => one.status === 'completed', 'It must come whole.', 200);
        const whole = (await row(first.id)).bytesDownloaded;
        said(`B asked, first ${told(first)} ; second ${told(second)}`);
        assert.ok(again.from > 0 && Math.abs(again.from - stopped) < filmSize() * 0.02, `It must go on from ${stopped}, not ${again.from}.`);
        assert.equal(whole, filmSize(), 'Whole.');
        assert.equal(missed, 0, 'No finger may miss.');
        return `stopped at ${stopped}, asked again from ${again.from}, whole at ${whole}, 13 fingers, none missed`;
    }],
    // Not a box: played alone, by ../6.31 (the list must not move as the rate goes under half the record and back).
    G: ['the warning of a low rate', async () => {
        const [fast, low] = [Math.ceil(filmSize() / 50), Math.ceil(filmSize() / 400)];
        pace.all = fast;
        const one = await ask(4, allowed);
        await tab('active');
        await until(() => far(one), (bytes) => bytes > filmSize() * 0.12, 'It must come, for a record.', 200);
        const told = () => phone.page.evaluate(() => !!document.querySelector('[data-test-id="downloads-throughput-slow"]'));
        const place = () => line(one).evaluate((node) => Math.round(node.getBoundingClientRect().y * 10) / 10);
        const places = [];
        for (let round = 1; round <= 3; round++)
            for (const [name, speed, right] of [['told', low, true], ['silent', fast, false]]) {
                pace.all = speed;
                await until(told, (now) => now === right, `The warning must be ${name}.`, 120);
                await delay(600);
                places.push([name, await place()]);
                await delay(300);
                if (round === 1) await shot(`G ${name}`);
            }
        said(`G the film's line, from the top: ${places.map(([name, y]) => `${name} ${y}`).join(', ')}`);
        const heights = places.map(([, y]) => y);
        assert.ok(Math.max(...heights) - Math.min(...heights) < 1, `The list moves by ${(Math.max(...heights) - Math.min(...heights)).toFixed(1)} points.`);
        return `the list stays at ${heights[0]}, six times`;
    }],
    C: ['l. 33, a film without internet', async () => {
        if (!(await list()).some(({ status }) => status === 'completed')) {
            const one = await ask(0);
            await until(() => row(one.id), ({ status }) => status === 'completed', 'A film must be there.', 200);
        }
        await closeApp();
        plane(true);
        reverseOff();
        try {
            const before = filmsAsked.length;
            await openApp();
            await tab('disk');
            const one = phone.page.locator('.download-library__card').first();
            await one.waitFor({ state: 'visible', timeout: 20000 });
            await delay(1500);
            const poster = await one.evaluate((node) => { const image = node.querySelector('.download-library__artwork-button img'); return image ? `${image.naturalWidth}x${image.naturalHeight}` : 'none'; });
            await shot('C1 in airplane mode');
            said(`C airplane ${shell('settings', 'get', 'global', 'airplane_mode_on')}, its poster ${poster}, ${flat(await one.innerText())}`);
            await finger(one.locator('.download-library__artwork-button'), 'its poster');
            await byId('offline-play').first().waitFor({ state: 'visible', timeout: 20000 });
            await delay(1200);
            await shot('C2 its page');
            await finger(byId('offline-play'), '« Lire »');
            await moves('It must play without internet.');
            const start = (await film()).at.toFixed(0);
            await shot('C3 it plays');
            const places = [await seek(0.5), await seek(0.1), await seek(0.96)];
            await shot('C4 near its end');
            const end = await until(
                () => phone.page.evaluate(() => { const video = document.querySelector('video'); return video ? { at: video.currentTime, left: video.duration - video.currentTime, ended: video.ended } : { gone: true }; }),
                (now) => now.gone || now.ended || now.left < 0.6,
                'It must reach its end.',
                240
            );
            await delay(1500);
            await shot('C5 at its end');
            assert.ok(/^[1-9]\d*x[1-9]/.test(poster), `Its poster must be there: ${poster}`);
            assert.equal(filmsAsked.length, before, 'Nothing was asked of the provider.');
            return `from ${start} s, then ${places.join(' s, ')} s, its end ${JSON.stringify(end)}`;
        } finally {
            plane(false);
            reverseOn();
        }
    }, async () => {
        await closeApp();
        await openApp();
    }],
    D: ['l. 35, on the Wi-Fi alone', async () => {
        const toggle = () => byId('phone-wifi-only').locator('button').first();
        const set = async (on) => {
            await go('/workspace/settings/phone-app');
            await toggle().waitFor({ state: 'visible', timeout: 30000 });
            if ((await toggle().getAttribute('aria-checked')) !== String(on)) await finger(toggle(), '« Wi-Fi seulement »');
            await until(() => toggle().getAttribute('aria-checked'), (now) => now === String(on), `The setting must be ${on}.`);
        };
        await set(true);
        await delay(800);
        await shot('D1 the setting');
        try {
            pace.all = slow();
            const one = await ask(4);
            await until(() => far(one), (bytes) => bytes > filmSize() * 0.03, 'On the Wi-Fi, it must come.', 240);
            await tab('active');
            shell('svc', 'data', 'enable');
            wifi(false);
            const from = Date.now();
            const words = await until(async () => flat(await line(one).innerText()), (text) => text.includes('Il attend le Wi-Fi, puis continuera tout seul.'), 'It must say that it waits.', 160);
            const waited = Date.now() - from;
            await delay(1000);
            await shot('D2 it waits for the Wi-Fi');
            said(`D ${waited} ms after: ${words}`);
            const quiet = asks(one).length;
            await delay(15000);
            assert.equal(asks(one).length, quiet, 'Nothing by the mobile data.');
            const stopped = (await row(one.id)).bytesDownloaded;
            wifi(true);
            const back = Date.now();
            const again = await until(() => asks(one)[quiet], Boolean, 'The Wi-Fi back, it must go on by itself.', 400);
            const took = Date.now() - back;
            await delay(1500);
            await shot('D3 the Wi-Fi is back');
            pace.all = 0;
            await until(() => row(one.id), ({ status }) => status === 'completed', 'It must come whole.', 200);
            said(`D asked ${told(one)}`);
            assert.ok(again.from > 0, `It must go on from ${stopped}, not ${again.from}.`);
            return `stopped at ${stopped}, asked again from ${again.from}, ${took} ms after the Wi-Fi came back`;
        } finally {
            wifi(true);
            await set(false);
        }
    }],
};

// Asked again, as on his phone: before the app opens, for it ends the app.
tried(() => shell('pm', 'revoke', 'aurora.app', 'android.permission.POST_NOTIFICATIONS'));
tried(() => shell('pm', 'clear-permission-flags', 'aurora.app', 'android.permission.POST_NOTIFICATIONS', 'user-set', 'user-fixed'));
if (API >= 37) tried(() => shell('pm', 'grant', 'aurora.app', 'android.permission.ACCESS_LOCAL_NETWORK'));
wifi(true);
shell('svc', 'data', 'enable');
await withAccount(async () => {
    forgetShots();
    said(`Android ${API}, a film of ${filmSize()} bytes, the app open at ${Math.round((Date.now() - began) / 1000)} s`);
    for (const id of PLAYED) {
        const [title, body, after] = CASES[id];
        if (Date.now() - began > LONGEST) {
            said(`case ${id} not played: ${Math.round((Date.now() - began) / 1000)} s already`);
            continue;
        }
        await check(id, title, body);
        try {
            await after?.();
            await settle();
        } catch (error) {
            said(`after ${id}: ${flat(error.message).slice(0, 300)}`);
            await closeApp();
            await openApp();
        }
    }
    said(`crashes: ${adb('shell', 'logcat', '-b', 'crash', '-d').split('\n').filter((one) => one.includes('aurora')).slice(0, 3).join(' / ') || 'none'}`);
});
