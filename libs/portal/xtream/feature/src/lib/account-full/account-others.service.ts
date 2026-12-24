import { DestroyRef, inject, Injectable } from '@angular/core';
import { XtreamApiService } from '@iptvnator/portal/xtream/data-access';
import type { StreamAccount } from '@iptvnator/shared/interfaces';
import { readAccountUserInfo } from './account-user-info';
import { OthersSeenService } from './others-seen.service';

/**
 * A doubt is asked about again this long after the cut: the provider has
 * forgotten his own dead connection by then (305 to 307 s, see
 * `account-connections.ts`), and still counts a parent who took the place.
 */
export const DOUBT_ASKED_AGAIN_MS = 5.5 * 60_000;

/**
 * What the provider's answers say of who else is on an account, told to
 * {@link OthersSeenService}. A doubt goes with the first answer that counts
 * nobody. When he left the film cut, no panel asks any more: one read — no
 * place taken — settles it, or he would be asked for three hours about nobody.
 * Sure, it is said to his other devices at once ({@link OthersSeenService}).
 */
@Injectable({ providedIn: 'root' })
export class AccountOthersService {
    private readonly api = inject(XtreamApiService);
    private readonly seen = inject(OthersSeenService);
    private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();

    constructor() {
        inject(DestroyRef).onDestroy(() =>
            this.timers.forEach((timer) => clearTimeout(timer))
        );
    }

    /** Somebody else is counted there; `cut`: said of a film just cut. */
    note(account: StreamAccount, cut = false): void {
        const since = this.seen.note(account, cut);
        const { username } = account;
        if (since === null || this.timers.has(username)) return;
        const delay = since + DOUBT_ASKED_AGAIN_MS - Date.now();
        // Still counted that long after the cut: not his dead connection.
        if (delay <= 0) return this.seen.somebody(account);
        this.timers.set(
            username,
            setTimeout(async () => {
                this.timers.delete(username);
                if (!this.seen.inDoubt(account)) return;
                const userInfo = await readAccountUserInfo(this.api, account);
                this.read(account, userInfo);
                if (Number(userInfo?.active_cons) > 0)
                    this.seen.somebody(account);
            }, delay)
        );
    }

    /** An answer of the provider: does it count nobody at all? */
    read(
        account: StreamAccount,
        userInfo: Awaited<ReturnType<typeof readAccountUserInfo>>
    ): void {
        // Said, not left out: an unsaid count reads as zero elsewhere.
        if (String(userInfo?.active_cons ?? '').trim() === '0')
            this.seen.nobody(account);
    }
}
