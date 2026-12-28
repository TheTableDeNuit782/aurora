/** Takes up to 600 s.
 * MONO VERS STÉRÉO (la 2, 28 déc. 2026, 15:18 ; 4.24, ajout 2 ; Media3 #3547) — une chaîne « .ts » dont le son passe de mono à stéréo, puis
 * revient, l'image continuant : 8 s de chaque, le même PID, le temps et les compteurs du .ts sans saut, comme à une pub.
 * Par le lecteur d'Android (AAC, AC-3, MP2), puis par la page (mpegts.js et hls.js, dans la WebView de l'app), le même fichier.
 * Le son : au téléphone, la puissance que la sortie d'Android a jouée (dumpsys media.audio_flinger) ; dans la page, celle d'un AnalyserNode.
 * Posée par photo-sonde.cjs dans une photo pour GitHub, jamais dans l'app. Ses lignes : SEEN et PASS, les seules que le relevé garde.
 */
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { promisify } from 'node:util';

import { _android } from '@playwright/test';

const serial = process.argv[2];
const APP = 'aurora.app';
const PAGE = `${APP}/fr.aurora.telephone.ui.MainActivity`;
const run = promisify(execFile);
const need = createRequire(import.meta.url);
const ffmpeg = need('ffmpeg-static');
const adbPath = join(process.env.ANDROID_HOME, 'platform-tools/adb');
const adb = async (...args) => {
    try {
        return (await run(adbPath, ['-s', serial, ...args], { timeout: 30000, maxBuffer: 1 << 27 })).stdout;
    } catch (e) {
        return String(e.stdout ?? '');
    }
};
const folder = mkdtempSync(join(tmpdir(), 'mono-'));
const EACH = 8;
const TOTAL = 3 * EACH;

/** Trois morceaux encodés à part, mis bout à bout : les compteurs du .ts se suivent, comme si rien n'avait changé. */
async function makeChannel(name, codec) {
    const parts = [];
    for (const [i, channels] of [1, 2, 1].entries()) {
        const file = join(folder, `${name}-${i}.ts`);
        await run(ffmpeg, [
            ...['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=25'],
            ...['-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000,volume=4'],
            ...['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-profile:v', 'main', '-bf', '0', '-g', '25'],
            ...['-c:a', codec, '-b:a', '128k', '-ac', `${channels}`, '-t', `${EACH}`],
            ...['-output_ts_offset', `${i * EACH}`, '-f', 'mpegts', file],
        ]);
        parts.push(readFileSync(file));
    }
    const all = Buffer.concat(parts);
    const last = new Map();
    for (let at = 0; at < all.length; at += 188) {
        const pid = ((all[at + 1] & 0x1f) << 8) | all[at + 2];
        const has = (all[at + 3] & 0x10) !== 0;
        const next = last.has(pid) ? (last.get(pid) + (has ? 1 : 0)) & 15 : all[at + 3] & 15;
        last.set(pid, next);
        all[at + 3] = (all[at + 3] & 0xf0) | next;
    }
    writeFileSync(join(folder, `${name}.ts`), all);
    return parts.map((one) => one.length);
}

const sizes = {};
const server = createServer((req, res) => {
    const name = new URL(req.url, 'http://provider').pathname.slice(1);
    const head = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
    const list = /^(\w+)\.m3u8$/.exec(name);
    if (list) {
        // Trois morceaux d'un même flux, sans « discontinuité » : la chaîne ne dit pas que son son change.
        const lines = ['#EXTM3U', '#EXT-X-VERSION:3', `#EXT-X-TARGETDURATION:${EACH}`, '#EXT-X-MEDIA-SEQUENCE:0'];
        for (let i = 0; i < 3; i++) lines.push(`#EXTINF:${EACH}.0,`, `${list[1]}.part${i}.ts`);
        res.writeHead(200, { ...head, 'Content-Type': 'application/vnd.apple.mpegurl' });
        return res.end([...lines, '#EXT-X-ENDLIST', ''].join('\n'));
    }
    const piece = /^(\w+)\.part(\d)\.ts$/.exec(name);
    const whole = piece ? piece[1] : name.replace(/\.ts$/, '');
    if (!sizes[whole]) return res.writeHead(404, head).end();
    const bytes = readFileSync(join(folder, `${whole}.ts`));
    res.writeHead(200, { ...head, 'Content-Type': 'video/mp2t' });
    if (piece) {
        const from = sizes[whole].slice(0, piece[2]).reduce((a, b) => a + b, 0);
        return res.end(bytes.subarray(from, from + sizes[whole][piece[2]]));
    }
    // Six secondes d'un coup, puis comme elle se joue ; à la fin, la connexion reste ouverte.
    const step = 188 * Math.ceil(bytes.length / 188 / TOTAL / 2);
    let at = step * 12;
    res.write(bytes.subarray(0, at));
    const pace = setInterval(() => {
        if (at < bytes.length) res.write(bytes.subarray(at, at + step));
        at += step;
    }, 500);
    res.on('close', () => clearInterval(pace));
});

