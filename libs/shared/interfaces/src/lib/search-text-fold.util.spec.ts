// Mesure jetable (5-TEL-1RE-RECHERCHE-PLIE-TOUS-LES-NOMS-F7), JAMAIS à commiter : tombe EXPRÈS en disant ses temps.
import { foldSearchLetters } from './search-text-fold.util';
import {
    normalizeGluedSearchText,
    normalizeSearchMatchText,
} from './title-search.util';

const INNER_JOINER_REGEXP = /[^\s]['’‘ʼ`´\-‐‑][^\s]/;
const WORD_JOINER_REGEXP =
    /(?<=[\p{L}\p{N}\p{M}])['’‘ʼ`´\-‐‑](?=[\p{L}\p{N}])/gu;
const JOINERS = /['’‘ʼ`´\-‐‑]/g;

// 1. Today's.
function foldToday(title: string): string {
    const text = normalizeSearchMatchText(title);
    if (!INNER_JOINER_REGEXP.test(title)) return text;
    const glued = normalizeGluedSearchText(title);
    return glued === text ? text : `${text}\n${glued}`;
}

// 2. The same, each letter beyond ASCII folded once for good.
const BEYOND = /[^ -~]/;
const BEYOND_ALL = /[^ -~]/gu;
const letters = new Map<string, string>();
function letterOf(letter: string): string {
    let plain = letters.get(letter);
    if (plain === undefined) {
        plain = foldSearchLetters(
            letter
                .normalize('NFKD')
                .replace(/[\u0300-\u036f]/g, '')
                .toLowerCase()
        );
        letters.set(letter, plain);
    }
    return plain;
}
function quick(value: string): string {
    const plain = (
        BEYOND.test(value) ? value.replace(BEYOND_ALL, letterOf) : value
    ).toLowerCase();
    return (
        BEYOND.test(plain)
            ? plain.replace(/[^\p{L}\p{N}]+/gu, ' ')
            : plain.replace(/[^a-z0-9]+/g, ' ')
    ).trim();
}
function foldQuick(title: string): string {
    const text = quick(title);
    if (!INNER_JOINER_REGEXP.test(title)) return text;
    const glued = quick(title.replace(WORD_JOINER_REGEXP, ''));
    return glued === text ? text : `${text}\n${glued}`;
}

// 3. Only the titles that may hold the word are folded.
function mayHold(title: string, word: string): boolean {
    if (title.toLowerCase().includes(word)) return true;
    if (!BEYOND.test(title) && !INNER_JOINER_REGEXP.test(title)) return false;
    return title
        .replace(JOINERS, '')
        .replace(BEYOND_ALL, (letter) =>
            letter >= '\u0300' && letter <= '\u036f'
                ? ''
                : letterOf(letter) || ' '
        )
        .toLowerCase()
        .includes(word);
}

let seed = 20270101;
const draw = (count: number): number => {
    seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
    return (seed >>> 8) % count;
};
const WORDS =
    "Le La Les L’ami d'Or Cœur Été Spider-Man MISSION Impossible Roi lion à Île homme nuit Dernier secret Amélie forêt maison rouge noir retour Partie guerre étoiles ville amour jamais voyage temps garçon Noël château".split(
        ' '
    );
const TITLES = Array.from({ length: 106_623 }, (_, at) => {
    let name = ['FR - ', 'FR - ', 'EN - ', '|FR| ', ''][draw(5)];
    for (let more = 2 + draw(4); more > 0; more -= 1)
        name += WORDS[draw(WORDS.length)] + (draw(9) ? ' ' : ' : ');
    return `${name}${at % 977} (${1950 + draw(76)})`;
});

describe('plier les noms', () => {
    it('dit ses temps', () => {
        const ms = (run: () => unknown): number => {
            const from = performance.now();
            run();
            return Math.round(performance.now() - from);
        };
        const times: Record<string, number[]> = { today: [], quick: [], sorted: [] };
        for (let turn = 0; turn < 4; turn += 1) {
            times['today'].push(ms(() => TITLES.map(foldToday)));
            times['quick'].push(ms(() => TITLES.map(foldQuick)));
            times['sorted'].push(
                ms(() =>
                    TITLES.filter((title) => mayHold(title, 'amelie')).map(foldQuick)
                )
            );
        }
        const apart = TITLES.filter((title) => foldToday(title) !== foldQuick(title));
        const lost = TITLES.filter(
            (title) => foldToday(title).includes('amelie') && !mayHold(title, 'amelie')
        );
        const points: string[] = [];
        for (let point = 0; point <= 0x10ffff; point += 1) {
            const one = `a${String.fromCodePoint(point)}b`;
            if (normalizeSearchMatchText(one) !== quick(one)) points.push(point.toString(16));
        }
        const accents = TITLES.filter((title) => BEYOND.test(title)).length;
        const joined = TITLES.filter((title) => INNER_JOINER_REGEXP.test(title)).length;
        expect(
            JSON.stringify({
                ...times,
                accents,
                joined,
                apart: apart.slice(0, 5),
                lost: lost.slice(0, 5),
                points: [points.length, points.slice(0, 20)],
            })
        ).toBe('SES TEMPS');
    }, 120_000);
});
