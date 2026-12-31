/** Never committed: a film in the small player, the keyboard comes and goes, the screen is filmed. How long are the film's colours
 * seen where the page is not? For each picture filmed: its time, then for 20 bands from top to bottom, how many tenths are in bright colours.
 * At the usual speed, then with Android's animations ten times slower (a simulated phone draws one or two pictures a second). Takes up to 480 s. */
import { execFileSync, spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
    HOME, adb, assert, back, byId, check, delay, forgetShots, go, key, phone, playFilm, serial, shell, shot, tapAt, until, withAccount,
    withControls,
} from './cases-kit.mjs';

const ffmpeg = createRequire(import.meta.url)('ffmpeg-static');
const [WIDE, HIGH, BANDS] = [60, 140, 20];
const FILMED = '/sdcard/aurora-clavier.mp4';

const sight = () =>
    phone.page.evaluate(() => ({ seen: Math.round(visualViewport.height), page: innerHeight, held: document.activeElement?.id === 'synthetic-field' }));
const mini = () =>
    phone.page.evaluate(() => {
        const box = document.querySelector('video')?.getBoundingClientRect();
        const how = document.documentElement.getAttribute('data-phone-film');
        return box && { how, x: Math.round(box.x), y: Math.round(box.y), w: Math.round(box.width), h: Math.round(box.height) };
    });

/** Who plays the film (`android`: its answers are set on the element, phone-video.ts), and how far it is. */
const state = () =>
    phone.page.evaluate(() => {
        const video = document.querySelector('video');
        return {
            how: document.documentElement.getAttribute('data-phone-film'),
            android: !!video && Object.prototype.hasOwnProperty.call(video, 'videoWidth'),
            ...(video && { width: video.videoWidth, at: video.currentTime, paused: video.paused, ready: video.readyState, error: video.error?.code ?? null }),
        };
    });
/** No picture is decoded, the page is told: it hands every film over to Android 1.75 s later (html-video-no-picture.ts). */
function noPicture() {
    HTMLVideoElement.prototype.getVideoPlaybackQuality = () => ({
        creationTime: performance.now(),
        totalVideoFrames: 0,
        droppedVideoFrames: 0,
        corruptedVideoFrames: 0,
    });
    return navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0];
}
/** A film seen through the page. One that stays paused at its beginning is asked to play again; one the page plays itself is left for the next. */
async function filmByAndroid() {
    for (const rank of [2, 4, 8, 12]) {
        try {
            await playFilm(rank);
        } catch (error) {
            console.log(`SEEN film ${rank} did not play: ${error.message.slice(0, 200)} ; ${JSON.stringify(await state())}`);
            await phone.page.evaluate(() => void document.querySelector('video')?.play().catch(() => undefined));
        }
        try {
            const seen = await until(state, ({ how, width, at }) => how === 'big' && width > 0 && at > 0, 'Android must show the film.', 40);
            console.log(`SEEN film ${rank} ${JSON.stringify(seen)}`);
            return;
        } catch (error) {
            console.log(`SEEN film ${rank}: ${error.message.slice(0, 400)}`);
            await shot(`film ${rank} KO`);
        }
    }
    assert.fail('No film was shown by Android.');
}

