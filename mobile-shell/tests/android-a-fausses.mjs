/** Where the app opens again, on a test emulator with a debug APK (Reopen.java):
 * ANDROID_HOME=/path/to/sdk node mobile-shell/tests/android-reopen.mjs emulator-5554
 * Takes up to 480 s.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { _android } from '@playwright/test';

const serial = process.argv[2];
assert.ok(
    serial?.startsWith('emulator-') && process.env.ANDROID_HOME,
    'Set ANDROID_HOME and pass an emulator serial.'
);
const adb = (...args) =>
    execFileSync(
        join(process.env.ANDROID_HOME, 'platform-tools/adb'),
        ['-s', serial, ...args],
        { encoding: 'utf8', timeout: 20000, maxBuffer: 64 * 1024 * 1024 }
    );
const lines = (wanted, ...command) =>
    adb('shell', ...command)
        .split('\n')
        .filter((line) => wanted.test(line))
        .map((line) => line.trim());

/** As the phone's home screen opens it. */
const open = () =>
    adb(
        'shell',
        'am',
        'start',
        '-W',
        '-a',
        'android.intent.action.MAIN',
        '-c',
        'android.intent.category.LAUNCHER',
        '-n',
        'aurora.app/fr.aurora.telephone.ui.MainActivity'
    );
/** Without waiting for its screen, which may never come. */
const start = () =>
    adb(
        'shell',
        'am',
        'start',
        '-n',
        'aurora.app/fr.aurora.telephone.ui.MainActivity'
    );
const back = () => adb('shell', 'input', 'keyevent', '4');
const showHomeScreen = () => adb('shell', 'input', 'keyevent', '3');
const front = () =>
    lines(
        /topResumedActivity.*aurora\.app\//,
        'dumpsys',
        'activity',
        'activities'
    )[0];
/** The window Android hands its keys to, Back among them. */
const keysGoTo = () => lines(/mCurrentFocus/, 'dumpsys', 'window')[0];
const running = () => adb('shell', 'pidof aurora.app || true').trim();
/** By its number: under its name, Android takes the last process of the app, the page's own. */
const crash = () => adb('shell', 'am', 'crash', running());

/** What Android itself shows; the page's own words are not in it. */
const SCREEN = '/sdcard/aurora-screen.xml';
const screen = () =>
    adb(
        'shell',
        `rm -f ${SCREEN}; uiautomator dump --compressed ${SCREEN} >/dev/null 2>&1; cat ${SCREEN} 2>/dev/null; true`
    );
const shows = (label) => (xml) => new RegExp(`text="(?:${label})"`).test(xml);
async function touch(label) {
    const xml = await until(screen, shows(label), `« ${label} » must show.`);
    const node = xml.split('<node').find(shows(label));
    const [left, top, right, bottom] = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/
        .exec(node)
        .slice(1)
        .map(Number);
    adb(
        'shell',
        'input',
        'tap',
        String((left + right) / 2),
        String((top + bottom) / 2)
    );
}
/** How many times a page said that its first screen is drawn. */
const ready = () =>
    lines(/web app ready/, 'logcat', '-d', '-s', 'TvShell').length;
const RETRY = 'Try again|Réessayer';
const IMAGES = 'Clear the images|Vider les images';
const SHARE = 'Share the report|Partager le rapport';

/** The newest end of the app Android remembers. */
const lastEnd = () =>
    lines(/timestamp=/, 'dumpsys', 'activity', 'exit-info', 'aurora.app')[0];
/** What the app last said of its screen, once shared (Secrets.java). */
const blank = (shown) =>
    until(
        () =>
            lines(
                /blank on a shared screen/,
                'logcat',
                '-d',
                '-s',
                'TvShell'
            ).at(-1) ?? '',
        (line) => line.endsWith(String(shown)),
        `Shared, the screen must be blank: ${shown}.`
    );
const DIES = 'aurora_dies_at_start';

/** For a failure: why Android says the app was closed, and what the app said. */
const why = () =>
    [
        keysGoTo(),
        ...lines(
            /timestamp=|reason=/,
            'dumpsys',
            'activity',
            'exit-info',
            'aurora.app'
        ).slice(0, 8),
        ...lines(/TvShell/, 'logcat', '-d', '-s', 'TvShell').slice(-15),
    ].join('\n');

/** Polls until `right(value)`; otherwise says the last value, and why. */
async function until(read, right, message) {
    let value;
    for (let attempt = 0; attempt < 40; attempt++) {
        value = await read();
        if (right(value)) return value;
        await delay(250);
    }
    assert.fail(`${message} Last read: ${JSON.stringify(value)}\n${why()}`);
}

const within = (ms, answer) =>
    Promise.race([
        answer,
        delay(ms, undefined, { ref: false }).then(() => {
            throw new Error(`No answer in ${ms} ms.`);
        }),
    ]);

