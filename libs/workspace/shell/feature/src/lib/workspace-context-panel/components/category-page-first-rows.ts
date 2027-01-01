import {
    computed,
    DOCUMENT,
    effect,
    inject,
    linkedSignal,
    signal,
    untracked,
    type Signal,
} from '@angular/core';
import { afterTheImage } from '@iptvnator/pipes';
import { DRAWER_SLIDE_MS } from '../../workspace-shell/category-page-ahead';

/** The list, and where it shows. */
export interface CategoryPageList {
    /** How many categories it has. */
    readonly total: Signal<number>;
    /** It is the phone's page, off the screen until its button is touched. */
    readonly page: Signal<boolean>;
    /** Nothing opens that page here (Films, Series): no row is ever seen. */
    readonly unseen: Signal<boolean>;
    /** A category is chosen: its row is brought in view. */
    readonly chosen: Signal<boolean>;
}

export interface CategoryPageFirstRows {
    /** How many rows to build now. */
    readonly built: Signal<number>;
    /** The height of the rows to come, which the scroll bar counts; or null. */
    readonly room: Signal<string | null>;
}

/** The rows one step adds, each step after an image of its own. */
const LOT = 24;

/** `workspace-context-category-view-phone.scss`; the spec reads them there. */
export const CATEGORY_PAGE_SIZES = {
    row: 50,
    /** A group's head, the lowest line of the page. */
    head: 40,
} as const;

/**
 * 5-TEL-ONGLET-1RE-FOIS-LENT-F5: on a phone the categories wait off the screen,
 * and every row of them was built with the tab, in its first image: 142 on
 * Films, where no button opens them, 369 on Direct.
 *
 * Films and Series build none. Direct builds those its page shows, then the
 * others a few at a time, each lot after an image and once the page is idle
 * (`checkListFirstRows`, the same way in the boxes). A list that changes keeps
 * as many rows as were there: one scrolled down never shows a hole. With a
 * category chosen they all come at once: its row would be brought in view
 * later, under the finger. Anywhere else, all of them, as before.
 *
 * Called in an injection context.
 */
export function categoryPageFirstRows(
    list: CategoryPageList
): CategoryPageFirstRows {
    const view = inject(DOCUMENT).defaultView;
    const { total, page, unseen, chosen } = list;
    const { row, head } = CATEGORY_PAGE_SIZES;

    const built = linkedSignal<
        { total: number; page: boolean; unseen: boolean },
        number
    >({
        source: () => ({ total: total(), page: page(), unseen: unseen() }),
        computation: (now, previous) => {
            if (now.unseen) return 0;
            if (!view || !now.page || untracked(chosen)) return Infinity;
            const shown = Math.max(1, Math.ceil(view.innerHeight / head));
            return previous
                ? Math.max(
                      shown,
                      Math.min(previous.source.total, previous.value)
                  )
                : shown;
        },
    });
    effect((onCleanup) => {
        const now = built();
        if (!view || unseen() || now >= total()) return;
        onCleanup(afterTheImage(view, () => built.set(now + LOT)));
    });

    return {
        built,
        room: computed(() => {
            const waiting = unseen() ? 0 : total() - built();
            return waiting > 0 ? `${waiting * row}px` : null;
        }),
    };
}

/**
 * Open, or still sliding away: from Direct's open page to Films, by the bar
 * below, it would empty under the eye.
 *
 * Called in an injection context.
 */
export function categoryPageInView(isOpen: Signal<boolean>): Signal<boolean> {
    const view = inject(DOCUMENT).defaultView;
    const gone = signal(true);
    effect((onCleanup) => {
        if (isOpen()) {
            gone.set(false);
            return;
        }
        if (!view || untracked(gone)) return;
        const slid = view.setTimeout(() => gone.set(true), DRAWER_SLIDE_MS);
        onCleanup(() => view.clearTimeout(slid));
    });
    return computed(() => isOpen() || !gone());
}
