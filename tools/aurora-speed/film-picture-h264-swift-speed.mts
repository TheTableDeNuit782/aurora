// How long a film stands still when a small picture comes above its bar, for a machine that compares two codes (window 1, 29 Dec 2026; Hugo,
// that day at 02:23: « mettre un max de chose sur github pour alleger ici »). The measure is film-picture-speed.cjs, untouched: a real
// Electron window plays a film through the app's own film server. That machine has none of Hugo's films and no graphics card: the film is
// made here, once, and Direct3D may be asked for in software (« warp »). The freeze was D3DCompile, the processor's work, not the card's.
// Usage: ELECTRON_RUN_AS_NODE=1 electron --import tsx film-picture-speed.mts - <rounds> <out.json>
//   « - »: no ceiling is judged here, Hugo's PC does it (film-picture-speed.sh). One launch a round.
//   Named film-picture-<way>-speed.mts, it plays that way and says more: the first look, which way shows the freeze.
// Exit 0: measured; 2: not measured, the reason is said.
import { spawnSync } from 'node:child_process';
import {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readFileSync,
    renameSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

type Pass = {
    error?: string;
    frames: number[];
    gestures: { at: number; seen: number | null }[];
};

const require = createRequire(import.meta.url);
const HERE = dirname(fileURLToPath(import.meta.url));
const PROBE = join(HERE, 'film-picture-speed.cjs');
const { gaps, wrong } = require(PROBE) as {
    gaps: (pass: Pass) => { picture: number; witness: number };
    wrong: (pass: Pass | null) => string;
};
/** Longer than the probe's own end: it says why by itself. */
const LAUNCH_MS = 90_000;

// Two minutes, a whole frame every two seconds, as films have them.
const FILMS: Record<string, string[]> = {
    h264: ['-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p'],
    // The colours said on the pictures: said to the encoder alone, the file keeps
    // the matrix and loses the two others, and is no HDR film any more.
    // prettier-ignore
    hdr: [
        '-vf', 'format=yuv420p10le,setparams=color_primaries=bt2020:color_trc=smpte2084:colorspace=bt2020nc',
        '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-b:v', '4M', '-pix_fmt', 'yuv420p10le',
    ],
};
const WARP = [
    '--ignore-gpu-blocklist',
    '--enable-gpu-rasterization',
    '--use-angle=d3d11-warp',
];
// No Direct3D at all: the last way « LA RÈGLE » allows.
const SWIFT = [
    '--ignore-gpu-blocklist',
    '--enable-gpu-rasterization',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
];
const WAYS: Record<string, { film: string; switches: string[] }> = {
    h264: { film: 'h264', switches: [] },
    hdr: { film: 'hdr', switches: [] },
    'h264-warp': { film: 'h264', switches: WARP },
    'hdr-warp': { film: 'hdr', switches: WARP },
    'h264-swift': { film: 'h264', switches: SWIFT },
    'hdr-swift': { film: 'hdr', switches: SWIFT },
};
/** The way of every comparison: set by the first look, « LA RÈGLE » in its notes. */
const KEPT = 'h264-warp';

function makeFilm(kind: string): string {
    const folder = join(tmpdir(), 'aurora-film-picture');
    mkdirSync(folder, { recursive: true });
    const film = join(folder, `${kind}.mp4`);
    if (existsSync(film)) return film;
    const part = join(folder, `${kind}.part.mp4`);
    // prettier-ignore
    const made = spawnSync(require('ffmpeg-static') as string, [
        '-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=24', '-t', '120',
        ...FILMS[kind], '-g', '48', '-movflags', '+faststart', part,
    ], { windowsHide: true, encoding: 'utf8' });
    if (made.status !== 0)
        throw new Error(
            `the film « ${kind} » is not made: ${made.stderr ?? made.error}`
        );
    renameSync(part, film);
    return film;
}

function run(what: string, args: string[], env: NodeJS.ProcessEnv): void {
    const { status, error } = spawnSync(process.execPath, args, {
        env,
        stdio: 'inherit',
        timeout: LAUNCH_MS,
    });
    if (status !== 0)
        throw new Error(
            `${what}: code ${status}${error ? `, ${error.message}` : ''}`
        );
}

const middle = (times: number[]) =>
    [...times].sort((a, b) => a - b)[Math.floor(times.length / 2)];

/** What the first look adds: a film that does not play well would hide the freeze, or be one. */
function more({ frames, gestures }: Pass): Record<string, number> {
    return {
        'sa venue': middle(gestures.map(({ at, seen }) => (seen ?? 0) - at)),
        'entre deux images': middle(
            frames.slice(1).map((at, i) => at - frames[i])
        ),
    };
}

function measure(rounds: number, outFile: string): void {
    const named = /^film-picture-(.+)-speed\.mts$/.exec(
        basename(fileURLToPath(import.meta.url))
    )?.[1];
    const { film, switches } = WAYS[named ?? KEPT];
    const file = makeFilm(film);
    // Its data too: the shaders the graphics side keeps would hide the first time.
    const folder = mkdtempSync(join(tmpdir(), 'petite-image-'));
    const times: Record<string, number[]> = { temoin: [] };
    try {
        run('prepare', [PROBE, 'prepare', folder], {
            ...process.env,
            AURORA_FILM_4K: file,
        });
        // A window this time, not node.
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        for (let n = 1; n <= rounds; n++) {
            const written = join(folder, `passage-${n}.json`);
            run(`launch ${n}`, [...switches, PROBE, folder, String(n)], env);
            const pass: Pass | null = existsSync(written)
                ? JSON.parse(readFileSync(written, 'utf8'))
                : null;
            const why = wrong(pass);
            if (!pass || why) throw new Error(`launch ${n}: ${why}`);
            const { picture, witness } = gaps(pass);
            times.temoin.push(witness);
            const said = { 'petite-image': picture, ...(named && more(pass)) };
            for (const [name, time] of Object.entries(said))
                (times[name] ??= []).push(time);
        }
    } finally {
        rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
    }
    writeFileSync(outFile, JSON.stringify({ rounds, times }, null, 2));
}

const [ceilings, rounds, outFile] = process.argv.slice(2);
try {
    if (ceilings !== '-' || !(Number(rounds) > 0) || !outFile)
        throw new Error('usage: film-picture-speed.mts - <rounds> <out.json>');
    measure(Number(rounds), resolve(outFile));
} catch (error) {
    console.error(String(error));
    process.exitCode = 2;
}
