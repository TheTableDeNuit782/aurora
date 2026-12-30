// LA SONDE DE LA NUIT (la 1, 30 déc. 2026, 14:00) : jamais dans master, posée dans une photo par photo-nuit.cjs. Un passage = un film en pause dans la
// petite fenêtre, l'écran éteint, les boutons partis (60 s au lieu de 10 minutes, l'app de la photo), puis la nuit ; ensuite le casque, puis l'app fermée
// après le film. Rien n'est jugé : tout est dit, 3 800 signes au plus. Le modèle : mobile-shell/tests/android-asleep.mjs.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { _android } from '@playwright/test';

const serial = process.argv[2];
const adb = (...args) =>
    execFileSync(join(process.env.ANDROID_HOME, 'platform-tools/adb'), ['-s', serial, ...args], {
        encoding: 'utf8',
        timeout: 60000,
        maxBuffer: 64 * 1024 * 1024,
    });
const shell = (line) => adb('shell', line).trim();
const key = (code) => shell(`input keyevent ${code}`);
const now = () => Number(shell('date +%s.%N'));
const [HOME, SLEEP, WAKE] = [3, 223, 224];
const say = (what) => console.log(`SEEN ${what}`);

async function until(read, tries = 40, each = 250) {
    let value;
    for (let n = 0; n < tries; n++) {
        value = await read();
        if (value) return value;
        await delay(each);
    }
    return value || null;
}

function silence() {
    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + 16000, 4);
    header.write('WAVEfmt ', 8);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20);
    header.writeUInt16LE(1, 22);
    header.writeUInt32LE(8000, 24);
    header.writeUInt32LE(16000, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36);
    header.writeUInt32LE(16000, 40);
    return Buffer.concat([header, Buffer.alloc(16000)]).toString('base64');
}

const service = () => shell('dumpsys activity services aurora.app').includes('MediaButtonsService');
const buttonsGoTo = () => /Media button session is (.*)/.exec(shell('dumpsys media_session'))?.[1].trim() ?? '?';
const nights = () => [...adb('logcat', '-d', '-s', 'TvShell:I').matchAll(/night update: (.+)/g)].map(([, said]) => said.trim());

/** L'app et sa page, vues d'Android : la place dans l'ordre de fermeture, gelée ou pas. */
function programs() {
    return shell('dumpsys activity processes')
        .split(/\n(?=\s*\*(?:APP|PERS)\* )/)
        .filter((part) => /^\s*\*(APP|PERS)\* .*(:aurora\.app\/|webview:sandboxed)/.test(part))
        .map((part) => {
            const name = part.includes(':aurora.app/') ? 'app' : 'page';
            const adj = /oom adj:[^\n]*?\bcur=(-?\d+)/.exec(part)?.[1] ?? /curAdj=(-?\d+)/.exec(part)?.[1] ?? '?';
            const state = /[cC]urProcState=(\d+)/.exec(part)?.[1] ?? '?';
            const frozen = /isFrozen=(\w+)/.exec(part)?.[1] ?? '?';
            const soon = /isPendingFreeze=(\w+)/.exec(part)?.[1] ?? '?';
            return `${name} adj ${adj} état ${state} gelée ${frozen}/${soon}`;
        })
        .join(' ; ');
}

/** Pourquoi Android les garde là : « fg-service », « top-activity », « previous »… */
const reasons = () =>
    shell('dumpsys activity oom')
        .split('\n')
        .filter((line) => /aurora\.app|webview:sandboxed/.test(line))
        .map((line) => line.trim().replace(/\s+/g, ' ').replace(/com\.google\.android\.webview:sandboxed_process\S*/, 'LA PAGE').slice(0, 110))
        .join(' ; ');
/** À qui Android donnerait un bouton, et pourquoi : qui a été entendu en dernier, et les sessions qu'il connaît. */
function media() {
    const lines = shell('dumpsys media_session').split('\n').map((line) => line.trim());
    const heard = lines.findIndex((line) => /^Audio playback/.test(line));
    const last = heard < 0 ? '?' : lines.slice(heard + 1, heard + 6).join(', ');
    const sessions = lines.filter((line) => /Sessions Stack|^active=|state=PlaybackState|^package=/.test(line));
    return `entendus ${last.slice(0, 220)} ; ${sessions.join(' / ').slice(0, 420)}`;
}

let device;
async function attach() {
    device = (await _android.devices({ omitDriverInstall: true })).find((value) => value.serial() === serial);
    return (await device.webView({ pkg: 'aurora.app' })).page();
}
async function openPage() {
    shell('am start -W -n aurora.app/fr.aurora.telephone.ui.MainActivity');
    const page = await attach();
    await page.waitForFunction(() => window.AuroraPhone && !document.getElementById('initial-splash'), null, { timeout: 60000 });
    return page;
}
async function leave() {
    await device?.close();
    device = undefined;
}

