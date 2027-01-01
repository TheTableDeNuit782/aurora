import {
    normalizeContentMetadataPatch,
    type ContentMetadataPatch,
} from '@iptvnator/shared/interfaces';
import {
    collectionSnapshotMatchesContent,
    collectionKey,
    cachedContentIdentity,
    itemCollectionKey,
    mergeCollectionItem,
    normalizeCollectionIdentity,
    typedCollectionRef,
    type CollectionKey,
} from './pwa-collection-identity';
import type { PwaCollectionStorage } from './pwa-collection-storage';
import type { XtreamContentItem } from './xtream-data-source.interface';
import {
    leftOutCacheKey,
    type XtreamCachedContentItem,
} from './pwa-cached-content';
import { rememberColdFavoriteMetadata } from './pwa-cold-favorite';
import { followTitles } from './pwa-title-search';

/** Catalog-only lookup keeps the original type order and prefers fully confirmed duplicates. */
export function findPwaCachedContent(
    cache: ReadonlyMap<string, readonly XtreamCachedContentItem[]>,
    playlistId: string,
    xtreamId: number,
    types: readonly ('live' | 'movie' | 'series')[],
    identity?: ContentMetadataPatch,
    accept?: (item: XtreamContentItem) => boolean
): XtreamContentItem | null {
    const expected = {
        tmdb_id: identity?.tmdbId,
        release_year: identity?.releaseYear,
    };
    for (const type of types) {
        let compatible: XtreamContentItem | null = null;
        const rows = cache.get(`${playlistId}-${type}-content`) ?? [];
        const beside = cache.get(leftOutCacheKey(playlistId, type));
        for (const list of beside ? [rows, beside] : [rows]) {
            for (const item of list) {
                if (cachedContentIdentity(item, type) !== xtreamId) continue;
                const candidate = item as XtreamContentItem;
                if (accept && !accept(candidate)) continue;
                if (collectionSnapshotMatchesContent(expected, candidate))
                    return candidate;
                if (
                    !compatible &&
                    collectionSnapshotMatchesContent(expected, candidate, true)
                )
                    compatible = candidate;
            }
        }
        if (compatible) return compatible;
    }
    return null;
}

/** The name a provider's row gives its title. */
export const providerTitle = (item: XtreamCachedContentItem): string =>
    item.title ?? item.name ?? item.stream_display_name ?? '';

/** Provider rows are normalized only when a catalog is fetched or saved. */
export function normalizePwaCatalogContent(
    items: readonly XtreamCachedContentItem[],
    type: 'live' | 'movie' | 'series'
): XtreamContentItem[] {
    return items.map((item) => completeRow({ ...item }, type));
}

// --- C781, PROTOTYPE (never for master): the form of the rows is chosen by `localStorage['synthetic-light']`.
// nothing: today's rows; '1': only the fields the app reads, one copy of each repeated word; '2': the same, and the
// addresses of the pictures in two pieces, the start shared by all.
type LightKind = 'live' | 'movie' | 'series';
type LooseRow = Record<string, unknown>;

const lightWords = new Map<string, string>();
/** One copy of a word many rows repeat: read from the phone, each row has its own. */
function oneCopy(value: unknown): unknown {
    if (typeof value !== 'string' || value.length > 16) return value;
    const known = lightWords.get(value);
    if (known !== undefined) return known;
    if (lightWords.size < 20_000) lightWords.set(value, value);
    return value;
}

let lastDate: unknown;
/** Titles come by lots: five films in six were added at the same second as the one before. */
const sameDate = (date: unknown): unknown =>
    date === lastDate ? lastDate : (lastDate = date);

/** A copy that holds no longer text alive: V8 keeps the whole of what a long slice was cut from. */
const ownText = (text: string): string =>
    text.length < 13 ? text : [text.slice(0, 1), text.slice(1)].join('');
const lightStarts = new Map<string, string>();
let lastStart = '';
function inTwoPieces(address: string): string {
    const cut = address.lastIndexOf('/') + 1;
    if (cut < 13 || address.length - cut < 1) return address;
    if (lastStart.length !== cut || !address.startsWith(lastStart)) {
        const start = address.slice(0, cut);
        let kept = lightStarts.get(start);
        if (kept === undefined) {
            if (lightStarts.size >= 1000) return address;
            kept = ownText(start);
            lightStarts.set(kept, kept);
        }
        lastStart = kept;
    }
    return lastStart + ownText(address.slice(cut));
}

