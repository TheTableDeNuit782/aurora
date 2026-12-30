import { effect, inject, Injectable, untracked } from '@angular/core';
import type { LiveElsewhere } from '@iptvnator/services';
import {
    FirebaseRestClient,
    type LiveHeard,
    type LiveSaid,
} from '@iptvnator/shared/firebase-backup';
import { PhoneLive } from '@iptvnator/shared/firebase-backup/phone';
import {
    AURORA_PLAYING_MAX_STOPPED,
    AURORA_PLAYING_STOPPED_MS,
    parseAuroraElsewhereStops,
    parseAuroraPlayingUrls,
} from '@iptvnator/shared/interfaces';
import { PlayingStreamsService } from '@iptvnator/ui/playback/playing-streams';
import { PhoneFirebaseService } from './phone-firebase.service';
import { gesturesOwner } from './phone-gestures';
import { phoneDeviceId } from './phone-outgoing';

const all = <T>(
    devices: readonly LiveHeard[],
    of: (device: LiveHeard) => readonly T[]
): T[] => ([] as T[]).concat(...devices.map((device) => [...of(device)]));

/**
 * What Hugo plays on this phone, told to his PCs by his Firebase backup, and
 * what they play, asked right before « Compte plein » would show (the mobile
 * app, 5.1): the phone's app goes by no PC's server
 * (`aurora-playing-report.ts` is the page's a PC serves). Not connected:
 * nothing is told, and the sheet knows this phone alone, as before.
 *
 * Loaded a few seconds after the start (`phone-heard-start`), or with the
 * first question.
 */
@Injectable({ providedIn: 'root' })
export class PhonePlayingService {
    private readonly firebase = inject(PhoneFirebaseService);
    private readonly streams = inject(PlayingStreamsService);
    private live: { readonly owner: string; readonly it: PhoneLive } | null =
        null;

    constructor() {
        const { streams } = this;
        effect(() => {
            for (const said of [
                this.firebase.connected,
                streams.playingNow,
                streams.withoutPlaceNow,
                streams.stopsSoFar,
                streams.filmNow,
                streams.othersSeen.seenHere,
            ])
                said();
            untracked(() => this.current()?.changed());
        });
    }

    /** The app goes behind: the page stays awake until it is said. */
    async leave(): Promise<void> {
        await this.current()?.flush();
    }

    /** `LIVE_ELSEWHERE`. */
    async ask(): Promise<LiveElsewhere | null> {
        await this.firebase.woken;
        const heard = await this.current()?.read();
        if (!heard) return null;
        const pcs = heard.filter(({ pc }) => pc);
        return {
            pcPlaying: all(pcs, ({ playing }) => playing),
            pcLost: all(pcs, ({ losses }) => losses),
            stopped: all(heard, ({ stopped }) => stopped),
            seen: all(heard, ({ seen }) => seen),
        };
    }

    /** By the backup he is connected to; `null`: none. */
    private current(): PhoneLive | null {
        const { firebase } = this;
        const project = firebase.project();
        const owner = firebase.connected() ? gesturesOwner(project) : null;
        if (this.live?.owner === owner) return this.live?.it ?? null;
        this.live?.it.stop();
        this.live = null;
        if (owner === null) return null;
        const it: PhoneLive = new PhoneLive({
            client: new FirebaseRestClient(project),
            connection: () =>
                this.live?.it === it ? firebase.connection : null,
            onSession: (session) => firebase.keepSession(session),
            deviceId: phoneDeviceId,
            said: () => this.said(),
        });
        this.live = { owner, it };
        return it;
    }

    private said(): LiveSaid {
        const { streams } = this;
        return {
            pc: false,
            // A film on the phone itself takes no place, and stays its own.
            playing: parseAuroraPlayingUrls(streams.playingNow()),
            without: parseAuroraPlayingUrls(streams.withoutPlaceNow()),
            stopped: parseAuroraElsewhereStops(
                streams
                    .stopsWithin(AURORA_PLAYING_STOPPED_MS, Date.now())
                    .slice(-AURORA_PLAYING_MAX_STOPPED)
            ),
            losses: [],
            seen: streams.othersSeen.seenHere(),
            film: streams.filmNow(),
        };
    }
}
