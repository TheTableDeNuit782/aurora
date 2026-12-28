import type {
    HlsConfig,
    LoaderCallbacks,
    LoaderConfiguration,
    PlaylistLoaderConstructor,
    PlaylistLoaderContext,
} from 'hls.js';

/** The pieces a list names: the number of the first, and their file names. */
interface ListedPieces {
    readonly first: number;
    readonly names: readonly string[];
}

/**
 * Null when the list says nothing to compare: a list of qualities, names that
 * repeat, or a low latency one, whose next state hls.js asks for by address.
 */
function piecesOf(list: string): ListedPieces | null {
    if (!list.includes('#EXTINF') || list.includes('CAN-BLOCK-RELOAD=YES'))
        return null;
    const names = list
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith('#'))
        // A session changes the folder or what follows « ? », not the file.
        .map((address) => address.replace(/[?#].*$/, '').replace(/^.*\//, ''));
    if (new Set(names).size < names.length) return null;
    const first = /^#EXT-X-MEDIA-SEQUENCE:\s*(\d+)/m.exec(list);
    return { first: Number(first?.[1] ?? 0), names };
}

/** The same pieces under the same numbers, one at least in common. */
function goesOn(before: ListedPieces, after: ListedPieces): boolean {
    const from = Math.max(before.first, after.first);
    const to = Math.min(
        before.first + before.names.length,
        after.first + after.names.length
    );
    for (let number = from; number < to; number++) {
        if (
            before.names[number - before.first] !==
            after.names[number - after.first]
        )
            return false;
    }
    return from < to;
}

/**
 * DEFAUT-CHAINE-REFUSEE-RECHARGEE-TROP-TOT-F3: a provider sends a channel's
 * list to an address of its own, for a session, that hls.js reads every ten
 * seconds. Refused there three times (TF1, 28 Dec 2026), the channel was loaded
 * again from its source, which answered at once: the 20 s of picture it still
 * held were thrown away, and its speed with them.
 *
 * Here the list alone is asked at the source again, and hls.js goes on with
 * what it holds. Given to it only when it goes on from the one before: another
 * numbering would put the pieces at the wrong place.
 */
export class HlsListAgain {
    /** Of the last list read; null when no other can be compared with it. */
    private pieces: ListedPieces | null = null;
    /** Where the source sent last: hls.js keeps asking at its first address. */
    private address: string | null = null;
    private fromSource = false;

    /** `source`: the address the provider gave, before any redirect. */
    constructor(private readonly source: string) {}

    /** The next list is asked at the source, if its answer can be compared. */
    askSource(): void {
        this.fromSource = this.pieces !== null;
    }

    /** What hls.js loads its lists with, on top of `Lists`. */
    loader(Lists: PlaylistLoaderConstructor): PlaylistLoaderConstructor {
        const follow = this.follow.bind(this);
        return class extends Lists {
            constructor(private readonly hlsConfig: HlsConfig) {
                super(hlsConfig);
            }

            override load(
                context: PlaylistLoaderContext,
                config: LoaderConfiguration,
                callbacks: LoaderCallbacks<PlaylistLoaderContext>
            ): void {
                const { url, told } = follow(
                    context,
                    callbacks,
                    this.hlsConfig
                );
                super.load({ ...context, url }, config, told);
                // hls.js compares it with what it asks next.
                this.context = context;
            }
        };
    }

    /** Where hls.js's request really goes, and what it is told of it. */
    private follow(
        context: PlaylistLoaderContext,
        callbacks: LoaderCallbacks<PlaylistLoaderContext>,
        hlsConfig: HlsConfig
    ): { url: string; told: LoaderCallbacks<PlaylistLoaderContext> } {
        const type: string = context.type;
        // A sound or subtitles of their own.
        if (type !== 'manifest' && type !== 'level')
            return { url: context.url, told: callbacks };
        const opened = type === 'manifest';
        if (opened) {
            this.pieces = this.address = null;
            this.fromSource = false;
        }
        const { fromSource } = this;
        this.fromSource = false;
        const url = fromSource ? this.source : (this.address ?? context.url);
        const told: LoaderCallbacks<PlaylistLoaderContext> = {
            onSuccess: (response, stats, _asked, details) => {
                const before = this.pieces;
                const pieces =
                    opened || before ? piecesOf(String(response.data)) : null;
                this.pieces = pieces;
                if (!fromSource) {
                    callbacks.onSuccess(response, stats, context, details);
                    return;
                }
                if (!before || !pieces || !goesOn(before, pieces)) {
                    // Not asked there again until the channel is loaded anew.
                    this.pieces = null;
                    callbacks.onError(
                        { code: 0, text: 'Another list' },
                        context,
                        details,
                        stats
                    );
                    return;
                }
                this.address = response.url || url;
                // hls.js puts the pieces in their place by their number, then
                // refuses the list when their folder changed: it did, here.
                const { ignorePlaylistParsingErrors } = hlsConfig;
                hlsConfig.ignorePlaylistParsingErrors = true;
                try {
                    callbacks.onSuccess(response, stats, context, details);
                } finally {
                    hlsConfig.ignorePlaylistParsingErrors =
                        ignorePlaylistParsingErrors;
                }
            },
            onError: (error, _asked, details, stats) =>
                callbacks.onError(error, context, details, stats),
            onTimeout: (stats, _asked, details) =>
                callbacks.onTimeout(stats, context, details),
        };
        return { url, told };
    }
}
