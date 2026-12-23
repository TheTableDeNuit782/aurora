/** Cases 59, 83, 87 of TESTS.md: a real film in the app's own player (never committed). */
import {
    FR, HOME, RECENTS, assert, at, back, byId, check, delay, film, held, inFront, key, moves, openIt, phone, pinAnswer, playFilm,
    shell, shot, tapAt, until, withAccount, withControls,
} from './cases-kit.mjs';

const lock = () => withControls(() => byId('inline-player-lock').first().click({ timeout: 1500 }));
const locked = () => byId('inline-player-lock-layer').count();
const unlock = async () => {
    for (let attempt = 0; attempt < 8 && (await locked()); attempt++) {
        const { width, height } = await film();
        await tapAt(width / 2, height * 0.3);
        await delay(400);
        await byId('inline-player-unlock').first().click({ timeout: 1500 }).catch(() => undefined);
        await delay(500);
    }
    assert.equal(await locked(), 0, 'Our round must open it.');
};
const turn = (quarter) => shell('settings', 'put', 'system', 'user_rotation', String(quarter));

await withAccount(async () => {
    shell('settings', 'put', 'system', 'accelerometer_rotation', '0');
    turn(0);

    await check(59, 'the lock, then Back', async () => {
        await playFilm(0);
        await lock();
        const asked = await pinAnswer('cancel');
        const place = await at();
        const before = await film();
        back();
        await delay(1500);
        back();
        await delay(1500);
        assert.ok(inFront(), 'The app must stay.');
        assert.equal(await at(), place, 'The page must stay.');
        assert.equal(await locked(), 1, 'It must still be locked.');
        await moves('The film must go on.');
        const after = await film();
        assert.deepEqual([after.width, after.height], [before.width, before.height]);
        await shot('59 verrouillé après Retour', 36);
        await unlock();
        return `Android asked: ${asked === true}; from ${before.at.toFixed(1)} s to ${after.at.toFixed(1)} s, still locked, on ${place}`;
    });

    await check(83, 'the lock, « OK » to Android', async () => {
        await lock();
        assert.ok(await pinAnswer('ok'), 'Android must ask.');
        await until(held, (mode) => mode === 'PINNED', 'Android must hold the app.');
        const from = (await film()).at;
        const done = [];
        for (const [name, act] of [
            ['Home', () => key(HOME)],
            ['the recent apps', () => key(RECENTS)],
            ['Back', back],
            ['turned', () => turn(1)],
        ]) {
            act();
            await delay(2500);
            assert.ok(inFront(), `${name}: the app must stay.`);
            assert.equal(await locked(), 1, `${name}: still locked.`);
            const now = await film();
            assert.ok(!now.paused, `${name}: the film must go on.`);
            done.push(`${name} ${now.at.toFixed(0)} s`);
        }
        await shot('83 tenu, tourné', 36);
        turn(0);
        await delay(1500);
        await unlock();
        await until(held, (mode) => mode === 'NONE', 'Our round must let it go.');
        key(HOME);
        await until(inFront, (on) => !on, 'Home must work again.');
        openIt();
        await until(inFront, Boolean, 'Back in the app.');
        return `from ${from.toFixed(0)} s: ${done.join(', ')}; the round opens it, Home works again`;
    });

    await check(87, 'the small window', async () => {
        await delay(1500);
        if ((await film())?.paused !== false) await playFilm(4);
        const { width, at: from } = await film();
        const label = FR.EMBEDDED_MPV.PLAYER.ENTER_PICTURE_IN_PICTURE;
        await withControls(() => phone.page.locator(`button[aria-label="${label}"]`).first().click({ timeout: 1500 }));
        const small = await until(film, (value) => value && value.width < width, 'The small window must open.');
        await moves('It must play on in it.');
        await delay(1500);
        await shot('87 petite fenêtre', 36);
        const after = await film();
        assert.ok(after.at - from < 40 && after.at > from, JSON.stringify([from, after]));
        openIt();
        await until(film, (value) => value && value.width === width, 'Back in the app.');
        assert.equal((await film()).paused, false, 'Not cut on the way back.');
        return `${width} points wide, then ${small.width}; from ${from.toFixed(0)} s to ${after.at.toFixed(0)} s without a stop`;
    });
});
