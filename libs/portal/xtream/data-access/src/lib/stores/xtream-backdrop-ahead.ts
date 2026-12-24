import type { TmdbEnrichedCastMember } from '@iptvnator/shared/interfaces';

/** A touch screen as the only pointer: a phone, held either way. */
const TOUCH_ONLY_MEDIA = '(hover: none) and (pointer: coarse)';

/** What a merged series' sheet is asked ahead from. */
export interface SeriesHead {
    readonly tmdb_id?: unknown;
    readonly tmdb_directors?: TmdbEnrichedCastMember[];
    readonly backdrop_path?: readonly string[];
}

/**
 * 5-FICHE-GRANDE-IMAGE-DES-LE-SURVOL-F3 (24 Dec 2026): the wide picture at the
 * top of a merged sheet, asked and decoded while its card is only hovered: it
 * left once the sheet was drawn, and came after its head. The last one is
 * held: let go, it could be dropped before its sheet opens. Not by touch: a
 * finger that scrolls presses cards it never opens.
 */
export function backdropAhead(): (
    pictures: readonly string[] | undefined
) => void {
    const touchOnly =
        typeof globalThis.matchMedia === 'function' &&
        globalThis.matchMedia(TOUCH_ONLY_MEDIA).matches;
    let held: { url: string; image: HTMLImageElement } | null = null;
    return (pictures) => {
        const url = pictures?.[0];
        if (!url || touchOnly || held?.url === url) return;
        const image = new Image();
        image.src = url;
        // One that fails is the sheet's to say, once it opens.
        image.decode?.().catch(() => undefined);
        held = { url, image };
    };
}
