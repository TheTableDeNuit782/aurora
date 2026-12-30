import type { PlaybackPositionData } from './playback-position.interface';
import type {
    PlayerContentInfo,
    ResolvedPortalPlayback,
} from './portal-playback.interface';
import { isRefusalClip, leastTitleSeconds } from './refusal-clip';

/** Pauses and waits of a film watched to its end in another player. */
const PAUSES_MAX_SECONDS = 600;

/**
 * A title handed to the phone's other player (VLC), as the app keeps it until
 * that player is closed, then says it again with where it stopped
 * (`OtherPlayer.java`): the page may have been closed meanwhile.
 */
export interface PhoneHandedFilm {
    readonly url: string;
    readonly content: PlayerContentInfo;
    /** Where it was handed over from. */
    readonly startSeconds: number;
    /** Its length, by what is known before it plays; 0: nobody knows. */
    readonly durationSeconds: number;
    /**
     * What the history keeps of it, by the sheet it left from. None from our
     * own player: its start holds it (`PlaybackHistoryGate`).
     */
    readonly seen?: unknown;
}

/** That title back, at the place to write. */
export interface PhoneFilmBack {
    readonly film: PhoneHandedFilm;
    readonly position: PlaybackPositionData;
    /** When the other player was closed (`Date.now()`). */
    readonly at: number;
}

/**
 * The words the app keeps for the page; null: nothing is awaited back, the
 * title has no place of its own (a live channel, a file).
 */
export function phoneHandedFilm(
    {
        streamUrl,
        startTime,
        contentInfo,
        knownDurationSeconds,
    }: Pick<
        ResolvedPortalPlayback,
        'streamUrl' | 'startTime' | 'contentInfo' | 'knownDurationSeconds'
    >,
    seen?: unknown
): string | null {
    if (!contentInfo) return null;
    const film: PhoneHandedFilm = {
        url: streamUrl,
        content: contentInfo,
        startSeconds: startTime ?? 0,
        durationSeconds: knownDurationSeconds ?? 0,
        seen,
    };
    return JSON.stringify(film);
}

/**
 * What an `aurora:app` event says of it. Null: it is another order, or there
 * is nothing to write and the place the title had stays.
 */
export function phoneFilmBack(event: Event): PhoneFilmBack | null {
    const { order, args } = (
        event as CustomEvent<{ order: string; args: unknown[] }>
    ).detail;
    if (order !== 'otherPlayerClosed') return null;
    // The file's own length, 0 when that player does not say it; when it was
    // closed, and for how long before that the title was there, the phone awake.
    const [said, seconds, fileSeconds, since, at] = args as [
        string,
        number,
        number,
        number,
        number,
    ];
    const film = JSON.parse(said) as PhoneHandedFilm;
    const { content, startSeconds, durationSeconds } = film;
    const least = leastTitleSeconds({
        knownDurationSeconds: durationSeconds,
        startTime: startSeconds,
    });
    if (isRefusalClip(fileSeconds, least)) return null;
    if (seconds > 0) {
        const position = {
            ...content,
            positionSeconds: seconds,
            durationSeconds: fileSeconds || durationSeconds || undefined,
        };
        return { film, position, at };
    }
    // VLC says zero of a film played to its end (it forgets both before it
    // closes), and of one closed before it began, or began again after he had
    // left it: open for as long as was left, and hardly more, it was played.
    const left = durationSeconds - startSeconds;
    const pauses = (at - since) / 1000 - left;
    if (durationSeconds <= 0 || left <= 0) return null;
    if (pauses < 0 || pauses > PAUSES_MAX_SECONDS) return null;
    const position = {
        ...content,
        positionSeconds: durationSeconds,
        durationSeconds,
    };
    return { film, position, at };
}