export async function passage(sans, wait) {
    shell('am force-stop aurora.app');
    shell(`setprop debug.aurora.sans ${sans ? 1 : 0}`);
    key(WAKE);
    shell('wm dismiss-keyguard');
    shell('dumpsys battery unplug');
    shell('logcat -b main,system,events -c');
    try {
        const page = await openPage();
        await page.evaluate(
            async ({ clip, heard }) => {
                const file = (base64, type) => URL.createObjectURL(new Blob([Uint8Array.from(atob(base64), (letter) => letter.charCodeAt(0))], { type }));
                const sound = new Audio(file(heard, 'audio/wav'));
                const over = new Promise((done) => (sound.onended = done));
                await sound.play();
                await over;
                sound.removeAttribute('src');
                sound.load();
                const video = document.createElement('video');
                video.id = 'synthetic-video';
                video.muted = true;
                video.loop = true;
                video.style.cssText = 'position:fixed;top:120px;left:0;width:100%;height:220px;z-index:2147483647;background:#000';
                video.src = file(clip, 'video/webm');
                document.body.append(video);
                navigator.mediaSession.setActionHandler('play', () => video.play());
                navigator.mediaSession.setActionHandler('pause', () => video.pause());
                navigator.mediaSession.metadata = new MediaMetadata({ title: 'Synthetic film' });
                await video.play();
                window.heardAt = [];
                const mark = (what) => window.heardAt.push([what, Date.now() / 1000]);
                window.addEventListener('aurora:app', ({ detail }) => mark(detail.order));
                document.addEventListener('visibilitychange', () => mark(document.visibilityState), true);
                document.addEventListener('freeze', () => mark('FREEZE'), true);
                document.addEventListener('resume', () => mark('RESUME'), true);
            },
            {
                clip: readFileSync(new URL('../devserver/clip.webm', import.meta.url)).toString('base64'),
                heard: silence(),
            }
        );
        say(`boutons là : ${!!(await until(service))}`);
        shell('cmd media_session dispatch pause');
        const paused = await until(() => page.evaluate(() => document.getElementById('synthetic-video').paused));
        key(HOME);
        const small = await until(() => page.evaluate(() => document.getElementById('synthetic-video').matches(':popover-open')));
        await leave();
        const off = now();
        key(SLEEP);
        const gone = await until(() => !service(), 300, 1000);
        const goneAt = now();
        say(`en pause ${!!paused}, petite fenêtre ${!!small} ; boutons partis ${gone ? `${(goneAt - off).toFixed(0)} s après l'écran` : 'JAMAIS'}`);
        await delay(wait * 1000);

        // ------------------------------------------------------------ la nuit
        const before = nights().length;
        say(`avant la nuit : ${programs()}`);
        const t0 = now();
        const answer = shell('cmd jobscheduler run -f aurora.app 64');
        const night = await until(() => nights()[before], 60, 500);
        say(`LA NUIT : ${night ?? 'RIEN'}, ${(now() - t0).toFixed(1)} s ; Android répond « ${answer.replace(/\s+/g, ' ').slice(0, 160)} »`);
        say(`après la nuit : ${programs()}`);
        if (!night) {
            const job = shell('dumpsys jobscheduler aurora.app')
                .split('\n')
                .map((line) => line.trim())
                .filter((line) => /^JOB #|Required|Satisfied|Unsatisfied|bucket|^Ready|Running for|Pending|overrid|Restrict/i.test(line));
            say(`pourquoi là : ${reasons()}`);
            say(`le travail : ${job.join(' / ').slice(0, 700)}`);
        }

        // ---------------------------------------- le casque, l'écran rallumé
        const lit = Date.now();
        key(WAKE);
        shell('wm dismiss-keyguard');
        const at = {};
        while (Date.now() - lit < 14000 && !(at.service && at.film)) {
            const ms = Date.now() - lit;
            if (!at.service && service()) at.service = ms;
            const to = buttonsGoTo();
            if (!at.film && to.startsWith('aurora.app')) at.film = ms;
            at.last = to.slice(0, 60);
            await delay(200);
        }
        say(`LE CASQUE : service ${at.service ?? 'JAMAIS'} ms, boutons au film ${at.film ?? 'JAMAIS'} ms (dernier : « ${at.last} »)`);
        if (!at.film) say(`ce qu'Android en sait : ${media()}`);
        const back = await openPage();
        const heard = await back.evaluate(() => window.heardAt ?? null);
        say(`la page a entendu : ${heard ? heard.map(([what, when]) => `${what} ${(when - t0).toFixed(1)}`).join(', ') : "UNE AUTRE PAGE"}`);

        // ------------------------------------------ le film ôté, l'app quittée
        await back.evaluate(() => document.getElementById('synthetic-video')?.remove());
        await leave();
        key(HOME);
        const left = Date.now();
        const closed = await until(
            () => {
                shell('am kill aurora.app');
                return !adb('shell', 'pidof aurora.app || true').trim();
            },
            80,
            250
        );
        say(`L'APP APRÈS LE FILM : ${closed ? `fermée en ${Date.now() - left} ms` : `RESTE ; ${programs()} ; ${reasons()} ; service ${service()}`}`);

        // ------------------------------------------------ le journal d'Android
        const kept = adb('logcat', '-d', '-b', 'main,system,events', '-v', 'epoch')
            .split('\n')
            .filter((line) => /PROBE|night update|media buttons not|Media button session is changed|am_(freeze|unfreeze|stop_idle_service|kill).*(aurora|sandboxed)|(JobScheduler|JobService|ActivityManager).*aurora\.app/.test(line))
            .map((line) => /^\s*(\d+\.\d+)\s+\d+\s+\d+\s+\w\s+(.*)$/.exec(line))
            .filter(Boolean)
            .map(([, when, what]) => [Number(when) - t0, what.replace(/\s+/g, ' ').replace(/com\.google\.android\.webview:sandboxed_process\S*/g, 'LA PAGE').slice(0, 120)])
            .filter(([when]) => when > -75);
        say(`le journal : ${kept.map(([when, what]) => `[${when.toFixed(1)}] ${what}`).join(' ').slice(0, 1700)}`);
        console.log(`PASS lu (${sans ? 'SANS' : 'AVEC'} notre minuterie, ${wait} s d'attente)`);
    } catch (error) {
        say(`PANNE DE LA SONDE : ${String(error?.stack ?? error).slice(0, 900)}`);
    } finally {
        await device?.close().catch(() => undefined);
        key(WAKE);
        shell('dumpsys battery reset');
    }
}
