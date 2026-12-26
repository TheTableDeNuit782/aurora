import {
    closeElectronApp,
    expect,
    launchElectronApp,
    test,
} from './electron-test-fixtures';

// PROBE (window 3, 26 Dec 2026), never delivered, red on purpose: what the
// real Electron does of the questions asked around a RELOAD of the page (the
// 7's doubt on edd8d8664f). Two kinds: a short script (as the mirror's), and
// one that waits 50 ms before it answers. Beside each, what « did-navigate »
// would have refused (window 3's remedy): a lost one must be refused, one that
// answers must not.
test('@probe @electron the questions asked around a reload', async ({
    dataDir,
}) => {
    test.setTimeout(300_000);
    const app = await launchElectronApp(dataDir);
    try {
        const seen = await app.electronApp.evaluate(
            async ({ BrowserWindow }) => {
                const page = BrowserWindow.getAllWindows()[0].webContents;
                page.setMaxListeners(0);
                const wait = (ms: number) =>
                    new Promise((done) => setTimeout(done, ms));
                interface Asked {
                    kind: string;
                    waits: boolean;
                    end: string;
                    refused: boolean;
                }
                const all: Asked[] = [];
                const open = new Set<Asked>();
                let navigations = 0;
                page.on('did-navigate', () => {
                    navigations++;
                    for (const one of open) if (!one.waits) one.refused = true;
                });
                page.on('did-stop-loading', () => {
                    for (const one of open) one.waits = false;
                });
                const ask = (kind: string, code: string) => {
                    const one: Asked = {
                        kind,
                        waits: !page.getURL() || page.isLoadingMainFrame(),
                        end: 'never',
                        refused: false,
                    };
                    all.push(one);
                    open.add(one);
                    const settle = (end: string) => () => {
                        one.end = end;
                        open.delete(one);
                    };
                    page.executeJavaScript(code).then(
                        settle('answered'),
                        settle('error')
                    );
                };
                const ROUNDS = 60;
                for (let round = 0; round < ROUNDS; round++) {
                    const asking = setInterval(() => {
                        ask('short', '1 + 1');
                        ask(
                            'slow',
                            'new Promise((done) => setTimeout(() => done(1), 50))'
                        );
                    }, 1);
                    await wait(100);
                    const loaded = new Promise<void>((done) =>
                        page.once('did-stop-loading', () => done())
                    );
                    // By the page itself (as Aurora does), then by the program.
                    if (round % 2) page.reload();
                    else
                        void page
                            .executeJavaScript('location.reload()')
                            .catch(() => undefined);
                    await Promise.race([loaded, wait(5_000)]);
                    await wait(100);
                    clearInterval(asking);
                    await wait(300);
                }
                await wait(5_000);
                const count = (kind: string, end: string, refused: boolean) =>
                    all.filter(
                        (one) =>
                            one.kind === kind &&
                            one.end === end &&
                            one.refused === refused
                    ).length;
                const of = (kind: string) => ({
                    asked: all.filter((one) => one.kind === kind).length,
                    answered: count(kind, 'answered', false),
                    answeredThoughRefused: count(kind, 'answered', true),
                    lostAndRefused: count(kind, 'never', true),
                    lostNotRefused: count(kind, 'never', false),
                    errors:
                        count(kind, 'error', false) +
                        count(kind, 'error', true),
                });
                return {
                    rounds: ROUNDS,
                    navigations,
                    short: of('short'),
                    slow: of('slow'),
                };
            }
        );
        expect(JSON.stringify(seen)).toBe('PROBE RELOAD');
    } finally {
        await closeElectronApp(app);
    }
});
