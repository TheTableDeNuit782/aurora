/** Never for master (window 8, 31 Dec. 2026; APK-MOBILE.md, 3.23). A second test emulator, whose WebView is newer than
 * the first one's: the 500 posters are seen twice there, then the room of the prepared code is measured.
 * Takes up to 999 s.
 * ANDROID_HOME=/path/to/sdk node mobile-shell/tests/android-newer-page.mjs emulator-5554
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { _android } from '@playwright/test';

const SDK = process.env.ANDROID_HOME;
const first = process.argv[2];
assert.ok(first?.startsWith('emulator-') && SDK, 'Set ANDROID_HOME and pass an emulator serial.');
const second = 'emulator-5556';
const began = Date.now();
const seen = (line) => console.log(`SEEN ${Math.round((Date.now() - began) / 1000)} s: ${line}`);
const run = (command, args, timeout, input) => {
    const { status, stdout, stderr, error } = spawnSync(command, args, { encoding: 'utf8', timeout, input, maxBuffer: 64 * 1024 * 1024 });
    return { ok: status === 0, said: `${stdout ?? ''}${stderr ?? ''}${error ? ` ${error.message}` : ''}`.trim() };
};
const on = (serial, ...args) => run(join(SDK, 'platform-tools/adb'), ['-s', serial, ...args], 120000).said;
const adb = (...args) => on(second, ...args);
const must = (what, { ok, said }) => assert.ok(ok, `${what}: ${said.slice(-1200)}`);

const level = Number(on(first, 'shell', 'getprop', 'ro.build.version.sdk'));
const image = level >= 37 ? 'system-images;android-38.0-beta2;google_apis_ps16k;x86_64' : 'system-images;android-37.2;google_apis;x86_64';
const tools = join(SDK, 'cmdline-tools/latest/bin');

let device;
async function openApp() {
    adb('shell', 'am', 'start', '-W', '-n', 'aurora.app/fr.aurora.telephone.ui.MainActivity');
    device = (await _android.devices({ omitDriverInstall: true })).find((value) => value.serial() === second);
    assert.ok(device, 'The second emulator was not found.');
    const page = await (await device.webView({ pkg: 'aurora.app' })).page();
    await ready(page);
    return page;
}
const ready = (page) => page.waitForFunction(() => window.AuroraPhone && !document.getElementById('initial-splash'), null, { timeout: 60000 });
async function closeApp() {
    adb('shell', 'input', 'keyevent', '3');
    await delay(4000);
    await device?.close();
    device = undefined;
    adb('shell', 'am', 'force-stop', 'aurora.app');
}
/** The folders of the page's caches, in KB, the biggest first. */
const folders = () =>
    adb('shell', 'du -k /data/data/aurora.app/cache /data/data/aurora.app/app_webview 2>/dev/null')
        .split('\n')
        .map((line) => /^(\d+)\s+\/data\/data\/aurora\.app\/(.+)$/.exec(line.trim()))
        .filter((found) => found && /cache/i.test(found[2]))
        .map(([, size, name]) => ({ size: Number(size), name }))
        .sort((a, b) => b.size - a.size);
const codeKept = () => folders().find(({ name }) => /code cache\/js$/i.test(name))?.size ?? 0;
const limit = () => (adb('logcat', '-d', '-s', 'TvShell:I').split('\n').filter((line) => line.includes('posters kept:')).pop() ?? 'nothing said').replace(/^.*posters kept: /, '');

/** 40 MB of code, more than the 10 MB Android gives by itself, less than the 50 asked for: how much stays prepared? */
async function measureCode() {
    const FILES = 80;
    const TEXTS = 512;
    // Once and for all: the same address must always give the same code.
    const files = Array.from({ length: FILES }, (_, file) => {
        const texts = Array.from({ length: TEXTS }, () => `"${randomBytes(512).toString('hex')}"`);
        return `(function(){var kept=[${texts.join(',')}];window.codeRun=(window.codeRun||0)+kept.length;window["code${file}"]=kept;})();`;
    });
    const site = createServer((req, res) => {
        const code = files[Number(/code-(\d+)\.js/.exec(req.url)?.[1])] ?? '';
        res.writeHead(200, { 'Content-Type': 'text/javascript', 'Content-Length': code.length, 'Cache-Control': 'public, max-age=31536000' });
        res.end(code);
    });
    site.listen(0, '127.0.0.1');
    await once(site, 'listening');
    let reversed;
    try {
        adb('shell', 'pm', 'clear', 'aurora.app');
        adb('logcat', '-c');
        // The limit is set by a first opening, and holds from the next one on.
        await openApp();
        await delay(3000);
        await closeApp();
        reversed = adb('reverse', 'tcp:0', `tcp:${site.address().port}`);
        const page = await openApp();
        const before = codeKept();
        const cdp = await page.context().newCDPSession(page);
        await cdp.send('Page.setBypassCSP', { enabled: true });
        // Prepared code is written the second time a script is seen, and read the third.
        for (let visit = 1; visit <= 3; visit++) {
            await page.reload();
            await ready(page);
            const ran = await page.evaluate(
                async ({ site, count }) => {
                    const load = (number) =>
                        new Promise((resolve) => {
                            const script = document.createElement('script');
                            script.onload = script.onerror = resolve;
                            script.src = `${site}/code-${number}.js`;
                            document.head.append(script);
                        });
                    for (let from = 0; from < count; from += 8) await Promise.all(Array.from({ length: Math.min(8, count - from) }, (_, index) => load(from + index)));
                    return window.codeRun ?? 0;
                },
                { site: `http://localhost:${reversed}`, count: FILES }
            );
            assert.equal(ran, FILES * TEXTS, `Visit ${visit}: every script must run.`);
            await delay(8000);
            seen(`code, visit ${visit}: ${Math.round(codeKept() / 1024)} MB prepared (${Math.round(before / 1024)} before)`);
        }
        await closeApp();
        seen(`code: ${(codeKept() / 1024).toFixed(1)} MB kept once closed, of ${Math.round((FILES * files[0].length) / 1048576)} MB of scripts; posters kept: ${limit()}`);
    } finally {
        site.close();
        if (reversed) adb('reverse', '--remove', `tcp:${reversed}`);
    }
}

