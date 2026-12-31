/** Never committed (3.33, P10 and P9): a film plays; fingers come from the four edges of the screen, upright then lying, in full screen. Does the film jump, or
 * shrink, when the finger only wanted Android? Then two apps share the screen, and « full screen » is asked there. Takes up to 420 s. */
import {
    FR, HOME, adb, assert, check, delay, forgetShots, front, inFront, key, moves, openIt, phone, playFilm, reach, shell, shot, until, withAccount, withControls,
} from './cases-kit.mjs';

const system = (name, value) => shell('settings', 'put', 'system', name, String(value));
const state = () =>
    phone.page.evaluate(() => {
        const video = document.querySelector('video');
        const box = video?.getBoundingClientRect();
        return {
            path: location.pathname.split('/').slice(4).join('/'),
            whole: document.fullscreenElement !== null,
            page: `${innerWidth}x${innerHeight}`,
            ...(video && { at: Number(video.currentTime.toFixed(1)), paused: video.paused, box: [box.x, box.y, box.width, box.height].map(Math.round).join(' ') }),
        };
    });
const focus = () => /mCurrentFocus=.*?(\S+)\}/.exec(shell('dumpsys', 'window', 'displays'))?.[1]?.split('/').pop() ?? 'nothing';
const small = ({ box }, { page }) => !box || Number(box.split(' ')[2]) < Number(page.split('x')[0]) * 0.7;

/** The small player made big, by a finger on it: its buttons come with a touch, and go by themselves. */
async function enlarge() {
    const expand = phone.page.locator('[data-testid="mini-expand"]');
    if (!(await expand.count())) await phone.page.locator('app-inline-player-mini').click({ timeout: 5000 });
    await expand.click({ timeout: 5000 });
    await until(state, (now) => now.box && !small(now, now), 'The film must be big again.');
}
/** The film big again, whatever the finger before did. */
async function again() {
    shell('cmd', 'statusbar', 'collapse');
    if (!inFront()) openIt();
    await delay(700);
    const now = await state();
    if (now.at === undefined) await playFilm(0);
    else if (small(now, now)) await enlarge();
    if ((await state()).paused) await phone.page.evaluate(() => void document.querySelector('video').play().catch(() => undefined));
    await moves('The film must go on.');
}
const [SHORT, LONG] = /(\d+)x(\d+)/.exec(shell('wm', 'size').split('\n').pop()).slice(1).map(Number).sort((a, b) => a - b);

/** `times` fingers from one edge to the middle: what each did. */
async function edge(name, wide, high, way, times) {
    const middle = [Math.round(wide / 2), Math.round(high / 2)];
    const from = { top: [middle[0], 1], bottom: [middle[0], high - 2], left: [1, Math.round(high * 0.35)], right: [wide - 2, Math.round(high * 0.35)] }[way];
    const to = way === 'left' || way === 'right' ? [middle[0], from[1]] : middle;
    const seen = [];
    for (let turn = 0; turn < times; turn++) {
        try {
            await again();
        } catch (error) {
            seen.push(`LOST: ${error.message.split('\n')[0].slice(0, 160)}`);
            await shot(`${name} ${way} LOST`);
            await playFilm(0).catch(() => undefined);
            continue;
        }
        const before = await state();
        const began = Date.now();
        shell('input', 'swipe', ...[...from, ...to].map(String), String([120, 250, 400, 250, 700][turn % 5]));
        await delay(900);
        const window = focus();
        const after = await state();
        const went = (Date.now() - began) / 1000;
        const jumped = after.at === undefined ? null : Number((after.at - before.at - went).toFixed(1));
        seen.push(`${window}${small(after, after) ? ' SMALL' : ''}${after.whole === before.whole ? '' : ' FULL SCREEN CHANGED'}${jumped !== null && Math.abs(jumped) > 3 ? ` JUMPED ${jumped}` : ''}${after.paused ? ' paused' : ''}`);
        if (turn === 1) await shot(`${name} ${way}`);
    }
    console.log(`SEEN ${name}, from the ${way}: ${seen.join(' | ')}`);
}

await withAccount(async () => {
    forgetShots();
    console.log(`SEEN navigation_mode ${shell('settings', 'get', 'secure', 'navigation_mode')}, ${SHORT}x${LONG}`);
    system('accelerometer_rotation', 0);
    system('user_rotation', 0);
    try {
        await check('E', 'upright, from the four edges', async () => {
            await playFilm(0);
            console.log(`SEEN upright ${JSON.stringify(await state())}`);
            await edge('upright', SHORT, LONG, 'top', 5);
            await edge('upright', SHORT, LONG, 'bottom', 5);
            await edge('upright', SHORT, LONG, 'left', 3);
            await edge('upright', SHORT, LONG, 'right', 3);
        });
        await check('F', 'lying, from the four edges', async () => {
            await again();
            system('user_rotation', 1);
            await delay(2500);
            console.log(`SEEN lying ${JSON.stringify(await state())}`);
            await shot('lying');
            await edge('lying', LONG, SHORT, 'top', 5);
            await edge('lying', LONG, SHORT, 'bottom', 5);
            await edge('lying', LONG, SHORT, 'left', 3);
            await edge('lying', LONG, SHORT, 'right', 3);
        });
        await check('G', 'two apps on the screen', async () => {
            system('user_rotation', 0);
            await delay(1500);
            await again();
            const task = / t(\d+)/.exec(front())?.[1];
            const wm = (...said) => shell('dumpsys', 'activity', 'service', 'SystemUIService', 'WMShell', ...said);
            const help = wm('help').split('\n').filter((line) => /split|SideStage/i.test(line)).map((line) => line.trim());
            console.log(`SEEN split help: ${help.slice(0, 14).join(' / ') || 'nothing'}`);
            openIt();
            shell('am', 'start', '-W', '-a', 'android.settings.SETTINGS');
            await delay(1500);
            console.log(`SEEN split said: ${wm('splitscreen', 'moveToSideStage', task, '0').slice(0, 200)}`);
            await delay(3000);
            const split = await state();
            console.log(`SEEN split ${JSON.stringify(split)}, focus ${focus()}`);
            await shot('G two apps');
            assert.ok(Number(split.page.split('x')[1]) < 700, `The screen must be shared: ${split.page}`);
            await phone.page.evaluate(() => void document.querySelector('video')?.play().catch(() => undefined));
            await withControls(() => phone.page.getByRole('button', { name: FR.EMBEDDED_MPV.PLAYER.ENTER_FULLSCREEN }).first().click({ timeout: 1500 }));
            await delay(2500);
            console.log(`SEEN split, full screen asked ${JSON.stringify(await state())}, focus ${focus()}`);
            await shot('G full screen asked');
            await until(state, ({ at }) => at > 0, 'The film must still be there.');
            const fallen = adb('shell', 'logcat', '-b', 'crash', '-d').split('\n').filter((line) => line.includes('aurora')).slice(0, 3);
            return `crashes: ${fallen.join(' / ') || 'none'}`;
        });
    } finally {
        system('user_rotation', 0);
        system('accelerometer_rotation', 1);
        if (!inFront()) openIt();
        await reach().catch(() => undefined);
    }
    key(HOME);
});
