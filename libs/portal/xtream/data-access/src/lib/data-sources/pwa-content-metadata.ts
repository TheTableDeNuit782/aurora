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

/** Every field kept: the PC's rows, already light, and a few of the provider's. */
export function normalizePwaCatalogContent(
    items: readonly XtreamCachedContentItem[],
    type: 'live' | 'movie' | 'series'
): XtreamContentItem[] {
    return items.map((item) => completeRow({ ...item }, type));
}

/** What a provider's row may hold besides, that the screens read of a list. */
interface ProviderRow
    extends
        XtreamCachedContentItem,
        Partial<
            Pick<
                XtreamContentItem,
                | 'added_at'
                | 'direct_source'
                | 'epg_channel_id'
                | 'num'
                | 'original_title'
                | 'rating_imdb'
                | 'release_year'
                | 'tmdb_id'
                | 'tv_archive'
                | 'tv_archive_duration'
            >
        > {
    readonly backdrop_path?: unknown;
    readonly container_extension?: string;
    readonly releaseDate?: string;
}
type LightRow = {
    -readonly [Field in keyof ProviderRow]: ProviderRow[Field];
};

/**
 * A whole list of the provider as the screens read it, the lightest (C781,
 * Hugo, 1 Jan 2027 at 04:33: « si on peut, rapide et consommer moins »): only
 * the fields they read of a list — neither plot nor cast, which a title's own
 * page asks for. What the phone keeps stays whole (`writeKept`).
 * A word the row before has too is held once: read from the phone, each row
 * has its own « 7.5 », « mkv » and category. Rows come in runs of them: no
 * table of every word to fill.
 *
 * Each row is built small, never the provider's copied whole: the 106,623
 * films of a real account, copied, held the phone 1.2 to 1.9 s
 * (5-TEL-PREMIERS-FILMS-2-A-7-S-F7). A field the row lacks is never written,
 * not even empty: a favorite would lose its own (`mergeCollectionItem`).
 */
export function lightPwaCatalogContent(
    items: readonly XtreamCachedContentItem[],
    type: 'live' | 'movie' | 'series'
): XtreamContentItem[] {
    sharing = localStorage.getItem('synthetic-light') !== '2';
    let before: LightRow | undefined;
    return items.map((item) => {
        before = lightRow(item, type, before);
        return before as XtreamContentItem;
    });
}

let sharing = true;
/** The word of the row before, when it is the same one. */
const shared = <T>(word: T, before: unknown): T =>
    sharing && word === before ? (before as T) : word;

function lightRow(
    row: ProviderRow,
    type: 'live' | 'movie' | 'series',
    before: LightRow | undefined
): LightRow {
    const xtreamId = cachedContentIdentity(row, type);
    const title = providerTitle(row);
    const light: LightRow = {
        id: xtreamId,
        xtream_id: xtreamId,
        type,
        title,
        name: row.name ?? title,
        poster_url: providerPoster(row),
        rating: shared(String(row.rating ?? ''), before?.rating),
        added: shared(row.added ?? row.last_modified ?? '', before?.added),
        category_id: shared(row.category_id ?? '', before?.category_id),
    };
    if (row.stream_id !== undefined) light.stream_id = row.stream_id;
    if (row.stream_icon !== undefined) light.stream_icon = row.stream_icon;
    if (row.container_extension !== undefined)
        light.container_extension = shared(
            row.container_extension,
            before?.container_extension
        );
    if (row.series_id !== undefined) light.series_id = row.series_id;
    if (row.cover !== undefined) light.cover = row.cover;
    if (row.last_modified !== undefined)
        light.last_modified = shared(row.last_modified, before?.last_modified);
    if (row.releaseDate !== undefined)
        light.releaseDate = shared(row.releaseDate, before?.releaseDate);
    if (row.backdrop_path !== undefined)
        light.backdrop_path = row.backdrop_path;
    // Providers number films and series too, which nothing shows.
    if (type === 'live' && row.num !== undefined) light.num = row.num;
    if (row.epg_channel_id !== undefined)
        light.epg_channel_id = row.epg_channel_id;
    if (row.tv_archive !== undefined) light.tv_archive = row.tv_archive;
    if (row.tv_archive_duration !== undefined)
        light.tv_archive_duration = shared(
            row.tv_archive_duration,
            before?.tv_archive_duration
        );
    if (row.direct_source !== undefined)
        light.direct_source = row.direct_source;
    // Most providers' lists carry none of these.
    if (row.tmdb_id !== undefined || row.release_year !== undefined)
        Object.assign(light, normalizeCollectionIdentity(row));
    if (row.original_title !== undefined)
        light.original_title = row.original_title;
    if (row.backdrop_url !== undefined) light.backdrop_url = row.backdrop_url;
    if (row.rating_imdb !== undefined) light.rating_imdb = row.rating_imdb;
    if (row.added_at !== undefined) light.added_at = row.added_at;
    return light;
}

/** The picture a provider's row gives its title. */
const providerPoster = (row: XtreamCachedContentItem): string =>
    row.poster_url ??
    row.stream_icon ??
    row.cover ??
    row.cover_big ??
    row.movie_image ??
    row.poster ??
    '';

/** What the screens read and the provider's row lacks, or names its own way. */
function completeRow(
    row: XtreamCachedContentItem,
    type: 'live' | 'movie' | 'series'
): XtreamContentItem {
    const xtreamId = cachedContentIdentity(row, type);
    const title = providerTitle(row);
    const posterUrl = providerPoster(row);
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

// --- C781, MEASURED ONLY (never for master): the form chosen by `localStorage['synthetic-light']`, as in 9.17.
export function completePwaCatalogContent(
    items: XtreamCachedContentItem[],
    type: 'live' | 'movie' | 'series'
): XtreamContentItem[] {
    const form = localStorage.getItem('synthetic-light');
    if (form === '1' || form === '2') return lightPwaCatalogContent(items, type);
    for (const item of items) completeRow(item, type);
    return items as XtreamContentItem[];
}
