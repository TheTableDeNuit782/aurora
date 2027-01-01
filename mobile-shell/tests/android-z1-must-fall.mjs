/** The film without its fix, then the buttons, which fall (window 8, 1 Jan 2027): never committed to master. Takes up to 900 s. */
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Without its images: twenty times the same ones would fill the page.
const { SHOTS, ...env } = process.env;
for (const name of ['./pair-film-before.mjs', './pair-buttons-fall.mjs']) {
    const began = Date.now();
    const { status, stdout, stderr } = spawnSync(
        process.execPath,
        [fileURLToPath(new URL(name, import.meta.url)), process.argv[2]],
        { encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 }
    );
    const passed = stdout.split('\n').filter((line) => line.startsWith('PASS '));
    const seconds = Math.round((Date.now() - began) / 1000);
    if (status !== 0) {
        console.log(`FAIL ${name}, code ${status}, after ${passed.length} good step(s), ${seconds} s`);
        console.log(stdout.slice(-5000));
        console.log(stderr.slice(-2000));
        process.exit(1);
    }
    console.log(`PASS ${name}: ${passed.length} good steps, ${seconds} s ; the last: ${passed.at(-1)}`);
}
