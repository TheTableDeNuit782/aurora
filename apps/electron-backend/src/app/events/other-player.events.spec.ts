/**
 * JETABLE (la 1, 30 déc. 2026, 03:00), jamais commité : le vrai VLC sur une machine Windows de GitHub, ouvert par le vrai code de l'app
 * (other-player.ts, vlc-place.ts). patch-vrai-vlc.cjs le met à la place d'other-player.events.spec.ts, pour un seul passage.
 * Le dernier essai tombe TOUJOURS : son message porte ce que VLC a dit (« SEEN »).
 */
type Handler = (
    event: unknown,
    request?: unknown
) => Promise<{ success: boolean }>;
const mockHandlers = new Map<string, Handler>();
jest.mock('electron', () => ({
    ipcMain: {
        handle: (channel: string, handler: Handler) =>
            mockHandlers.set(channel, handler),
    },
}));
const mockVlc = { path: '' };
jest.mock('../services/other-player/windows-app-paths', () => ({
    openAppPaths: async () => (program: string) =>
        program === 'vlc.exe' ? mockVlc.path : null,
}));
const mockStarted: { args: string[]; child: ChildProcess }[] = [];
jest.mock('node:child_process', () => {
    const real = jest.requireActual('node:child_process');
    return {
        ...real,
        spawn: (path: string, args: string[], options: object) => {
            const child = real.spawn(path, args, options);
            mockStarted.push({ args, child });
            return child;
        },
    };
});