let emulator;
try {
    seen(`level ${level}, so ${image}; ${run('df', ['-h', '--output=avail', SDK], 5000).said.split('\n').pop().trim()} free`);
    must('the image', run(join(tools, 'sdkmanager'), [image], 420000, 'y\n'.repeat(20)));
    must('the phone', run(join(tools, 'avdmanager'), ['create', 'avd', '-n', 'plus', '-k', image, '-d', 'pixel_7', '--force'], 60000, 'no\n'));
    const config = join(process.env.ANDROID_AVD_HOME, 'plus.avd/config.ini');
    if (existsSync(config)) writeFileSync(config, `${readFileSync(config, 'utf8').replace(/^disk\.dataPartition\.size.*\n?/m, '').trimEnd()}\ndisk.dataPartition.size=4G\n`);
    seen(`the image is there; ${run('df', ['-h', '--output=avail', SDK], 5000).said.split('\n').pop().trim()} free`);

    const log = openSync('second-emulator.txt', 'w');
    emulator = spawn(
        join(SDK, 'emulator/emulator'),
        ['-avd', 'plus', '-port', '5556', '-no-window', '-no-audio', '-no-boot-anim', '-no-snapshot', '-no-metrics', '-gpu', 'swiftshader_indirect', '-memory', '4096', '-cores', '4', '-camera-back', 'none', '-camera-front', 'none'],
        { detached: true, stdio: ['ignore', log, log] }
    );
    emulator.unref();
    const emulatorSaid = () => readFileSync('second-emulator.txt', 'utf8').slice(-1200);
    for (const end = Date.now() + 300000; adb('shell', 'getprop', 'sys.boot_completed') !== '1'; await delay(2000)) {
        assert.equal(emulator.exitCode, null, `The second emulator closed: ${emulatorSaid()}`);
        assert.ok(Date.now() < end, `The second emulator did not open in 5 minutes: ${emulatorSaid()}`);
    }
    for (const scale of ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale']) adb('shell', 'settings', 'put', 'global', scale, '0');
    adb('shell', 'svc', 'power', 'stayon', 'true');
    adb('shell', 'wm', 'dismiss-keyguard');
    seen(`Android ${adb('shell', 'getprop', 'ro.build.version.release')} (${adb('shell', 'getprop', 'ro.build.version.sdk')}) is open; ${/Current WebView package.*/.exec(adb('shell', 'dumpsys', 'webviewupdate'))?.[0] ?? 'WebView unknown'}`);

    // The app's own files are read as root; the test images allow it.
    seen(`root: ${adb('root')}`);
    adb('wait-for-device');
    await delay(3000);
    const installed = adb('install', '-r', 'dist/mobile/v1.apk');
    assert.match(installed, /Success/, installed);
    await openApp();
    await delay(5000);
    await closeApp();
    seen(`the app is open once; posters kept: ${limit()}`);

    const posters = run(process.execPath, ['mobile-shell/tests/poster-cache.mjs', second], 300000);
    for (const line of posters.said.split('\n').filter((line) => /^(WebView|PASS)/.test(line))) seen(line);
    for (const { size, name } of folders().filter(({ size }) => size > 200).slice(0, 10)) seen(`${(size / 1024).toFixed(1)} MB ${name}`);

    // It only tells; the posters alone decide.
    await measureCode().catch((error) => seen(`the room of the code was not measured: ${error.message.split('\n').slice(0, 3).join(' / ').slice(0, 500)}`));
    assert.ok(posters.ok, `The posters: ${posters.said.slice(-1500)}`);
    console.log('PASS the newer page was asked');
} finally {
    await device?.close().catch(() => undefined);
    if (emulator) adb('emu', 'kill');
}
