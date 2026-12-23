/** Cases 61 and 63 of TESTS.md: a paused film, ten apps opened over it; swiped away (never committed). */
import {
    HOME, assert, at, back, check, delay, film, front, inFront, key, openIt, phone, pid, playFilm, reach, shell, shot, sounds, swipeAway,
    until, withAccount, withControls,
} from './cases-kit.mjs';

await withAccount(async () => {
    await check(61, 'paused, ten apps, reopened', async () => {
        await playFilm(8);
        const place = await at();
        await delay(4000);
        await withControls(() => phone.page.locator('.player-controls__play').first().click({ timeout: 1500 }));
        const paused = await until(film, (value) => value?.paused, 'It must pause.');
        await delay(1500);
        const tellings = [];
        const others = [
            'com.android.settings', 'com.google.android.dialer', 'com.google.android.contacts', 'com.google.android.calendar',
            'com.google.android.deskclock', 'com.android.chrome', 'com.google.android.apps.messaging', 'com.android.camera2',
            'com.google.android.documentsui', 'com.google.android.apps.photos', 'com.google.android.apps.maps', 'com.google.android.youtube',
        ].filter((name) => shell(`pm path ${name} || true`));
        for (const round of ['ten apps', 'closed by Android']) {
            const was = pid();
            key(HOME);
            await delay(2500);
            for (const name of others.slice(0, 10)) {
                shell(`monkey -p ${name} -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1 || true`);
                await delay(round === 'ten apps' ? 1800 : 300);
            }
            key(HOME);
            await delay(1000);
            if (round !== 'ten apps')
                await until(() => (shell('am', 'kill', 'aurora.app'), pid()), (left) => !left, 'Android must close it.');
            openIt();
            await until(inFront, Boolean, 'It must come back.');
            await reach();
            await until(film, Boolean, 'The film must be there.', 80);
            await delay(3000);
            const later = await film();
            assert.equal(await at(), place, 'The same page.');
            assert.ok(later.paused, 'Still paused.');
            assert.ok(Math.abs(later.at - paused.at) < 2, `Its second: ${paused.at} then ${later.at}`);
            assert.equal(sounds(), 0, 'No sound.');
            tellings.push(`${round} (${others.slice(0, 10).length} opened): ${was === pid() ? 'kept open' : 'made again'}, paused at ${paused.at.toFixed(1)} s then ${later.at.toFixed(1)} s, no sound`);
        }
        await shot('61 rouverte', 36);
        const steps = [await at()];
        for (let step = 0; step < 2; step++) {
            back();
            await delay(2500);
            assert.ok(inFront(), `Back ${step + 1}: the app must not close.`);
            steps.push(await at());
            await shot(`61 Retour ${step + 1}`, 36);
        }
        return `${tellings.join('; ')}; Back twice: ${steps.join(' > ')}`;
    });

    await check(63, 'swiped away', async () => {
        if (!inFront()) openIt();
        await delay(1000);
        const place = await at();
        await swipeAway();
        openIt();
        await reach();
        await until(at, (path) => path === '/workspace/dashboard', 'It must start on Home.');
        return `left on ${place}, opens on ${await at()} (${/u0 (\S+)/.exec(front())?.[1] ?? ''})`;
    });
});
