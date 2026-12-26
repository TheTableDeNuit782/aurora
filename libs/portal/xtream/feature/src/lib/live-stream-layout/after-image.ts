import { computed, effect, inject, NgZone, signal, type Signal } from '@angular/core';

/**
 * True once the image in which `shown` turned true is drawn, false again with
 * it. Opening a channel built the player, its column and its guide in one go,
 * the screen still for 52 to 81 ms (26 Dec 2026): what the eye reaches last
 * waits for that image. `requestAnimationFrame` alone runs before it is drawn;
 * the task after it, right behind, without waiting for the next one.
 */
export function afterImage(shown: Signal<boolean>): Signal<boolean> {
    const zone = inject(NgZone);
    const drawn = signal(false);
    effect((onCleanup) => {
        if (!shown() || ((globalThis as { __f5c?: number }).__f5c ?? 1) < 1) {
            drawn.set(false);
            return;
        }
        let task: ReturnType<typeof setTimeout> | undefined;
        const frame = zone.runOutsideAngular(() =>
            requestAnimationFrame(() => {
                task = setTimeout(() => zone.run(() => drawn.set(true)));
            })
        );
        onCleanup(() => {
            cancelAnimationFrame(frame);
            clearTimeout(task);
        });
    });
    return computed(() => {
        const now = shown();
        const later = drawn();
        return ((globalThis as { __f5c?: number }).__f5c ?? 1) < 1 ? now : later;
    });
}