let device;
let page;
/** When the page on the screen was made: another one is another page. */
let made = 0;

/** Waits for a page made since the last one, its first screen drawn. */
async function opened(message) {
    let last;
    for (let attempt = 0; attempt < 30; attempt++) {
        // Reached anew each time: the one before went with its process.
        await within(5000, device?.close()).catch(() => undefined);
        try {
            device = (await _android.devices({ omitDriverInstall: true })).find(
                (value) => value.serial() === serial
            );
            const view = await device.webView(
                { pkg: 'aurora.app' },
                { timeout: 10000 }
            );
            page = await within(10000, view.page());
            const now = await within(
                5000,
                page.evaluate(() => performance.timeOrigin)
            );
            assert.notEqual(now, made, 'Still the page before.');
            await page.waitForFunction(
                () =>
                    window.AuroraPhone &&
                    !document.getElementById('initial-splash'),
                null,
                { timeout: 40000 }
            );
            made = now;
            return;
        } catch (error) {
            last = error;
            await delay(1000);
        }
    }
    assert.fail(`${message} ${last?.message}\n${why()}`);
}

/** The page's address, the mark of its history entry, the film handed over. */
const where = () =>
    page.evaluate(() => ({
        path: location.pathname,
        mark: history.state?.synthetic ?? null,
        plays: history.state?.playOnArrival === true,
        film: window.AuroraReopenFilm ?? null,
        made: performance.timeOrigin,
    }));
const isAt = async (path, mark, message) => {
    const read = await until(
        where,
        (value) => value.path === path && value.mark === mark,
        message
    );
    assert.ok(front(), 'The app must stay in front.');
    // Read again, a page loses what plays in it, and Back is slow.
    assert.equal(read.made, made, 'It must still be the same page.');
    return read;
};
/** One step back, and time for the app to keep it. */
const backTo = async (path, mark, message) => {
    back();
    await isAt(path, mark, message);
    await delay(1500);
};
/** One step further in the page, and time for the app to keep it. */
const go = async (path, mark) => {
    await page.evaluate(
        ([to, synthetic]) => {
            history.pushState({ synthetic }, '', to);
            dispatchEvent(
                new PopStateEvent('popstate', { state: history.state })
            );
        },
        [path, mark]
    );
    await isAt(path, mark, 'The page must go there.');
    await delay(1500);
};
const closed = (message) => until(running, (pid) => !pid, message);
/**
 * Closes the sheet Android laid over the app. Android says that the app is no
 * longer in front a little before the sheet takes the keys: a Back sent in
 * between is the app's own, which leaves for the home screen. And a sheet may
 * fold at the first Back, then close at the second.
 */
async function closeSheet() {
    for (let attempt = 0; attempt < 3 && !front(); attempt++) {
        await until(
            keysGoTo,
            (to) => to?.includes('Window{') && !to.includes('aurora.app/'),
            "Android's own sheet must take the keys."
        );
        back();
        for (let wait = 0; wait < 12 && !front(); wait++) await delay(250);
    }
    await until(front, Boolean, 'The app must be back.');
}

const HOME = '/workspace/dashboard';
const SETTINGS = '/workspace/settings/overview';
const SOURCES = '/workspace/sources';

// Provisoire, jamais pour master : chaque point de la 3.60 remis en faute dans l'app doit tomber ici, chacun pour sa raison.
const stood = [];
const falls = async (name, check) => {
    try {
        await check();
        stood.push(name);
        console.log(`PAS TOMBÉE : ${name}`);
    } catch (error) {
        const first = String(error.message).split('\n')[0].slice(0, 400);
        console.log(`TOMBÉE : ${name} — ${first}`);
    }
};
const askApp = () =>
    page.evaluate(
        () =>
            new Promise((resolve, reject) => {
                window.addEventListener('aurora:app', ({ detail }) => {
                    if (detail.order === 'appState') resolve(detail.args[0]);
                });
                setTimeout(reject, 10000, new Error('No « appState ».'));
                window.AuroraPhone.tell('askApp');
            })
    );

// Android 17 ferme le réseau local aux apps : sans cette permission, les images prises au dehors n'arrivent jamais.
const reseauLocal = (verbe) =>
    Number(adb('shell', 'getprop', 'ro.build.version.sdk')) >= 37 &&
    adb(
        'shell',
        'pm',
        verbe,
        'aurora.app',
        'android.permission.ACCESS_LOCAL_NETWORK'
    );