/** Every picture of the film of the screen: its time, and where bright colours are. */
function read(movie) {
    const said = spawnRead(['-hide_banner', '-i', movie, '-vsync', '0', '-vf', `scale=${WIDE}:${HIGH}:flags=area,showinfo`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', 'pipe:1']);
    const times = [...said.err.matchAll(/pts_time:([\d.]+)/g)].map((one) => Number(one[1]));
    const size = WIDE * HIGH * 3;
    return times.map((at, picture) => {
        const tall = HIGH / BANDS;
        const bands = Array.from({ length: BANDS }, (_, band) => {
            let bright = 0;
            for (let dot = band * tall * WIDE; dot < (band + 1) * tall * WIDE; dot++) {
                const [r, g, b] = said.out.subarray(picture * size + dot * 3, picture * size + dot * 3 + 3);
                if (Math.max(r, g, b) - Math.min(r, g, b) > 110) bright++;
            }
            return Math.min(9, Math.round((bright * 10) / (tall * WIDE)));
        });
        return { at, bands: bands.join('') };
    });
}
function spawnRead(args) {
    const err = join(tmpdir(), 'aurora-clavier.txt');
    const out = execFileSync('sh', ['-c', `"$0" "$@" 2> "${err}"`, ffmpeg, ...args], { maxBuffer: 512 * 1024 * 1024 });
    return { out, err: execFileSync('cat', [err], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }) };
}

await withAccount(async () => {
    forgetShots();
    const usual = shell('settings', 'get', 'global', 'animator_duration_scale');
    console.log(`SEEN animations ${usual} ; engine ${/versionName=(\S+)/.exec(shell('dumpsys', 'package', 'com.google.android.webview'))?.[1]}`);
    shell('settings', 'put', 'secure', 'show_ime_with_hard_keyboard', '1');
    shell('settings', 'put', 'secure', 'stylus_handwriting_enabled', '0');
    console.log(`SEEN no picture for the page: ${await phone.page.evaluate(noPicture)}`);
    await filmByAndroid();
    await withControls(() => byId('inline-player-phone-back').first().click({ timeout: 1500 }));
    await until(mini, (box) => box?.how === 'mini' && box.w < 300, 'The small player must come.');
    await go('/workspace/settings/general');
    await delay(4000);
    console.log(`SEEN small player ${JSON.stringify(await mini())}, ${JSON.stringify(await sight())}`);
    await phone.page.evaluate(() => {
        const field = document.createElement('input');
        field.id = 'synthetic-field';
        field.style.cssText = 'position:fixed;left:16px;top:120px;width:60%;height:56px;z-index:2147483647;background:#222;color:#ddd';
        document.body.append(field);
    });
    await shot('A au repos');

    const film = (name, scale, wait) =>
        check(name, `the keyboard, animations x ${scale}`, async () => {
            shell('settings', 'put', 'global', 'animator_duration_scale', String(scale));
            await delay(1000);
            const seconds = Math.ceil((2 * wait) / 1000) + 5;
            const filming = spawn(join(process.env.ANDROID_HOME, 'platform-tools/adb'), ['-s', serial, 'shell', 'screenrecord', '--bit-rate', '20M', '--time-limit', String(seconds), FILMED]);
            const ended = new Promise((resolve) => filming.once('close', resolve));
            await delay(2500);
            const from = await sight();
            await tapAt(100, 148);
            await delay(wait);
            const open = await sight();
            back();
            await delay(wait);
            const closed = await sight();
            await ended;
            const movie = join(tmpdir(), `${name}.mp4`);
            adb('pull', FILMED, movie);
            const pictures = read(movie);
            let last = '';
            const kept = pictures.filter(({ bands }, at) => {
                const changes = bands !== last || at === pictures.length - 1;
                last = bands;
                return changes;
            });
            console.log(`SEEN ${name} ${JSON.stringify({ from, open, closed })}, ${pictures.length} pictures\n${kept.map(({ at, bands }) => `SEEN ${name} ${at.toFixed(3)} s ${bands}`).slice(0, 120).join('\n')}`);
            // The pictures with the most colours, in their order: seen with one's own eyes.
            const amount = ({ bands }) => [...bands].reduce((sum, one) => sum + Number(one), 0);
            const most = [...new Set(kept)].sort((a, b) => amount(b) - amount(a)).slice(0, 4).sort((a, b) => a.at - b.at);
            for (const one of most) {
                const number = pictures.indexOf(one);
                execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', movie, '-vsync', '0', '-vf', `select=eq(n\\,${number})`, '-frames:v', '1', join(process.env.SHOTS ?? tmpdir(), `${name} à ${one.at.toFixed(2)} s.png`)]);
            }
            assert.ok(open.seen < from.seen - 100 || open.page < from.page - 100, `The keyboard must come: ${JSON.stringify({ from, open, closed })}`);
            return `${pictures.length} pictures`;
        });
    try {
        await film('B normal', 1, 4000);
        await film('C lent', 10, 7000);
    } finally {
        shell('settings', 'put', 'global', 'animator_duration_scale', usual === 'null' ? '1' : usual);
    }
    await shot('D au repos, après');
    key(HOME);
});
