import { expect, type Locator } from '@playwright/test';
import sharp from 'sharp';

/** The brightest point of a box as it is drawn, 0 to 255: a light text's ink. */
export async function brightestPoint(box: Locator): Promise<number> {
    const { channels } = await sharp(await box.screenshot()).stats();
    return Math.max(...channels.slice(0, 3).map(({ max }) => max));
}

/**
 * A poster's frame as it is drawn, 0 to 255: the middle of its top line, and
 * its left one above the veil. The same line, unless something covers the top.
 */
export async function frameLines(poster: Locator) {
    const box = await poster.boundingBox();
    if (!box) throw new Error('no poster on the screen');
    const [x, y] = [Math.round(box.x), Math.round(box.y)];
    const ink = async (clip: { x: number; y: number }, along: 'x' | 'y') => {
        const line =
            along === 'x' ? { width: 20, height: 1 } : { width: 1, height: 20 };
        const shot = await poster.page().screenshot({
            clip: { ...clip, ...line },
        });
        const { channels } = await sharp(shot).stats();
        return Math.max(...channels.slice(0, 3).map(({ mean }) => mean));
    };
    return {
        top: await ink({ x: Math.round(x + box.width / 2 - 10), y }, 'x'),
        side: await ink({ x, y: Math.round(y + box.height * 0.2) }, 'y'),
    };
}

/**
 * A card lifted under the mouse, in whole pixels: how far it `rose`, and how
 * much of its top is `cut` by the boxes around it that hide what passes them.
 */
export async function liftedCard(card: Locator) {
    const settled = () =>
        card.evaluate(async (element) => {
            await Promise.all(
                element.getAnimations().map(({ finished }) => finished)
            );
            const { top } = element.getBoundingClientRect();
            let cut = 0;
            for (let box = element.parentElement; box;) {
                if (getComputedStyle(box).overflowY !== 'visible') {
                    cut = Math.max(cut, box.getBoundingClientRect().top - top);
                }
                box = box.parentElement;
            }
            return { top, cut: Math.round(cut) };
        });
    await card.page().mouse.move(1, 1);
    const { top } = await settled();
    await card.hover();
    const lifted = await settled();
    return { rose: Math.round(top - lifted.top), cut: lifted.cut };
}

/**
 * A card under the mouse, in whole pixels: the shape of its veil beside its
 * poster's, and how far its round is from the card's middle.
 */
export function hoveredCard(
    card: Locator,
    parts: { veil: string; poster: string; round: string }
) {
    return card.evaluate((element, { veil, poster, round }) => {
        const part = (css: string) => element.querySelector(css) as HTMLElement;
        const shape = (css: string, pseudo?: string) => {
            const style = getComputedStyle(part(css), pseudo);
            const frame =
                style.boxSizing === 'border-box'
                    ? 0
                    : 2 * parseFloat(style.borderTopWidth);
            return {
                width: Math.round(parseFloat(style.width) + frame),
                height: Math.round(parseFloat(style.height) + frame),
                lift: style.transform,
            };
        };
        const middle = (box: DOMRect) => [
            box.left + box.width / 2,
            box.top + box.height / 2,
        ];
        const [x, y] = middle(element.getBoundingClientRect());
        const [roundX, roundY] = middle(part(round).getBoundingClientRect());
        return {
            veil: shape(veil, '::before'),
            poster: shape(poster),
            round: [
                Math.round(Math.abs(roundX - x)),
                Math.round(Math.abs(roundY - y)),
            ],
        };
    }, parts);
}

/**
 * The wheel over a list, the mouse where it was: what it set in motion on the
 * cards (`parts`) that passed under it, how seen the `veil` of the one under
 * it was, how far the list went; then, the list at rest, that veil again, and
 * what the mouse moves on `next`, the next card it is put on.
 */
