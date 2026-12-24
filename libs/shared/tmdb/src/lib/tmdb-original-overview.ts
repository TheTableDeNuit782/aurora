import { languageCode } from './tmdb-language-fallback';
import type { TmdbDetails } from './tmdb.types';

/** A title's page as TMDB sends it with `translations` appended. */
export type TmdbDetailsWithTranslations<T extends TmdbDetails> = T & {
    translations?: {
        translations?: {
            iso_639_1?: string;
            iso_3166_1?: string;
            data?: { overview?: string };
        }[];
    };
};

/**
 * 5-TMDB-ENCORE-DEUX-DEMANDES-F1: the overview of the title's own language
 * when the app's has none, so the sheet no longer waits for a second page.
 * The translations themselves (5 KB in the middle, 16 KB at most) are dropped,
 * never kept.
 *
 * Taken only where it is the very text the title's own page gives: English of
 * the United States, or the one region that tells it. Several regions, or
 * none: the overview stays empty, and that page is asked as before. A title
 * of the app's own language has no other page to ask: left as it is.
 */
export function withOriginalOverview<T extends TmdbDetails>(
    answer: TmdbDetailsWithTranslations<T>,
    language: string
): T {
    if (!answer || typeof answer !== 'object') return answer;
    const { translations, ...rest } = answer;
    const page = rest as unknown as T;
    const all = translations?.translations;
    if (!Array.isArray(all) || page.overview?.trim()) return page;
    const original = page.original_language?.trim().toLowerCase();
    if (original === languageCode(language)) return page;
    const told = all.filter(
        (entry) => entry.iso_639_1 === original && entry.data?.overview?.trim()
    );
    const own =
        original === 'en'
            ? told.find((entry) => entry.iso_3166_1 === 'US')
            : told.length === 1
              ? told[0]
              : undefined;
    return own ? { ...page, overview: own.data?.overview } : page;
}
