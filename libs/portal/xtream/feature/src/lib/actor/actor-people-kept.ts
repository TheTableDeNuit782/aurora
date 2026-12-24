import { inject, Injectable } from '@angular/core';
import {
    type ActorFilmographyCredit,
    type ActorProfile,
    mapPersonFilmography,
    mapPersonProfile,
    TmdbCacheService,
    TmdbEnrichmentService,
} from '@iptvnator/services';

/** What the page draws of a person. */
export interface ActorPerson {
    readonly profile: ActorProfile;
    readonly filmography: ActorFilmographyCredit[];
}

/** The people kept; past it, the one shown longest ago leaves. */
const PEOPLE_KEPT = 5;

/** `last` if `answer` says the same: nothing is drawn again. */
function lastIfSame<T>(last: T | undefined, answer: T): T {
    return last && JSON.stringify(last) === JSON.stringify(answer)
        ? last
        : answer;
}

/**
 * The people whose page was shown last: opened again, it draws them in its
 * first picture, and reads TMDB's row all the same. It opened on its spinner
 * at each visit, a Back from a film too (5-ACTEUR-REVENU-DES-LA-1RE-IMAGE-F4).
 */
@Injectable({ providedIn: 'root' })
export class ActorPeopleKept {
    private readonly tmdb = inject(TmdbEnrichmentService);
    private readonly cache = inject(TmdbCacheService);
    private readonly kept = new Map<string, ActorPerson>();

    /** Null without TMDB, in another language, or once its rows were cleared. */
    last(personId: number): ActorPerson | null {
        if (!this.tmdb.isEnabled()) return null;
        return this.kept.get(this.key(personId)) ?? null;
    }

    /** TMDB's answer; without one, the person shown last stays. */
    async read(personId: number): Promise<ActorPerson | null> {
        const key = this.key(personId);
        const person = await this.tmdb.getPersonDetails(personId);
        if (!person) return this.last(personId);
        const last = this.kept.get(key);
        const shown = {
            profile: lastIfSame(last?.profile, mapPersonProfile(person)),
            // « tout les films et series qu'il a fait » (Hugo, 17 Nov 2026 at
            // 13:22): every credit, not the 80 newest.
            filmography: lastIfSame(
                last?.filmography,
                mapPersonFilmography(person, Number.POSITIVE_INFINITY)
            ),
        };
        this.kept.delete(key);
        this.kept.set(key, shown);
        const [oldest] = this.kept.keys();
        if (this.kept.size > PEOPLE_KEPT) this.kept.delete(oldest);
        return shown;
    }

    private key(personId: number): string {
        return `${personId}|${this.tmdb.language()}|${this.cache.clears()}`;
    }
}