import { OTHER_PLAYER_OPEN } from '@iptvnator/shared/interfaces';
import { type ChildProcess, execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import { createServer, type Server } from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { registerOtherPlayerHandlers } from './other-player.events';

const VLC = 'https://get.videolan.org/vlc/last/win64/';
const SEEN: string[] = [];
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const until = async (done: () => boolean, ms: number) => {
    const end = Date.now() + ms;
    while (!done() && Date.now() < end) await wait(100);
    return done();
};

let dir = '';
let server: Server;
let base = '';

async function takeVlc(): Promise<string> {
    const list = await (await fetch(VLC)).text();
    const name = /vlc-[\d.]+-win64\.zip/.exec(list)?.[0];
    if (!name) throw new Error(`pas de VLC dans la liste : ${list.length}`);
    const zip = path.join(dir, name);
    const bytes = Buffer.from(await (await fetch(VLC + name)).arrayBuffer());
    const sum = (await (await fetch(`${VLC}${name}.sha256`)).text()).split(
        /\s/
    )[0];
    if (createHash('sha256').update(bytes).digest('hex') !== sum)
        throw new Error(`le VLC reçu n'est pas le bon : ${bytes.length} o`);
    fs.writeFileSync(zip, bytes);
    execFileSync('C:\\Windows\\System32\\tar.exe', ['-xf', zip, '-C', dir]);
    const folder = fs
        .readdirSync(dir)
        .find((f) => fs.existsSync(path.join(dir, f, 'vlc.exe')));
    if (!folder) throw new Error('vlc.exe pas trouvé');
    // His own VLC has asked its first question long ago.
    const settings = path.join(process.env['APPDATA'] ?? '', 'vlc');
    fs.mkdirSync(settings, { recursive: true });
    fs.writeFileSync(
        path.join(settings, 'vlcrc'),
        '[qt]\nqt-privacy-ask=0\nqt-updates-notif=0\n'
    );
    SEEN.push(name);
    return path.join(dir, folder, 'vlc.exe');
}

function makeFilm(name: string, seconds: number): void {
    const ffmpeg = jest.requireActual('ffmpeg-static') as string;
    // prettier-ignore
    execFileSync(ffmpeg, [
        '-y', '-loglevel', 'error',
        '-f', 'lavfi', '-i', 'testsrc=size=320x180:rate=5',
        '-f', 'lavfi', '-i', 'sine=frequency=300',
        '-t', String(seconds),
        '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '25',
        '-c:a', 'aac', '-b:a', '32k',
        path.join(dir, name),
    ]);
}

function serve(): Promise<void> {
    server = createServer((request, response) => {
        const file = path.join(dir, path.basename(request.url ?? ''));
        if (!fs.existsSync(file)) return void response.writeHead(404).end();
        const size = fs.statSync(file).size;
        const range = /bytes=(\d+)-(\d*)/.exec(request.headers.range ?? '');
        const start = range ? Number(range[1]) : 0;
        const end = range?.[2] ? Number(range[2]) : size - 1;
        response.writeHead(range ? 206 : 200, {
            'Accept-Ranges': 'bytes',
            'Content-Type': 'video/x-matroska',
            'Content-Length': end - start + 1,
            ...(range
                ? { 'Content-Range': `bytes ${start}-${end}/${size}` }
                : {}),
        });
        if (request.method === 'HEAD') return void response.end();
        fs.createReadStream(file, { start, end })
            .on('error', () => response.destroy())
            .pipe(response);
    });
    return new Promise((resolve) =>
        server.listen(0, '127.0.0.1', () => {
            base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
            resolve();
        })
    );
}

/** A film opened as the page asks it, what the page hears, and all VLC says. */
async function opens(name: string, startTime: number) {
    const started = Date.now();
    const after = () => ((Date.now() - started) / 1000).toFixed(1);
    const said: { seconds: number; goesOn: boolean }[] = [];
    const heard: string[] = [];
    const raw: string[] = [];
    const handler = mockHandlers.get(OTHER_PLAYER_OPEN);
    const sender = {
        isDestroyed: () => false,
        send: (
            _channel: string,
            place: { seconds: number; fileSeconds: number; goesOn: boolean }
        ) => {
            said.push(place);
            heard.push(
                `${after()}s:${place.seconds}/${place.fileSeconds}${place.goesOn ? '+' : ''}`
            );
        },
    };
    const answer = await handler?.(
        { sender },
        {
            playerId: 'vlc',
            url: `${base}/${name}`,
            title: 'Le film',
            startTime,
            film: '{}',
        }
    );
    expect(answer).toEqual({ success: true });
    const { args, child } = mockStarted[mockStarted.length - 1];
    const door = (what: string) =>
        args.find((a) => a.startsWith(`--http-${what}=`))?.split('=')[1];
    const ask = async (query = '') => {
        try {
            const reply = await fetch(
                `http://127.0.0.1:${door('port')}/requests/status.json${query}`,
                {
                    headers: {
                        Authorization: `Basic ${btoa(`:${door('password')}`)}`,
                    },
                    signal: AbortSignal.timeout(1500),
                }
            );
            return reply.ok ? await reply.json() : { state: reply.status };
        } catch {
            return null;
        }
    };
    let open = true;
    child.once('exit', () => (open = false));
    void (async () => {
        let last = '';
        while (open) {
            const now = await ask();
            const key =
                now &&
                `${now.state}/${now.currentplid}/${now.time}/${now.length}`;
            if (key && key !== last) raw.push(`${after()}s:${key}`);
            last = key ?? last;
            await wait(150);
        }
    })();
    const closes = async () => {
        // As the cross of its window does.
        execFileSync('taskkill', ['/PID', String(child.pid)]);
        const alone = await until(() => !open, 10_000);
        if (!alone) {
            execFileSync('taskkill', ['/F', '/PID', String(child.pid)]);
            await until(() => !open, 5000);
        }
        await wait(300);
        return alone;
    };
    const listens = () =>
        execFileSync('netstat', ['-ano', '-p', 'TCP'], { encoding: 'utf8' })
            .split('\n')
            .filter(
                (l) =>
                    /LISTENING/.test(l) &&
                    l.trim().endsWith(` ${String(child.pid)}`)
            )
            .map((l) => l.trim().split(/\s+/)[1].replace(/:\d+$/, ''));
    // How it begins, and how it ends: in between, a second follows another.
    const note = (what: string) =>
        SEEN.push(
            `== ${what} | dit ${heard.join(' ')} | VLC ${raw.slice(0, 7).join(' ')} … ${raw.slice(-5).join(' ')}`
        );
    return { said, ask, closes, listens, note };
}

describe('le vrai VLC', () => {
    beforeAll(async () => {
        dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vrai-vlc-'));
        registerOtherPlayerHandlers();
        mockVlc.path = await takeVlc();
        makeFilm('film.mkv', 3600);
        makeFilm('autre.mkv', 3000);
        await serve();
    }, 600_000);
    afterAll(() => server?.close());

    it('un film ouvert à 33 minutes, avancé, puis fermé', async () => {
        const vlc = await opens('film.mkv', 1980);
        let shut = false;
        let where: string[] = [];
        try {
            await until(() => vlc.said.length >= 1, 40_000);
            where = vlc.listens();
            await until(() => vlc.said.length >= 2, 45_000);
            await vlc.ask('?command=seek&val=2400');
            await until(() => vlc.said.length >= 3, 10_000);
            await wait(5000);
        } finally {
            shut = await vlc.closes();
            vlc.note(`33 min, fermé seul ${shut}, écoute ${where.join(',')}`);
        }
        const [first, second, third, last] = vlc.said;
        expect(first.seconds).toBeGreaterThanOrEqual(1980);
        expect(first.seconds).toBeLessThan(1995);
        expect(second.seconds - first.seconds).toBeGreaterThanOrEqual(30);
        expect(third.seconds).toBeGreaterThanOrEqual(2399);
        expect(last.seconds).toBeGreaterThanOrEqual(third.seconds + 2);
        expect(vlc.said.map(({ goesOn }) => goesOn)).toEqual([
            false,
            true,
            true,
            false,
        ]);
        expect(where).toEqual(['127.0.0.1']);
        expect(shut).toBe(true);
    }, 180_000);

    it('un film mené au bout', async () => {
        const vlc = await opens('film.mkv', 3580);
        let ended = false;
        try {
            await until(() => vlc.said.length >= 1, 40_000);
            ended = await until(() => vlc.said.length >= 2, 40_000);
        } finally {
            await vlc.closes();
            vlc.note(`au bout, dit avant la fermeture ${ended}`);
        }
        expect(ended).toBe(true);
        expect(vlc.said[1].seconds).toBeGreaterThanOrEqual(3590);
        expect(vlc.said[1].goesOn).toBe(false);
        expect(vlc.said).toHaveLength(2);
    }, 180_000);

    it('un autre fichier dans la même fenêtre', async () => {
        const vlc = await opens('film.mkv', 1980);
        try {
            await until(() => vlc.said.length >= 1, 40_000);
            await wait(4000);
            await vlc.ask(
                `?command=in_play&input=${encodeURIComponent(`${base}/autre.mkv`)}`
            );
            await wait(40_000);
        } finally {
            await vlc.closes();
            vlc.note('un autre fichier');
        }
        expect(vlc.said).toHaveLength(2);
        expect(vlc.said[1].goesOn).toBe(false);
        for (const { seconds } of vlc.said) {
            expect(seconds).toBeGreaterThanOrEqual(1980);
            expect(seconds).toBeLessThan(2000);
        }
    }, 180_000);

    it('un VLC déjà ouvert, réglé sur une seule fenêtre', async () => {
        const other = spawn(
            mockVlc.path,
            ['--one-instance', `${base}/autre.mkv`],
            { stdio: 'ignore' }
        );
        await wait(6000);
        const vlc = await opens('film.mkv', 1980);
        try {
            await until(() => vlc.said.length >= 1, 40_000);
        } finally {
            await vlc.closes();
            vlc.note(`déjà ouvert, l'autre vit encore ${other.exitCode === null}`);
            execFileSync('taskkill', ['/F', '/PID', String(other.pid)]);
        }
        expect(vlc.said[0].seconds).toBeGreaterThanOrEqual(1980);
        expect(vlc.said[0].seconds).toBeLessThan(2000);
    }, 180_000);

    // A comparison: GitHub's reader keeps 400 letters of any other message.
    it('SEEN', () => {
        expect(SEEN).toEqual([]);
    });
});
