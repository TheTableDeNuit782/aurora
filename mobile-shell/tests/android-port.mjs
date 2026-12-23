/** Why « adb reverse tcp:43332 » is refused now and then (window 4, 23 Dec 2026, research B, solution 8). A probe: it says, and judges nothing.
 *  1. an outgoing connection of the phone sitting on 43332: is the port refused, and for how long once it is closed?
 *  2. the kernel left free to choose among 25 ports around ours: does it hand ours out?
 *  3. the same with « ip_local_reserved_ports »: does it still? do adb and the app still get them?
 *  4. what stays on the phone's own connections after the app is closed, for 75 s.
 * ANDROID_HOME=/path/to/sdk node mobile-shell/tests/android-port.mjs emulator-5554
 */
import { execFileSync, spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const OURS = [43330, 43331, 43332, 43333, 43334];
const LISTENER = 43411;
const NARROW = '43320 43344';
const KERNEL = '/proc/sys/net/ipv4/';
const STATES = { '01': 'ESTABLISHED', '02': 'SYN_SENT', '04': 'FIN_WAIT1', '05': 'FIN_WAIT2', '06': 'TIME_WAIT', '07': 'CLOSE', '08': 'CLOSE_WAIT', '09': 'LAST_ACK', '0A': 'LISTEN', '0B': 'CLOSING' };

/** Every TCP socket of the phone: its own port, the other side's, its state, who owns it. */
export function sockets(text) {
    return text
        .split('\n')
        .map((line) => /^\s*\d+: [0-9A-F]+:([0-9A-F]{4}) [0-9A-F]+:([0-9A-F]{4}) ([0-9A-F]{2}) \S+ \S+ \S+\s+(\d+)/.exec(line))
        .filter(Boolean)
        .map(([, here, there, state, uid]) => ({ port: parseInt(here, 16), other: parseInt(there, 16), state: STATES[state] ?? state, uid: Number(uid) }));
}

if (process.argv[1].endsWith('android-port.mjs')) {
    const serial = process.argv[2];
    if (!serial?.startsWith('emulator-') || !process.env.ANDROID_HOME) throw new Error('Set ANDROID_HOME and pass an emulator serial.');
    const bin = `${process.env.ANDROID_HOME}/platform-tools/adb`;
    const adb = (...args) => execFileSync(bin, ['-s', serial, ...args], { encoding: 'utf8', timeout: 30000, maxBuffer: 1 << 26, stdio: ['ignore', 'pipe', 'pipe'] }).trim();
    const shell = (line) => adb('shell', line);
    const see = async (what, read) => {
        try {
            console.log(`SEEN ${what} : ${String(await read()).replace(/\s*\n\s*/g, ' | ').slice(0, 900)}`);
        } catch (error) {
            console.log(`SEEN ${what} : RATÉ, ${String(error.stderr || error.message).trim().replace(/\s*\n\s*/g, ' | ').slice(0, 500)}`);
        }
    };
    const all = () => sockets(shell('cat /proc/net/tcp /proc/net/tcp6'));
    const said = (list) => list.map((s) => `${s.port}>${s.other} ${s.state} uid ${s.uid}`).join(', ') || 'rien';
    const reverse = (port) => {
        try {
            adb('reverse', `tcp:${port}`, 'tcp:9');
            adb('reverse', '--remove', `tcp:${port}`);
            return 'pris';
        } catch (error) {
            return `REFUSÉ (${String(error.stderr).trim().slice(0, 120)})`;
        }
    };
    const held = [];
    /** A command left running on the phone; killed at the end whatever happens. */
    const hold = (line) => {
        const child = spawn(bin, ['-s', serial, 'shell', line], { stdio: 'ignore' });
        held.push(child);
        return child;
    };
    const letGo = async () => {
        while (held.length) held.pop().kill();
        try {
            shell(`pkill -f 'nc .*127.0.0.1'`);
        } catch {
            // Nothing left to stop.
        }
        await delay(500);
    };
    /** Twenty connections of the phone to itself, their port left to the kernel. */
    const twenty = async () => {
        hold(`toybox nc -s 127.0.0.1 -p ${LISTENER} -L sleep 60`);
        await delay(1000);
        hold(`for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20; do (sleep 50 | toybox nc 127.0.0.1 ${LISTENER}) & done; wait`);
        await delay(3000);
        const mine = all().filter((s) => s.other === LISTENER);
        const taken = mine.map((s) => s.port).sort((a, b) => a - b);
        return `${mine.length} connexions, les nôtres données : ${taken.filter((p) => OURS.includes(p)).join(' ') || 'AUCUNE'} ; toutes : ${taken.join(' ')}`;
    };
    const before = { range: shell(`cat ${KERNEL}ip_local_port_range`).replace(/\s+/g, ' '), reserved: shell(`cat ${KERNEL}ip_local_reserved_ports`) };
    try {
        adb('root');
        adb('wait-for-device');
        await delay(1500);
        shell('am force-stop aurora.app');
        await see('le noyau', () => `${shell('uname -r')} ; au hasard entre ${before.range} ; réservés « ${before.reserved} » ; fin ${shell(`cat ${KERNEL}tcp_fin_timeout`)} s`);
        await see('les outils', () => shell('command -v ss netstat toybox sysctl'));
        await see('déjà sur nos ports', () => said(all().filter((s) => OURS.includes(s.port) || OURS.includes(s.other))));
        await see('combien de ports au hasard sont tenus', () => {
            const [low, high] = before.range.split(' ').map(Number);
            const list = all().filter((s) => s.port >= low && s.port <= high && s.state !== 'LISTEN');
            return `${list.length} : ${said(list)}`;
        });

        // 1. the fault, on purpose
        await see('43332 libre', () => reverse(43332));
        hold(`toybox nc -s 127.0.0.1 -p ${LISTENER} -L sleep 60`);
        await delay(1000);
        hold(`sleep 50 | toybox nc -s 127.0.0.1 -p 43332 127.0.0.1 ${LISTENER}`);
        await delay(1500);
        await see('une connexion sort par 43332', () => `${said(all().filter((s) => s.port === 43332))} ; adb : ${reverse(43332)}`);
        await letGo();
        const closed = Date.now();
        await see('la connexion fermée', async () => {
            const told = [];
            for (let answer = ''; answer !== 'pris' && Date.now() - closed < 100000; await delay(3000)) {
                answer = reverse(43332);
                told.push(`${Math.round((Date.now() - closed) / 1000)} s ${answer.slice(0, 6)} (${said(all().filter((s) => s.port === 43332))})`);
            }
            return told.length > 6 ? [...told.slice(0, 3), '…', ...told.slice(-3)].join(' ; ') : told.join(' ; ');
        });

        // 2 and 3. the kernel's own choice, without then with the reservation
        shell(`echo '${NARROW}' > ${KERNEL}ip_local_port_range`);
        await see('sans réserver', twenty);
        await letGo();
        shell(`echo '43330-43334' > ${KERNEL}ip_local_reserved_ports`);
        await see('réservés, relus', () => shell(`cat ${KERNEL}ip_local_reserved_ports`));
        await see('en réservant', twenty);
        await letGo();
        shell(`echo '${before.range}' > ${KERNEL}ip_local_port_range`);
        await see('sysctl -w fait la même chose', () => shell('sysctl -w net.ipv4.ip_local_reserved_ports=43330-43334'));
        await see('adb prend nos cinq ports réservés', () => OURS.map((port) => `${port} ${reverse(port)}`).join(', '));
        await see("l'app prend le sien, réservé", async () => {
            shell('am start -W -n aurora.app/fr.aurora.telephone.ui.MainActivity');
            await delay(8000);
            return said(all().filter((s) => OURS.includes(s.port) && s.state === 'LISTEN'));
        });

        // 4. what the closed app leaves behind
        await see('la page ouverte', () => said(all().filter((s) => OURS.includes(s.other))));
        shell('am force-stop aurora.app');
        const stopped = Date.now();
        for (const at of [1, 20, 45, 75]) {
            await delay(Math.max(0, at * 1000 - (Date.now() - stopped)));
            await see(`${at} s après avoir fermé l'app`, () => said(all().filter((s) => OURS.includes(s.other) || OURS.includes(s.port))));
        }
    } finally {
        // The phone as it was.
        await letGo();
        for (const [name, value] of [['ip_local_port_range', before.range], ['ip_local_reserved_ports', before.reserved]]) {
            try {
                shell(`echo '${value}' > ${KERNEL}${name}`);
            } catch {
                // Said above if the phone is gone.
            }
        }
    }
}