function lightRow(
    given: XtreamCachedContentItem,
    type: LightKind,
    pieces: boolean
): XtreamContentItem {
    const row = given as unknown as LooseRow;
    const id = cachedContentIdentity(given, type);
    const title = providerTitle(given);
    const address = (given.poster_url ??
        given.stream_icon ??
        given.cover ??
        given.cover_big ??
        given.movie_image ??
        given.poster ??
        '') as string;
    const poster = pieces ? inTwoPieces(address) : address;
    const same = (picture: unknown): unknown =>
        picture === address ? poster : picture;
    const name = row['name'] ?? title;
    const rating = oneCopy(String(row['rating'] ?? ''));
    const added = sameDate(row['added'] ?? row['last_modified'] ?? '');
    const category = oneCopy(row['category_id'] ?? '');
    let light: LooseRow;
    if (type === 'movie') {
        light = {
            id,
            xtream_id: id,
            type,
            title,
            name,
            poster_url: poster,
            rating,
            added,
            category_id: category,
            stream_id: row['stream_id'],
            stream_icon: same(row['stream_icon']),
            container_extension: oneCopy(row['container_extension']),
        };
    } else if (type === 'series') {
        const behind = row['backdrop_path'];
        light = {
            id,
            xtream_id: id,
            type,
            title,
            name,
            poster_url: poster,
            rating,
            added,
            category_id: category,
            series_id: row['series_id'],
            cover: same(row['cover']),
            last_modified: row['last_modified'],
            releaseDate: oneCopy(row['releaseDate']),
            backdrop_path:
                pieces && Array.isArray(behind)
                    ? behind.map((one) =>
                          typeof one === 'string' ? inTwoPieces(one) : one
                      )
                    : behind,
        };
    } else {
        light = {
            id,
            xtream_id: id,
            type,
            title,
            name,
            poster_url: poster,
            rating,
            added,
            category_id: category,
            stream_id: row['stream_id'],
            stream_icon: same(row['stream_icon']),
            num: row['num'],
            epg_channel_id: row['epg_channel_id'],
            tv_archive: row['tv_archive'],
            tv_archive_duration: oneCopy(row['tv_archive_duration']),
            direct_source: row['direct_source'],
        };
    }
    if (row['tmdb_id'] !== undefined || row['release_year'] !== undefined) {
        light['tmdb_id'] = row['tmdb_id'];
        light['release_year'] = row['release_year'];
        Object.assign(
            light,
            normalizeCollectionIdentity(light as unknown as XtreamContentItem)
        );
    }
    if (row['original_title'] !== undefined)
        light['original_title'] = row['original_title'];
    if (row['backdrop_url'] !== undefined)
        light['backdrop_url'] = row['backdrop_url'];
    if (row['rating_imdb'] !== undefined)
        light['rating_imdb'] = row['rating_imdb'];
    if (row['added_at'] !== undefined) light['added_at'] = row['added_at'];
    return light as unknown as XtreamContentItem;
}

function completePwaCatalogContentToday(
    items: XtreamCachedContentItem[],
    type: LightKind
): XtreamContentItem[] {
    for (const item of items) completeRow(item, type);
    return items as XtreamContentItem[];
}

export function completePwaCatalogContent(
    items: XtreamCachedContentItem[],
    type: LightKind
): XtreamContentItem[] {
    const form = localStorage.getItem('synthetic-light');
    if (form !== '1' && form !== '2')
        return completePwaCatalogContentToday(items, type);
    return items.map((item) => lightRow(item, type, form === '2'));
}

/** What the screens read and the provider's row lacks, or names its own way. */
function completeRow(
    row: XtreamCachedContentItem,
    type: 'live' | 'movie' | 'series'
): XtreamContentItem {
    const xtreamId = cachedContentIdentity(row, type);
    const title = providerTitle(row);
    const posterUrl =
        row.poster_url ??
        row.stream_icon ??
        row.cover ??
        row.cover_big ??
        row.movie_image ??
        row.poster ??
        '';
    const item = row as XtreamContentItem;
    // Most providers' lists carry neither.
    if (item.tmdb_id !== undefined || item.release_year !== undefined)
        Object.assign(item, normalizeCollectionIdentity(item));
    item.added = row.added ?? row.last_modified ?? '';
    item.category_id = row.category_id ?? '';
    item.id = xtreamId;
    item.name = row.name ?? title;
    item.poster_url = posterUrl;
    item.rating = String(row.rating ?? '');
    item.title = title;
    item.type = type;
    item.xtream_id = xtreamId;
    return item;
}

/**
 * Cache enrichment loads alongside detail metadata and explicit Favorite writes.
 * Only the lists of the title's type are read, and a list none of whose rows
 * changes stays the same array: what is kept by list (its folded titles, its
 * index of the favorites) stays with it. A row is never changed in place, the
 * store holds the same list.
 */
export function enrichPwaCatalogCache(
    cache: Map<string, XtreamCachedContentItem[]>,
    playlistId: string,
    key: CollectionKey,
    patch: ContentMetadataPatch
): void {
    const target = typedCollectionRef(key);
    if (!target) return;
    const { id, type } = target;
    for (const cacheKey of [
        `${playlistId}-${type}-content`,
        leftOutCacheKey(playlistId, type),
    ]) {
        const content = cache.get(cacheKey);
        if (!content) continue;
        let enriched: XtreamCachedContentItem[] | undefined;
        for (let row = 0; row < content.length; row += 1) {
            if (cachedContentIdentity(content[row], type) !== id) continue;
            const current = content[row] as XtreamContentItem;
            const next = enrichPwaCatalogMetadata(current, patch);
            if (sameMetadata(current, next)) continue;
            enriched ??= [...content];
            enriched[row] = next;
        }
        if (!enriched) continue;
        cache.set(cacheKey, enriched);
        // The enrichment writes no name: the titles folded once still serve.
        followTitles(content, enriched);
    }
}

