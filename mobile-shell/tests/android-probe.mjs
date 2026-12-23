/** What the monthly session on Google's A55 (3.34) can lean on. A probe (window 4, 23 Dec 2026): it says, and judges nothing.
 * Nothing here needs root, « adb reverse » nor Playwright: that phone has none of them.
 *  1. a server inside the phone (toybox nc -L, one shell script), and what one request costs;
 *  2. Chrome opened on its page without its welcome screens;
 *  3. whether « dumpsys gfxinfo » sees the pictures of a page: one is held back 300 ms on purpose, the page counts its own beside.
 * ANDROID_HOME=/path/to/sdk node mobile-shell/tests/android-probe.mjs emulator-5554
 */
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

const PORT = 43410;
const HOME = '/data/local/tmp/aurora-probe';
const CHROME = 'com.android.chrome';
const CARDS = 300;

/** One process for each request. Its first line says what is asked; « /say?… » is only written down. */
export const SERVER = `read -r method path rest
while read -r line; do [ "\${#line}" -le 1 ] && break; done
case "$path" in
/say*) echo "$path" >> ${HOME}/said; body=${HOME}/empty; type=text/plain ;;
/) body=${HOME}/page.html; type=text/html ;;
*) body=${HOME}/empty; type=text/plain ;;
esac
size=$(stat -c %s "$body")
printf 'HTTP/1.1 200 OK\\r\\nContent-Type: %s\\r\\nContent-Length: %s\\r\\nConnection: close\\r\\n\\r\\n' "$type" "$size"
cat "$body"
`;
/** 300 cards, and the page's own count of its pictures, told once a second. */
export const PAGE = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<style>body{margin:0;background:#101018;color:#fff;font:14px sans-serif}main{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;padding:8px}
div{height:180px;border-radius:12px;background:linear-gradient(#345,#a63);box-shadow:0 4px 12px #000;padding:8px}</style>
<main>${Array.from({ length: CARDS }, (_, at) => `<div>Titre ${at + 1}</div>`).join('')}</main>
<script>
let last=0,shown=0,late=0,longest=0,held=false;
const look=(now)=>{if(last){const gap=now-last;shown++;if(gap>25)late++;longest=Math.max(longest,gap)}last=now;requestAnimationFrame(look)};
requestAnimationFrame(look);
addEventListener('scroll',()=>{if(held||scrollY<4000)return;held=true;const end=performance.now()+300;while(performance.now()<end);});
setInterval(()=>{fetch('/say?shown='+shown+'&late='+late+'&longest='+Math.round(longest)+'&held='+held+'&top='+Math.round(scrollY)+'&high='+innerHeight);shown=late=longest=0},1000);
</script>`;

if (process.argv[1].endsWith('android-probe.mjs')) {
    const serial = process.argv[2];
    if (!serial?.startsWith('emulator-') || !process.env.ANDROID_HOME) throw new Error('Set ANDROID_HOME and pass an emulator serial.');
    const bin = join(process.env.ANDROID_HOME, 'platform-tools/adb');
    const adb = (...args) => execFileSync(bin, ['-s', serial, ...args], { encoding: 'utf8', timeout: 30000, maxBuffer: 1 << 26 }).trim();
    /** Said whatever happens: one thing that fails must not hide the others. */
    const see = async (what, read) => {
        try {
            console.log(`SEEN ${what} : ${String(await read()).replace(/\s*\n\s*/g, ' | ').slice(0, 700)}`);
        } catch (error) {
            console.log(`SEEN ${what} : RATÉ, ${String(error.stderr || error.message).trim().replace(/\s*\n\s*/g, ' | ').slice(0, 400)}`);
        }
    };
    const here = mkdtempSync(join(tmpdir(), 'aurora-probe-'));
    let server;
    try {
        await see('nc du téléphone', () => adb('shell', 'toybox nc --help 2>&1 | head -n 3; toybox nc --help 2>&1 | grep -c -- -L'));
        for (const [name, text] of [['server.sh', SERVER], ['page.html', PAGE], ['empty', '']]) writeFileSync(join(here, name), text);
        adb('shell', 'mkdir', '-p', HOME);
        for (const name of ['server.sh', 'page.html', 'empty']) adb('push', join(here, name), `${HOME}/${name}`);
        adb('shell', `: > ${HOME}/said`);
        server = spawn(bin, ['-s', serial, 'shell', `toybox nc -s 127.0.0.1 -p ${PORT} -L sh ${HOME}/server.sh`], { stdio: 'ignore' });
        await delay(1500);
        await see('une demande', () => adb('shell', `printf 'GET /say?first HTTP/1.1\\r\\n\\r\\n' | toybox nc 127.0.0.1 ${PORT} | head -n 1; cat ${HOME}/said`));
        await see('vingt demandes de suite', () =>
            adb('shell', `s=$(date +%s%N); for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do printf 'GET / HTTP/1.1\\r\\n\\r\\n' | toybox nc 127.0.0.1 ${PORT} > /dev/null; done; echo $(( ($(date +%s%N) - s) / 20000000 )) ms chacune`)
        );

        // Chrome reads this file once it is named « the app being debugged »: no root for either.
        await see('Chrome', () => /versionName=\S+/.exec(adb('shell', 'dumpsys', 'package', CHROME))?.[0] ?? 'absent');
        adb('shell', `echo '_ --disable-fre --no-first-run --no-default-browser-check' > /data/local/tmp/chrome-command-line`);
        adb('shell', 'am', 'set-debug-app', '--persistent', CHROME);
        adb('shell', 'am', 'force-stop', CHROME);
        adb('shell', `: > ${HOME}/said`);
        await see('Chrome ouvre la page', () => adb('shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW', '-d', `http://127.0.0.1:${PORT}/`, CHROME));
        await delay(9000);
        await see('devant', () => adb('shell', 'dumpsys', 'activity', 'activities').split('\n').find((line) => line.includes('topResumedActivity')));
        await see('la page dit', () => adb('shell', `tail -n 2 ${HOME}/said`));

        const [wide, high] = /(\d+)x(\d+)/.exec(adb('shell', 'wm', 'size').split('\n').pop()).slice(1).map(Number);
        adb('shell', 'dumpsys', 'gfxinfo', CHROME, 'reset');
        adb('shell', `: > ${HOME}/said`);
        for (let flick = 0; flick < 12; flick++) {
            adb('shell', 'input', 'swipe', ...[wide / 2, high * 0.72, wide / 2, high * 0.27, 250].map((value) => String(Math.round(value))));
            await delay(400);
        }
        await delay(1500);
        await see('Android, ses images', () =>
            adb('shell', 'dumpsys', 'gfxinfo', CHROME)
                .split('\n')
                .filter((line) => /Total frames|Janky frames:|9[059]th percentile|Number (Missed|Slow|Frame)/.test(line))
                .slice(0, 9)
                .join('\n')
        );
        await see('la page, ses images', () => adb('shell', `cat ${HOME}/said`));
        await see('la mémoire de Chrome', () =>
            adb('shell', 'dumpsys', 'meminfo', CHROME)
                .split('\n')
                .filter((line) => /TOTAL PSS|Graphics:|GL mtrack|EGL mtrack|Gfx dev/.test(line))
                .join('\n')
        );
    } finally {
        // The phone as it was: no server, no file, Chrome no longer « debugged ».
        server?.kill();
        for (const left of [`pkill -f 'nc -s 127.0.0.1 -p ${PORT}'`, `rm -r ${HOME}`, 'rm /data/local/tmp/chrome-command-line', 'am clear-debug-app', `am force-stop ${CHROME}`]) {
            try {
                adb('shell', left);
            } catch {
                // Already gone.
            }
        }
        rmSync(here, { recursive: true, force: true });
    }
}
