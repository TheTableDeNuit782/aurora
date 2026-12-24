import {
    afterNextRender,
    effect,
    ElementRef,
    inject,
    Injector,
    untracked,
} from '@angular/core';
import type { GridListComponent } from '@iptvnator/portal/shared/ui';
import { CatalogShowcaseLayoutService } from '@iptvnator/portal/shared/util';
import { readCatalogHeaderLine } from './catalog-header-line';

/**
 * C676 A (Hugo, 24 Dec 2026): the provider back after a cut, the account's
 * strip leaves and Films or Series takes its showcase and its title back, in
 * the box that scrolls: the offset kept, the cards went down by all their
 * height. The browser's scroll anchoring lets go there, the box's own padding
 * changing with it. The title at the top is held instead, at the very top of
 * the page the first one: the showcase waits above, a scroll away.
 *
 * The strip coming (the provider cut), the cards went up as much: the title
 * at the top is held too; the page at its top stays there.
 *
 * Read in an effect of the page, which runs before its template is drawn;
 * put back in the render that draws it, before the browser paints. Built in
 * the page's injection context.
 */
export function keepCatalogPlaceUnderNotice(
    gridList: () => GridListComponent | undefined
): void {
    const layout = inject(CatalogShowcaseLayoutService);
    const host: HTMLElement = inject(ElementRef).nativeElement;
    const injector = inject(Injector);
    let shown = untracked(layout.noticeAbove);
    effect(() => {
        const notice = layout.noticeAbove();
        if (notice === shown) return;
        shown = notice;
        untracked(() => {
            const title = gridList()?.topTitle.anchor(!notice);
            if (!title) return;
            afterNextRender(
                () => {
                    // Its place is counted from the line under the header.
                    readCatalogHeaderLine(host);
                    gridList()?.topTitle.restore(title);
                },
                { injector }
            );
        });
    });
}
