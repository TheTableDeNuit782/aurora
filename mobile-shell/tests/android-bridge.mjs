/** Never committed: whose are the two black seconds between two channels on the simulated phone (4.25), the app's or the phone's? Nothing films the
 * screen here. The page says when the new channel's pictures are in its player (« held »), and when the first one shows. The witness: a bare film of
 * the same size, put in the page with nothing of ours around it, from its address to its first picture. Takes up to 300 s. */
import {
    HOME, assert, check, delay, film, forgetShots, go, inAccount, key, moves, onScreen, phone, shell, shot, site, withAccount,
} from './cases-kit.mjs';

const TILE = 'app-grid-list#live-channel-tiles mat-card.grid-card--tile';

/** In the page: what its players say, the finger, what the player holds, and the page's own long works, each with its millisecond. */
function listen() {
    const said = (window.syntheticSaid = []);
    const say = (what, when = performance.now()) => said.push([Math.round(when), what]);
    for (const name of ['loadstart', 'emptied', 'loadedmetadata', 'loadeddata', 'canplay', 'playing', 'waiting', 'error'])
        document.addEventListener(name, (event) => event.target instanceof HTMLVideoElement && say(name), true);
    document.addEventListener(
        'loadeddata',
        ({ target }) => target instanceof HTMLVideoElement && target.requestVideoFrameCallback?.(() => say('PICTURE')),
        true
    );
    for (const name of ['pointerdown', 'pointerup', 'pointercancel']) document.addEventListener(name, () => say(name), true);
    new PerformanceObserver((list) => {
        for (const one of list.getEntries()) if (one.duration >= 100) say(`(page busy ${Math.round(one.duration)})`, one.startTime);
    }).observe({ type: 'longtask' });
    let before = '';
    setInterval(() => {
        const video = document.querySelector('video');
        if (!video) return;
        const { buffered } = video;
        const seconds = buffered.length ? buffered.end(buffered.length - 1) - buffered.start(0) : 0;
        const step = [2.5, 1, 0.5, 0.01].find((one) => seconds >= one) ?? 0;
        const now = `held ${step}, ready ${video.readyState}`;
        if (now !== before) say(now);
        before = now;
    }, 15);
}

/** The witness: a bare player, from its address to its first picture. */
function bare(address) {
    return new Promise((resolve) => {
        const video = document.createElement('video');
        video.muted = true;
        video.playsInline = true;
        video.style.cssText = 'position:fixed;left:0;top:200px;width:100vw;z-index:99999';
        const from = performance.now();
        const said = [];
        const say = (what) => said.push(`${Math.round(performance.now() - from)} ${what}`);
        const end = () => {
            video.removeAttribute('src');
            video.load();
            video.remove();
            resolve(said.join(' | '));
        };
        for (const name of ['loadedmetadata', 'loadeddata', 'canplay', 'playing', 'error']) video.addEventListener(name, () => say(name));
        video.requestVideoFrameCallback(() => {
            say('PICTURE');
            end();
        });
        setTimeout(end, 15000);
        document.body.append(video);
        video.src = address;
        void video.play().catch((error) => say(error.name));
    });
}

await withAccount(async () => {
    forgetShots();
    await check('Z', 'whose are the black seconds between two channels', async () => {
        await go('/workspace/dashboard');
        await delay(4000);
        for (let turn = 1; turn <= 4; turn++) {
            console.log(`SEEN bare film ${turn}: ${await phone.page.evaluate(bare, `${site}/movie/synthetic-account/synthetic-secret/${turn}.mp4`)}`);
            await delay(1500);
        }
        await go(inAccount('live'));
        await phone.page.locator(TILE).first().waitFor({ timeout: 40000 });
        await delay(2000);
        await phone.page.evaluate(listen);
        await phone.page.locator(TILE).nth(1).click();
        await moves('The channel must play.');
        await delay(4000);
        for (let turn = 1; turn <= 6; turn++) {
            const box = await phone.page.locator('video').first().boundingBox();
            const y = box.y + box.height * 0.3;
            const [from, to] = [await onScreen(box.x + box.width * 0.75, y), await onScreen(box.x + box.width * 0.3, y)];
            shell('input', 'swipe', ...from, ...to, '350');
            await delay(7000);
            console.log(`SEEN turn ${turn}: ${JSON.stringify(await film())}`);
        }
        const said = await phone.page.evaluate(() => window.syntheticSaid);
        let start = said[0]?.[0] ?? 0;
        let line = [];
        const lines = [];
        for (const [ms, what] of said.toSorted((a, b) => a[0] - b[0])) {
            if (what === 'pointerup') {
                lines.push(line.join(' | '));
                line = [];
                start = ms;
            }
            line.push(`${ms - start} ${what}`);
        }
        lines.push(line.join(' | '));
        lines.forEach((one, at) => console.log(`SEEN channel ${at}: ${one.slice(0, 900)}`));
        await shot('Z fin');
        assert.ok(said.filter(([, what]) => what === 'PICTURE').length >= 6, 'The channels must have come.');
        return `${lines.length - 1} changes`;
    });
    key(HOME);
});
