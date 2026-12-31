/** Never committed: what is seen between two channels on the phone (4.25). The screen is filmed while a finger slides to the next one, three times.
 * For each picture filmed: its time, then for 20 bands from top to bottom, how many tenths are in bright colours. The page's own player says when it
 * lets the old channel go, and when the new one's first picture is there. Takes up to 300 s. */
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    HOME, adb, asked, assert, check, delay, film, forgetShots, go, inAccount, key, moves, onScreen, phone, serial, shell, shot, withAccount,
} from './cases-kit.mjs';

const ffmpeg = createRequire(import.meta.url)('ffmpeg-static');
const TILE = 'app-grid-list#live-channel-tiles mat-card.grid-card--tile';
const [WIDE, HIGH, BANDS] = [60, 140, 20];
const FILMED = '/sdcard/aurora-chaines.mp4';

/** In the page: what its players say, and the finger, each with its millisecond. */
function listen() {
    const said = (window.syntheticSaid = []);
    const say = (what) => said.push([Math.round(performance.now()), what]);
    for (const name of ['loadstart', 'emptied', 'loadedmetadata', 'loadeddata', 'playing', 'waiting', 'error'])
        document.addEventListener(name, (event) => event.target instanceof HTMLVideoElement && say(name), true);
    document.addEventListener(
        'loadeddata',
        ({ target }) => target instanceof HTMLVideoElement && target.requestVideoFrameCallback?.(() => say('PICTURE')),
        true
    );
    for (const name of ['pointerdown', 'pointerup', 'pointercancel']) document.addEventListener(name, () => say(name), true);
}

/** Every picture of the film of the screen: its time, and where bright colours are. */
function read(movie) {
    const err = join(tmpdir(), 'aurora-chaines.txt');
    const args = ['-hide_banner', '-i', movie, '-vsync', '0', '-vf', `scale=${WIDE}:${HIGH}:flags=area,showinfo`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1'];
    const out = execFileSync('sh', ['-c', `"$0" "$@" 2> "${err}"`, ffmpeg, ...args], { maxBuffer: 512 * 1024 * 1024 });
    const said = execFileSync('cat', [err], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
    const tall = HIGH / BANDS;
    return [...said.matchAll(/pts_time:([\d.]+)/g)].map((one, picture) => {
        const bands = Array.from({ length: BANDS }, (_, band) => {
            let bright = 0;
            for (let dot = band * tall * WIDE; dot < (band + 1) * tall * WIDE; dot++) {
                const from = picture * WIDE * HIGH * 3 + dot * 3;
                const [r, g, b] = out.subarray(from, from + 3);
                if (Math.max(r, g, b) - Math.min(r, g, b) > 110) bright++;
            }
            return Math.min(9, Math.round((bright * 10) / (tall * WIDE)));
        });
        return { number: picture, at: Number(one[1]), bands: bands.join(''), amount: bands.reduce((sum, value) => sum + value, 0) };
    });
}
/** The stretches without the picture's colours, between two that have them. */
function darkOnes(pictures) {
    const full = Math.max(...pictures.map(({ amount }) => amount));
    const runs = [];
    let from = -1;
    pictures.forEach(({ amount }, number) => {
        if (amount < full * 0.25) {
            if (from < 0 && number > 0) from = number;
        } else {
            if (from > 0) runs.push([from, number]);
            from = -1;
        }
    });
    return runs;
}

await withAccount(async () => {
    forgetShots();
    await check('Z', 'from a channel to the next one, by a finger', async () => {
        await go(inAccount('live'));
        await phone.page.locator(TILE).first().waitFor({ timeout: 40000 });
        await delay(2000);
        await phone.page.locator(TILE).nth(1).click();
        await moves('The channel must play.');
        await delay(3000);
        await shot('A chaîne');
        await phone.page.evaluate(listen);
        const filming = spawn(join(process.env.ANDROID_HOME, 'platform-tools/adb'), ['-s', serial, 'shell', 'screenrecord', '--bit-rate', '20M', '--time-limit', '40', FILMED]);
        const ended = new Promise((resolve) => filming.once('close', resolve));
        await delay(3000);
        for (let turn = 1; turn <= 3; turn++) {
            const box = await phone.page.locator('video').first().boundingBox();
            const y = box.y + box.height * 0.3;
            const [from, to] = [await onScreen(box.x + box.width * 0.75, y), await onScreen(box.x + box.width * 0.3, y)];
            shell('input', 'swipe', ...from, ...to, '350');
            await delay(8000);
            console.log(`SEEN turn ${turn}: ${JSON.stringify(await film())}, asked ${asked.filter((one) => one.startsWith('/live/')).map((one) => one.split('/').pop()).join(' ')}`);
        }
        const said = await phone.page.evaluate(() => window.syntheticSaid);
        const start = said[0]?.[0] ?? 0;
        console.log(`SEEN the page: ${said.map(([ms, what]) => `${ms - start} ${what}`).join(' | ')}`);
        await ended;
        const movie = join(tmpdir(), 'aurora-chaines.mp4');
        adb('pull', FILMED, movie);
        const pictures = read(movie);
        let last = '';
        const kept = pictures.filter(({ bands }) => bands !== last && ((last = bands), true));
        console.log(`SEEN ${pictures.length} pictures\n${kept.map(({ at, bands }) => `SEEN ${at.toFixed(3)} s ${bands}`).slice(0, 110).join('\n')}`);
        const dark = darkOnes(pictures);
        for (const [from, to] of dark.slice(0, 5)) {
            console.log(`SEEN no channel from ${pictures[from].at.toFixed(2)} to ${pictures[to].at.toFixed(2)} s: ${(pictures[to].at - pictures[from].at).toFixed(2)} s, ${to - from} pictures`);
            for (const number of new Set([from - 1, from, Math.floor((from + to - 1) / 2), to - 1])) {
                const name = `${pictures[number].at.toFixed(2).padStart(5, '0')} s.png`;
                execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', movie, '-vsync', '0', '-vf', `select=eq(n\\,${number})`, '-frames:v', '1', join(process.env.SHOTS ?? tmpdir(), name)]);
            }
        }
        assert.ok(said.filter(([, what]) => what === 'PICTURE').length >= 3, 'Three channels must have come.');
        return `${dark.length} stretches without a channel`;
    });
    key(HOME);
});