try {
    adb('shell', 'settings', 'put', 'global', 'hide_error_dialogs', '1');
    adb('shell', 'am', 'force-stop', 'aurora.app');
    reseauLocal('grant');
    open();
    await opened('The app must open.');
    await go(SOURCES, 'two');
    await falls('(a) Comptes noir sur un écran partagé', () => blank(true));

    // Quelques octets pris au dehors, l'app à l'écran : en Wi-Fi, puis en 4G.
    const { createServer } = await import('node:http');
    const { once } = await import('node:events');
    const dehors = createServer((_, answer) => answer.end('something'));
    await new Promise((resolve) => dehors.listen(0, resolve));
    const prendre = async (nom) => {
        const demande = once(dehors, 'request', {
            signal: AbortSignal.timeout(30000),
        });
        await page.evaluate((address) => {
            new Image().src = address;
        }, `http://10.0.2.2:${dehors.address().port}/${nom}`);
        await demande.catch(() =>
            assert.fail(`${nom} : la page n'atteint pas cet ordinateur.`)
        );
        await delay(1000);
    };
    await prendre('wifi');
    adb('shell', 'svc', 'wifi', 'disable');
    await delay(10000);
    await prendre('mobile');
    await delay(20000);
    dehors.close();
    const app = await askApp();
    const { diagnostics, ...chiffres } = app;
    console.log(`SEEN ${JSON.stringify(chiffres)}\nSEEN ${diagnostics}`);
    assert.ok(app.wifiBytes > 0, 'Le Wi-Fi pris doit être compté.');
    assert.ok(app.mobileHiddenBytes > 0, 'La 4G prise doit être comptée.');
    await falls('(e) les deux dernières heures comptées', () =>
        assert.ok(app.mobileBytes > 0, `${app.mobileBytes} en 4G`)
    );
    await falls('(d) le Wi-Fi tombé se dit', () =>
        assert.match(
            app.diagnostics,
            /(Wi-Fi lost|Le Wi-Fi est tombé)\s?: \d/,
            'The diagnostics must say when the Wi-Fi left.'
        )
    );
    await falls('(e) app cachée comptée à part', () =>
        assert.ok(
            app.wifiHiddenBytes < app.wifiBytes,
            `Hidden ${app.wifiHiddenBytes} of ${app.wifiBytes}`
        )
    );
    adb('shell', 'svc', 'wifi', 'enable');

    await page.evaluate(() => window.AuroraPhone.tell('shareReport'));
    await until(front, (on) => !on, "Android's own sheet must show.");
    await falls('(e) le rapport emporte le carnet', () =>
        until(
            screen,
            (xml) => /app cachée et sans lecture|app hidden and not/.test(xml),
            'The report must carry what the app took.'
        )
    );
    await closeSheet();

    adb('shell', 'am', 'force-stop', 'aurora.app');
    adb('shell', 'settings', 'put', 'global', DIES, '1');
    for (let time = 0; time < 3; time++) {
        start();
        await delay(4000);
    }
    start();
    await falls("(c) tombée trois fois avant l'écran, elle le dit", () =>
        until(screen, shows(IMAGES), 'The error screen must show.')
    );
    adb('shell', 'settings', 'delete', 'global', DIES);
    adb('shell', 'am', 'force-stop', 'aurora.app');
    open();
    await opened('The app must open again.');

    const [, engine] =
        /Current WebView package \(name, version\): \(([\w.]+)/.exec(
            adb('shell', 'dumpsys', 'webviewupdate')
        );
    const apk = adb('shell', 'pm', 'path', engine)
        .split('\n')[0]
        .replace('package:', '')
        .trim();
    const beforeUpdate = lastEnd();
    const COPY = '/data/local/tmp/engine.apk';
    const put = execFileSync(
        join(process.env.ANDROID_HOME, 'platform-tools/adb'),
        [
            ...['-s', serial, 'shell'],
            `cp ${apk} ${COPY} && pm install -r ${COPY}; rm -f ${COPY}`,
        ],
        { encoding: 'utf8', timeout: 150000 }
    );
    console.log(`SEEN ${engine} ${apk} ${put.trim()}`);
    await until(lastEnd, (now) => now !== beforeUpdate, 'It must close.');
    open();
    await opened('With another engine, the app must open.');
    const updated = await askApp();
    console.log(`SEEN ${updated.diagnostics}\n${why()}`);
    await falls('(b) la mise à jour du moteur se nomme', () =>
        assert.match(
            updated.diagnostics,
            /(update of the page’s engine|mise à jour du moteur de la page)/,
            'It must name the engine.'
        )
    );
    // Android 16 dit encore la raison sur la première ligne : la faute ne se voit qu'à partir du 17.
    if (!/Android 16/.test(updated.diagnostics))
        await falls("(c) la raison d'une panne se dit", () =>
            assert.match(
                updated.diagnostics,
                /closed at its start, as asked/,
                'It must say why.'
            )
        );
    assert.deepEqual(stood, [], 'Every fault must fall.');
    console.log('PASS toutes les fautes tombent');
} finally {
    adb('shell', 'settings', 'delete', 'global', DIES);
    adb('shell', 'settings', 'delete', 'global', 'hide_error_dialogs');
    adb('shell', 'svc', 'wifi', 'enable');
    await device?.close();
    reseauLocal('revoke');
}