/** The four fields `enrichPwaCatalogMetadata` fills, unchanged. */
const sameMetadata = (
    current: XtreamContentItem,
    next: XtreamContentItem
): boolean =>
    current.tmdb_id === next.tmdb_id &&
    current.release_year === next.release_year &&
    current.original_title === next.original_title &&
    current.backdrop_url === next.backdrop_url;

/** Detail-only module: catalog evidence and each saved identity retain separate ownership. */
export function enrichPwaContentMetadata(
    storage: PwaCollectionStorage,
    playlistId: string,
    key: CollectionKey,
    current: XtreamContentItem | undefined,
    patch: ContentMetadataPatch
): XtreamContentItem | undefined {
    const normalized = normalizeContentMetadataPatch(patch);
    if (!normalized) return current;
    if (!current) {
        rememberColdFavoriteMetadata(storage, playlistId, key, normalized);
        enrichColdRecent(storage, playlistId, key, normalized);
        return undefined;
    }
    const enriched = enrichPwaCatalogMetadata(current, normalized);
    if (enriched === current) return current;
    const allSnapshots = storage.getCollectionItemsFromStorage();
    const snapshots = allSnapshots[playlistId] ?? {};
    const updated = { ...snapshots };
    for (const [storedKey, saved] of Object.entries(snapshots)) {
        if (itemCollectionKey(saved) === key)
            updated[storedKey] = mergeCollectionItem(saved, enriched);
    }
    // These are enrichment/cache writes; quota must not destroy readable collections.
    try {
        storage.saveCollectionItemsToStorage({
            ...allSnapshots,
            [playlistId]: updated,
        });
    } catch {
        /* optional cache */
    }

    const allRecent = storage.getRecentItemsFromStorage();
    const recent = allRecent[playlistId];
    if (recent) {
        storage.saveRecentItemsToStorage(
            {
                ...allRecent,
                [playlistId]: recent.map((entry) => {
                    const saved =
                        entry.collectionItem ?? snapshots[String(entry.id)];
                    if (
                        entry.id !== key &&
                        (!saved || itemCollectionKey(saved) !== key)
                    )
                        return entry;
                    const resolved = saved
                        ? mergeCollectionItem(saved, enriched)
                        : enriched;
                    return {
                        ...entry,
                        ...(entry.collectionItem
                            ? { collectionItem: resolved }
                            : {}),
                        ...(resolved.backdrop_url && !entry.backdropUrl
                            ? { backdropUrl: resolved.backdrop_url }
                            : {}),
                    };
                }),
            },
            { userEdit: false }
        );
    }
    return enriched;
}

/** Duplicate provider IDs can have distinct category rows; fill metadata in each row. */
export function enrichPwaCatalogMetadata(
    current: XtreamContentItem,
    patch: ContentMetadataPatch
): XtreamContentItem {
    const normalized = normalizeContentMetadataPatch(patch);
    if (
        !normalized ||
        !collectionSnapshotMatchesContent(
            current,
            {
                tmdb_id: normalized.tmdbId,
                release_year: normalized.releaseYear,
            },
            true
        )
    )
        return current;
    const known = normalizeCollectionIdentity(current);
    return {
        ...current,
        tmdb_id: known.tmdb_id ?? normalized.tmdbId,
        release_year: known.release_year ?? normalized.releaseYear,
        original_title: current.original_title || normalized.originalTitle,
        backdrop_url: current.backdrop_url || normalized.backdropUrl,
    };
}

/** Cold detail evidence belongs to Recent, never to another retained favorite. */
function enrichColdRecent(
    storage: PwaCollectionStorage,
    playlistId: string,
    key: CollectionKey,
    patch: ContentMetadataPatch
): void {
    const allRecent = storage.getRecentItemsFromStorage();
    const snapshots = storage.getCollectionItemsFromStorage()[playlistId] ?? {};
    const identity = { tmdb_id: patch.tmdbId, release_year: patch.releaseYear };
    const recent = allRecent[playlistId];
    if (!recent) return;
    storage.saveRecentItemsToStorage(
        {
            ...allRecent,
            [playlistId]: recent.map((entry) => {
                const saved =
                    entry.collectionItem ?? snapshots[String(entry.id)];
                if (
                    !saved ||
                    itemCollectionKey(saved) !== key ||
                    !collectionSnapshotMatchesContent(saved, identity, true)
                )
                    return entry;
                const known = normalizeCollectionIdentity(saved);
                return {
                    ...entry,
                    collectionItem: {
                        ...saved,
                        tmdb_id: known.tmdb_id ?? patch.tmdbId,
                        release_year: known.release_year ?? patch.releaseYear,
                        original_title:
                            saved.original_title || patch.originalTitle,
                        backdrop_url: saved.backdrop_url || patch.backdropUrl,
                    },
                };
            }),
        },
        { userEdit: false }
    );
}