/** Ce que la sortie vient de jouer, en décibels : la dernière demi-seconde de chaque historique de puissance. */
let shape = '';
async function power() {
    const said = await adb('shell', 'dumpsys', 'media.audio_flinger');
    const found = [];
    const lines = said.split('\n');
    for (let i = 0; i < lines.length; i++) {
        if (!/power (history|log)/i.test(lines[i])) continue;
        const values = [];
        let j = i + 1;
        for (; j < lines.length && (/^\s*$/.test(lines[j]) ? values.length === 0 : /[[\]]|-?\d+\.\d|inf/.test(lines[j])); j++) {
            const row = lines[j].replace(/^\s*\d\d-\d\d \d\d:\d\d:\d\d\.\d+:?/, '').replace(/sum\([^)]*\)/g, '');
            for (const v of row.match(/-?inf|-?\d+\.\d+/g) ?? []) values.push(/inf/.test(v) ? -99 : Number(v));
        }
        if (!shape && values.length) shape = lines.slice(i, i + 4).join(' / ').replace(/\s+/g, ' ').slice(0, 300);
        if (values.length) found.push(values.slice(-10));
    }
    if (!found.length && !shape) shape = `aucun historique ; ${lines.filter((l) => /power|signal/i.test(l)).slice(0, 4).join(' / ')}`.slice(0, 300);
    const best = found.map((v) => Math.max(...v));
    return found.length ? Math.round(Math.max(...best)) : null;
}

const phases = (samples) =>
    [0, 1, 2].map((i) => {
        const here = samples.filter(({ at }) => at > i * EACH + 1.5 && at < (i + 1) * EACH - 0.7);
        return `${['mono', 'stéréo', 'mono'][i]} [${here.map(({ db }) => db ?? '?').join(' ')}]`;
    });

let page;
let phone;
let port;
let film = 0;
const report = () => page.evaluate(() => window.filmReports.at(-1));

