import { DestroyRef, NgZone } from '@angular/core';

/**
 * Films' and Series' column starts below the showcase, as tall as the window
 * under the bar: until the page has risen, the foot of its list is under the
 * window (`workspace-shell.component.scss`). Turned to its end with the mouse
 * on it, the list kept its last categories down there, and Tab went to them
 * unseen. The old Aurora's column stood in its page, which took over the
 * wheel at the list's end.
 *
 * Here the list gets, after its last line, as much room as it has under the
 * window: its end stops at the window's foot, the showcase still there. A
 * list that stands whole in the window gets none (Direct, the phone's
 * drawer).
 *
 * Measured when the mouse comes on the list, at each notch there and when
 * the keyboard reaches a line, never as the page scrolls: the cards' own
 * scroll costs nothing more. Set as the list's own padding, not as a
 * variable, which would restyle each of its lines.
 */
export function keepListEndInWindow(options: {
    /** The list, which scrolls. */
    list: HTMLElement;
    zone: NgZone;
    destroyRef: DestroyRef;
}): void {
    const { list, zone } = options;
    let room = 0;

    /** How far `bottom` is under the window's foot, in whole pixels. */
    const under = (bottom: number): number =>
        Math.max(0, Math.round(bottom - window.innerHeight));

    const measure = (): void => {
        // What the list has scrolled into its room stays, or the browser
        // would bring its lines back down: it goes as the list goes up.
        const used =
            list.scrollTop > 0
                ? Math.ceil(
                      list.scrollTop +
                          list.clientHeight -
                          (list.scrollHeight - room)
                  )
                : 0;
        const next = Math.max(
            under(list.getBoundingClientRect().bottom),
            Math.min(room, used)
        );
        if (next === room) return;
        room = next;
        list.style.paddingBottom = room ? `${room}px` : '';
    };

    const onFocus = (event: FocusEvent): void => {
        const line = event.target as HTMLElement;
        // A click focuses too: its line is seen already, and must not move
        // between the button's press and its release.
        if (!line.matches(':focus-visible')) return;
        measure();
        const hidden = under(line.getBoundingClientRect().bottom);
        if (hidden) list.scrollTop += hidden;
    };

    const passive = { passive: true } as const;
    zone.runOutsideAngular(() => {
        list.addEventListener('pointerenter', measure, passive);
        list.addEventListener('wheel', measure, passive);
        list.addEventListener('focusin', onFocus);
    });
    options.destroyRef.onDestroy(() => {
        list.removeEventListener('pointerenter', measure);
        list.removeEventListener('wheel', measure);
        list.removeEventListener('focusin', onFocus);
    });
}
