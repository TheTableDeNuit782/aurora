import type { Page, Request } from '@playwright/test';

/**
 * 5-ESSAI-SANS-ANIMATIONS-RESEAU-SANS-FIN-INSTABLE-F5, a probe for one night:
 * a file of the app asked and never over. What Chromium said of it, what the
 * page holds of it, what the server still answers.
 */
const START = Date.now();
const told = new WeakMap<Page, Map<string, string[]>>();

function since(): string {
    return ((Date.now() - START) / 1000).toFixed(1);
}

/** Every event of each file of the app, as Chromium itself says it. */
export async function watchChromium(page: Page): Promise<void> {
    const lines = new Map<string, string[]>();
    told.set(page, lines);
    const urls = new Map<string, string>();
    const say = (id: string, what: string): void => {
        const url = urls.get(id);
        if (!url) return;
        const list = lines.get(url) ?? [];
        list.push(`${since()}#${id.split('.').pop()} ${what}`);
        lines.set(url, list);
    };
    const cdp = await page.context().newCDPSession(page);
    cdp.on('Network.requestWillBeSent', (e) => {
        if (!/\.js(?:\?|$)/.test(e.request.url)) return;
        urls.set(e.requestId, e.request.url);
        const from = new URL(e.documentURL).pathname.split('/').pop();
        say(e.requestId, `send ${e.initiator.type} /${from}`);
    });
    cdp.on('Network.requestServedFromCache', (e) => say(e.requestId, 'mem'));
    cdp.on('Network.responseReceived', (e) =>
        say(
            e.requestId,
            `resp ${e.response.status}${e.response.fromDiskCache ? ' disk' : ''} c${e.response.connectionId}`
        )
    );
    cdp.on('Network.loadingFinished', (e) => say(e.requestId, 'end'));
    cdp.on('Network.loadingFailed', (e) =>
        say(e.requestId, `fail ${e.errorText}`)
    );
    await cdp.send('Network.enable');
}

async function within(answer: Promise<unknown>, ms = 4_000): Promise<string> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const silent = new Promise<string>((resolve) => {
        timer = setTimeout(() => resolve('SILENT'), ms);
    });
    try {
        return String(await Promise.race([answer, silent]));
    } catch (error) {
        return `ERR ${String(error).split('\n')[0].slice(0, 70)}`;
    } finally {
        clearTimeout(timer);
    }
}

/** One line, short: the tool keeps 900 signs of a message. */
export async function tellStuck(page: Page, request: Request): Promise<string> {
    const url = request.url();
    const name = JSON.stringify(url);
    const answer = await within(
        request.response().then((r) => r?.status() ?? 'none'),
        1_500
    );
    const kept = await within(
        page.evaluate(
            (file) =>
                performance
                    .getEntriesByName(file)
                    .map((entry) => {
                        const e = entry as PerformanceResourceTiming;
                        return `${Math.round(e.startTime)}+${Math.round(e.duration)} ${e.initiatorType} ${e.transferSize}b`;
                    })
                    .join(',') || 'nothing',
            url
        )
    );
    const server = await within(
        page.request.get(url).then((r) => r.status())
    );
    const fresh = await within(
        page.evaluate(
            `fetch(${name}, { cache: 'no-store' }).then((r) => r.text()).then((t) => t.length)`
        )
    );
    const cached = await within(
        page.evaluate(
            `fetch(${name}).then((r) => r.text()).then((t) => t.length)`
        )
    );
    const module = await within(
        page.evaluate(`import(${name}).then(() => 'here')`)
    );
    const events = (told.get(page)?.get(url) ?? ['nothing']).slice(-9);
    return `${url.split('/').pop()} on ${new URL(page.url()).pathname.split('/').slice(-2).join('/')} at ${since()}: resp=${answer} perf=${kept} server=${server} fresh=${fresh} cached=${cached} import=${module} cdp=[${events.join('; ')}]`;
}