async function byAndroid(name) {
    await adb('logcat', '-c');
    const before = (await adb('shell', 'pidof', APP)).trim();
    film++;
    const tell = (what, details, order) =>
        page.evaluate(([w, d]) => window.AuroraPhone.tell('engine', w, d), [what, { ...details, film, order }]);
    const url = `http://127.0.0.1:${port}/${name}.ts`;
    await tell('open', { url, at: 0, speed: 1, volume: 1, language: '', live: true }, 1);
    await tell('play', {}, 2);
    const samples = [];
    let origin = null;
    let last;
    const until = Date.now() + (TOTAL + 14) * 1000;
    while (Date.now() < until) {
        try {
            last = await report();
        } catch {
            break;
        }
        if (last?.film === film && last.state === 'failed') break;
        if (last?.film === film && last.moving) {
            const now = last.at + (await page.evaluate((h) => performance.now() - h, last.heard)) / 1000;
            origin ??= last.at;
            samples.push({ at: now, db: await power(), wall: Date.now() });
            if (now > TOTAL - 0.5) break;
        }
        await wait(700);
    }
    const after = (await adb('shell', 'pidof', APP)).trim();
    const log = (await adb('logcat', '-d')).split('\n');
    const silent = log.filter((l) => /substituting silence|decoderErr|aacDecoder_DecodeFrame/.test(l)).length;
    const hurt = log.filter((l) => /Fatal signal|SIGSEGV|FATAL EXCEPTION/.test(l)).slice(0, 2).map((l) => l.slice(31, 170));
    const made = log.filter((l) => /AudioTrack.*(channelMask|set\()|MediaCodecAudio|ffmpeg_jni|FfmpegAudio|AudioSink/i.test(l)).slice(-3).map((l) => l.slice(31, 150));
    const span = samples.length > 1 ? ((samples.at(-1).at - samples[0].at) / ((samples.at(-1).wall - samples[0].wall) / 1000)).toFixed(2) : '?';
    console.log(`PASS Android, ${name} : ${phases(samples).join(', ')} ; vitesse ${span} ; erreurs du décodeur ${silent} ; app ${before === after ? 'en vie' : `RELANCÉE ${before} ${after}`}${last?.error ? ` ; ${JSON.stringify(last.error)}` : ''}`);
    for (const l of [...hurt, ...made]) console.log(`SEEN ${name} ${l}`);
    await tell('close', {}, 3).catch(() => {});
    await wait(1500);
}

async function byPage(engine, name) {
    const lib = readFileSync(need.resolve(engine), 'utf8');
    await page.evaluate(lib);
    const url = `http://127.0.0.1:${port}/${name}.${engine === 'hls.js' ? 'm3u8' : 'ts'}`;
    const seen = await page.evaluate(
        async ([which, address, total]) => {
            const video = document.createElement('video');
            video.style.cssText = 'position:fixed;left:0;top:0;width:160px;height:90px;z-index:99999';
            document.body.append(video);
            const audio = new AudioContext();
            const ear = audio.createAnalyser();
            ear.fftSize = 4096;
            audio.createMediaElementSource(video).connect(ear).connect(audio.destination);
            await Promise.race([audio.resume(), new Promise((ok) => setTimeout(ok, 1500))]);
            const errors = [];
            let player;
            if (which === 'hls.js') {
                player = new window.Hls();
                player.on(window.Hls.Events.ERROR, (_e, d) => errors.push(d.details));
                player.loadSource(address);
                player.attachMedia(video);
            } else {
                player = window.mpegts.createPlayer({ type: 'mpegts', isLive: true, url: address }, { deferLoadAfterSourceOpen: false });
                player.on(window.mpegts.Events.ERROR, (...d) => errors.push(d.slice(0, 2).join(' ')));
                player.attachMediaElement(video);
                player.load();
            }
            await video.play().catch((e) => errors.push(e.message));
            const from = video.buffered.length ? video.buffered.start(0) : 0;
            const samples = [];
            const wave = new Float32Array(ear.fftSize);
            const until = performance.now() + (total + 10) * 1000;
            while (performance.now() < until && video.currentTime - from < total - 0.5) {
                await new Promise((ok) => setTimeout(ok, 700));
                ear.getFloatTimeDomainData(wave);
                const rms = Math.sqrt(wave.reduce((a, b) => a + b * b, 0) / wave.length);
                samples.push({ at: video.currentTime - from, db: rms ? Math.round(20 * Math.log10(rms)) : -99 });
            }
            const out = { samples, errors: errors.slice(0, 4), state: audio.state, media: video.error?.message ?? null, heard: video.webkitAudioDecodedByteCount };
            player.destroy();
            video.remove();
            await audio.close();
            return out;
        },
        [engine, url, TOTAL]
    );
    console.log(`PASS la page, ${engine}, ${name} : ${phases(seen.samples).join(', ')} ; ${seen.state}, ${seen.heard} octets de son ; ${JSON.stringify([seen.media, ...seen.errors]).slice(0, 220)}`);
}

let code = 0;
try {
    for (const [name, codec] of [['aac', 'aac'], ['ac3', 'ac3'], ['mp2', 'mp2']]) sizes[name] = await makeChannel(name, codec);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    await adb('root');
    await wait(1500);
    await adb('wait-for-device');
    port = (await adb('reverse', 'tcp:0', `tcp:${server.address().port}`)).trim();
    await adb('shell', 'cmd', 'media_session', 'volume', '--stream', '3', '--set', '12');
    const open = async () => {
        await phone?.close().catch(() => {});
        await adb('shell', 'am', 'start', '-W', '-n', PAGE);
        phone = (await _android.devices({ omitDriverInstall: true })).find((one) => one.serial() === serial);
        page = await (await phone.webView({ pkg: APP })).page();
        await page.waitForFunction(() => window.AuroraPhone && !document.getElementById('initial-splash'), null, { timeout: 60000 });
        await page.evaluate(() => {
            window.filmReports = [];
            window.addEventListener('aurora:app', ({ detail }) => {
                if (detail.order === 'engine') window.filmReports.push({ ...detail.args[0], heard: performance.now() });
            });
        });
    };
    await open();
    for (const [what, one] of [
        ['Android aac', () => byAndroid('aac')],
        ['Android ac3', () => byAndroid('ac3')],
        ['page mpegts.js', () => byPage('mpegts.js', 'aac')],
        ['page hls.js', () => byPage('hls.js', 'aac')],
        ['Android mp2', () => byAndroid('mp2')],
    ]) {
        try {
            await one();
        } catch (e) {
            console.log(`SEEN ${what} TOMBÉ : ${String(e.message).replace(/\s+/g, ' ').slice(0, 300)}`);
            await open().catch((x) => console.log(`SEEN l'app ne se rouvre pas : ${x.message.slice(0, 120)}`));
        }
    }
    console.log(`SEEN la puissance, telle qu'Android l'écrit : ${shape}`);
} catch (e) {
    code = 1;
    console.log(`FAIL ${String(e.stack ?? e).slice(0, 900)}`);
} finally {
    await phone?.close().catch(() => {});
    await adb('shell', 'am', 'force-stop', APP);
    server.closeAllConnections();
    server.close();
    rmSync(folder, { recursive: true, force: true });
}
process.exit(code);