export async function motionsUnderTheWheel(
    list: Locator,
    {
        parts,
        veil,
        notches,
    }: { parts: string; veil: string; notches: readonly number[] },
    next: () => Locator
) {
    const page = list.page();
    const motions = await list.evaluateHandle((element, css) => {
        const seen = {
            now: new Set<string>(),
            /** Kept as the list comes to rest: the card then lights up. */
            onTheWay: null as string[] | null,
        };
        // SONDE, jetable.
        const marked = () => element.classList.contains('is-scrolling');
        const lines: ProbeLine[] = [];
        /** Where the last mark or wipe of the line in hand is. */
        let sign = -1;
        const open = () => {
            sign = -1;
            lines.push({ name: '', from: performance.now(), heard: [] });
        };
        const hear = (what: string, kind?: string) => {
            const { from, heard } = lines[lines.length - 1];
            const at = Math.round(Number(document.timeline.currentTime) - from);
            const on = marked();
            const same = heard
                .slice(sign + 1)
                .find(
                    (one) => one.what === what && one.at === at && one.on === on
                );
            if (kind && same) {
                same.kinds.push(kind);
                return;
            }
            heard.push({ at, on, what, kinds: kind ? [kind] : [] });
            if (!kind) sign = heard.length - 1;
        };
        Object.assign(window, { auroraProbe: lines });
        open();
        new MutationObserver(() => {
            if (marked()) hear('M');
            else open();
        }).observe(element, { attributeFilter: ['class'] });
        const short: Record<string, string> = {
            'box-shadow': 'b',
            opacity: 'o',
            transform: 't',
        };
        for (const [type, what] of [
            ['transitionrun', '+'],
            ['transitioncancel', '-'],
        ]) {
            element.addEventListener(type, (event) => {
                if (!(event.target as Element).matches(css)) return;
                const { propertyName: of } = event as TransitionEvent;
                hear(what, of.startsWith('border') ? 'c' : (short[of] ?? of));
            });
        }
        element.addEventListener('transitionrun', (event) => {
            const part = event.target as Element;
            const { propertyName } = event as TransitionEvent;
            if (part.matches(css)) {
                seen.now.add(`${part.classList[0]} ${propertyName}`);
            }
        });
        const moving = () => element.classList.contains('is-scrolling');
        new MutationObserver(() => {
            if (!moving()) {
                seen.onTheWay = [...(seen.onTheWay ?? []), ...seen.now];
            } else {
                // Two notches far enough apart, on a slow machine, let the
                // list rest: its card lights up, as it must, and what that set
                // in motion is told just after the next notch's mark, in the
                // same image. What moves under the mark is told an image later.
                requestAnimationFrame(() => {
                    hear('E');
                    if (moving()) seen.now.clear();
                });
            }
            seen.now.clear();
        }).observe(element, { attributeFilter: ['class'] });
        return seen;
    }, parts);
    const look = () =>
        list.evaluate((element, css) => {
            const lit = element.querySelector(css);
            return {
                top: element.scrollTop,
                moving: element.classList.contains('is-scrolling'),
                veil: lit && getComputedStyle(lit).opacity,
            };
        }, veil);
    const looks = [await look()];
    for (const notch of notches) {
        await page.mouse.wheel(0, notch);
        await page.waitForTimeout(40);
        looks.push(await look());
    }
    await list.evaluate(async (element) => {
        while (element.classList.contains('is-scrolling')) {
            await new Promise((later) => setTimeout(later, 20));
        }
    });
    const onTheWay = await motions.evaluate(
        (seen) => seen.onTheWay ?? Array.from(seen.now)
    );
    await page.waitForTimeout(300);
    const { veil: veilAtRest } = await look();
    type ProbeLine = {
        name: string;
        from: number;
        heard: { at: number; on: boolean; what: string; kinds: string[] }[];
    };
    const until = (mark: boolean, name = '') =>
        list.evaluate(
            async (element, [mark, name]) => {
                const { auroraProbe: lines } = window as unknown as {
                    auroraProbe: ProbeLine[];
                };
                const from = performance.now();
                while (
                    element.classList.contains('is-scrolling') !== mark &&
                    performance.now() - from < 2000
                ) {
                    await new Promise((later) => setTimeout(later, 4));
                }
                if (name) lines[lines.length - 1].name = name;
            },
            [mark, name] as const
        );
    let way = 100;
    for (const how of ['l', 'm']) {
        for (const late of [0, 5, 10, 15, 20, 30, 40, 60, 80, 120]) {
            for (let twice = 0; twice < 2; twice++) {
                await until(false, `${how}${late}`);
                if (late) await page.waitForTimeout(late);
                if (how === 'l') await look();
                await page.mouse.wheel(0, way);
                if (how === 'l') await look();
                await until(true);
                way = -way;
            }
        }
    }
    await until(false);
    const told = await page.evaluate(() => {
        const { auroraProbe: lines } = window as unknown as {
            auroraProbe: ProbeLine[];
        };
        const counted = (kinds: string[]) =>
            Array.from(new Set(kinds))
                .sort()
                .map(
                    (kind) =>
                        `${kind}${kinds.filter((one) => one === kind).length}`
                )
                .join('');
        return lines
            .filter(({ name }) => name)
            .map(({ name, heard }) => {
                let when = '';
                const said = heard.map(({ at, on, what, kinds }) => {
                    const now = `${at}${on ? '*' : ''}`;
                    const time = now === when ? '' : now;
                    when = now;
                    const many = what === '-' ? kinds.length : counted(kinds);
                    return `${time}${what}${many}`;
                });
                const wiped = heard.findIndex(({ what }) => what === 'E');
                const late =
                    wiped >= 0 &&
                    heard
                        .slice(wiped)
                        .some(({ what, on }) => what === '+' && on);
                return `${late ? 'TARD ' : ''}${name} ${said.join(' ')}`;
            });
    });
    const isLate = (line: string) => Number(line.startsWith('TARD'));
    told.sort((one, other) => isLate(other) - isLate(one));
    expect(told.join(' ; ')).toBe('');
    await next().hover();
    await page.waitForTimeout(300);
    const places = looks.map(({ top }) => top);
    return {
        went: Math.max(...places) - Math.min(...places),
        onTheWay,
        veilsOnTheWay: Array.from(
            new Set(
                looks
                    .filter((seen) => seen.moving && seen.veil !== null)
                    .map((seen) => seen.veil)
            )
        ),
        veilAtRest,
        atRest: await motions.evaluate((seen) => Array.from(seen.now)),
    };
}

/**
 * A click given while the list is still on its way, kept from the app: did it
 * reach a card? The list then goes back to its place.
 */
export async function clickOnTheWay(list: Locator, notch: number) {
    const page = list.page();
    const told = await list.evaluateHandle((element) => {
        const click = { moving: false, card: false };
        element.addEventListener(
            'click',
            (event) => {
                event.preventDefault();
                event.stopImmediatePropagation();
                click.moving = element.classList.contains('is-scrolling');
                click.card = !!(event.target as Element).closest('mat-card');
            },
            { capture: true, once: true }
        );
        return click;
    });
    const place = await list.evaluate((element) => element.scrollTop);
    await page.mouse.wheel(0, notch);
    await list.evaluate(async (element) => {
        while (!element.classList.contains('is-scrolling')) {
            await new Promise((later) => requestAnimationFrame(later));
        }
    });
    await page.mouse.down();
    await page.mouse.up();
    await list.evaluate(async (element, top) => {
        while (element.classList.contains('is-scrolling')) {
            await new Promise((later) => setTimeout(later, 20));
        }
        element.scrollTop = top;
    }, place);
    return told.jsonValue();
}
