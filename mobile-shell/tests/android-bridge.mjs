/** Never committed (3.33, the two doubts of « bords » 0017). H: a film plays, a finger goes home, ten times: is the small window of Android black, and for how
 * long? G: two apps share the screen, « full screen » is asked, each try told: does the click arrive late, or never? Takes up to 300 s. */
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import {
    API, FR, HOME, assert, check, delay, forgetShots, front, inFront, key, moves, openIt, phone, playFilm, reach, serial, shell, shot, tapAt, until, withAccount,
} from './cases-kit.mjs';

const system = (name, value) => shell('settings', 'put', 'system', name, String(value));
const state = () =>
    phone.page.evaluate(() => {
        const video = document.querySelector('video');
        const box = video?.getBoundingClientRect();
        return {
            whole: document.fullscreenElement !== null,
            page: `${innerWidth}x${innerHeight}`,
            ...(video && { at: Number(video.currentTime.toFixed(1)), paused: video.paused, box: [box.x, box.y, box.width, box.height].map(Math.round).join(' ') }),
        };
    });
const small = ({ box, page }) => !box || Number(box.split(' ')[2]) < Number(page.split('x')[0]) * 0.7;

/** The film big and moving again, whatever came before. */
async function again() {
    if (!inFront()) openIt();
    await delay(700);
    const now = await state();
    if (now.at === undefined) await playFilm(0);
    else if (small(now)) {
        const expand = phone.page.locator('[data-testid="mini-expand"]');
        if (!(await expand.count())) await phone.page.locator('app-inline-player-mini').click({ timeout: 5000 });
        await expand.click({ timeout: 5000 });
        await until(state, (then) => then.box && !small(then), 'The film must be big again.');
    }
    if ((await state()).paused) await phone.page.evaluate(() => void document.querySelector('video').play().catch(() => undefined));
    await moves('The film must go on.');
}

/** Where Android puts the small window (438 to 1037 across, 1524 to 1828 down on both phones): how much of it is the film, pure black, or something else. */
function smallWindow() {
    const raw = execFileSync(join(process.env.ANDROID_HOME, 'platform-tools/adb'), ['-s', serial, 'exec-out', 'screencap'], {
        timeout: 20000,
        maxBuffer: 64 * 1024 * 1024,
    });
    const wide = raw.readUInt32LE(0);
    const high = raw.readUInt32LE(4);
    const start = raw.length - wide * high * 4;
    let film = 0;
    let black = 0;
    let all = 0;
    for (let y = 1570; y < 1800; y += 5)
        for (let x = 480; x < 1000; x += 5) {
            const at = start + (y * wide + x) * 4;
            const most = Math.max(raw[at], raw[at + 1], raw[at + 2]);
            all++;
            if (most > 120) film++;
            else if (most < 5) black++;
        }
    return { film: Math.round((film / all) * 100), black: Math.round((black / all) * 100) };
}

await withAccount(async () => {
    forgetShots();
    system('accelerometer_rotation', 0);
    system('user_rotation', 0);
    try {
        await check('H', 'home by a finger, the small window looked at', async () => {
            await playFilm(0);
            let kept = 0;
            const longest = [];
            for (let turn = 0; turn < 10; turn++) {
                await again();
                shell('input', 'swipe', '540', '2398', '540', '1200', '250');
                const up = Date.now();
                const seen = [];
                while (Date.now() - up < 4500) {
                    const from = Date.now() - up;
                    const { film, black } = smallWindow();
                    seen.push({ from, to: Date.now() - up, film, black });
                    if (black > 60 && from > 500 && kept < 3) await shot(`H black ${turn} at ${from} ms (${++kept})`);
                }
                const dark = seen.filter(({ black }) => black > 60);
                longest.push(dark.length ? dark.at(-1).to - dark[0].from : 0);
                console.log(`SEEN home ${turn}: ${seen.map(({ from, film, black }) => `${from}ms film ${film}% black ${black}%`).join(' | ')}`);
                if (turn === 0) await shot('H home');
            }
            return `Android ${API}, black for (ms, by turn): ${longest.join(' ')}`;
        });
        await check('G', 'two apps on the screen, full screen asked', async () => {
            await again();
            const task = / t(\d+)/.exec(front())?.[1];
            openIt();
            shell('am', 'start', '-W', '-a', 'android.settings.SETTINGS');
            await delay(1500);
            shell('dumpsys', 'activity', 'service', 'SystemUIService', 'WMShell', 'splitscreen', 'moveToSideStage', task, '0');
            await delay(3000);
            const split = await state();
            console.log(`SEEN split ${JSON.stringify(split)}`);
            assert.ok(Number(split.page.split('x')[1]) < 700, `The screen must be shared: ${split.page}`);
            await phone.page.evaluate(() => void document.querySelector('video')?.play().catch(() => undefined));
            const ask = async (name, wanted) => {
                for (let attempt = 0; attempt < 6 && (await state()).whole !== wanted; attempt++) {
                    const button = phone.page.getByRole('button', { name }).first();
                    const box = await phone.page.locator('video').first().boundingBox();
                    await tapAt(box.x + box.width * 0.5, box.y + box.height * 0.2);
                    await delay(400);
                    const there = await button.isVisible();
                    if (attempt === 0) await shot(`G ${name}`);
                    const from = Date.now();
                    const said = await button.click({ timeout: 6000 }).then(
                        () => 'clicked',
                        (error) => error.message.replace(/\s+/g, ' ').slice(0, 300)
                    );
                    console.log(`SEEN « ${name} » ${attempt}: there ${there}, ${Date.now() - from} ms, ${said}, then ${JSON.stringify(await state())}`);
                    await delay(1000);
                }
                await until(state, ({ whole }) => whole === wanted, `« ${name} » must be obeyed.`, 12);
            };
            await ask(FR.EMBEDDED_MPV.PLAYER.ENTER_FULLSCREEN, true);
            await delay(1500);
            await shot('G full screen');
            await ask(FR.EMBEDDED_MPV.PLAYER.EXIT_FULLSCREEN, false);
            await moves('The film must still play.');
            return JSON.stringify(await state());
        });
        await check('M', 'the limit of memory, the app and its page', async () => {
            const said = shell('am memory-limiter status 2>&1 || true');
            console.log(`SEEN memory-limiter: ${said.replace(/\s+/g, ' ').slice(0, 1800) || 'nothing'}`);
            console.log(`SEEN processes: ${shell('ps -A -o PID,UID,RSS,NAME').split('\n').filter((line) => /aurora|webview|sandboxed/i.test(line)).join(' | ')}`);
            const known = shell('dumpsys activity processes').split('\n').filter((line) => /memory.?limit|memcg|MemoryLimiter/i.test(line));
            return known.map((line) => line.trim()).slice(0, 8).join(' / ') || 'dumpsys says nothing of a limit';
        });
    } finally {
        system('accelerometer_rotation', 1);
        if (!inFront()) openIt();
        await reach().catch(() => undefined);
    }
    key(HOME);
});
