import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PlaylistsService, SettingsStore } from '@iptvnator/services';
import {
    createSearchTitleMatcher,
    searchTextForms,
} from '@iptvnator/shared/interfaces';
import { of } from 'rxjs';
import {
    XtreamApiService,
    type XtreamCredentials,
} from '../services/xtream-api.service';
import type { XtreamCachedContentItem } from './pwa-cached-content';
import { searchTitles } from './pwa-title-search';
import { PwaXtreamDataSource } from './pwa-xtream-data-source';
import type { XtreamContentItem } from './xtream-data-source.interface';

const named = (names: readonly string[]): XtreamCachedContentItem[] =>
    names.map((name) => ({ name }));
const namesOf = (list: readonly XtreamCachedContentItem[]) =>
    list.map(({ name }) => name);

// 5-TEL-RECHERCHE-REPLIE-TOUT-F8 — each title folded once finds what folding
// it at each search found (`createSearchTitleMatcher`), no more, no less.
describe('searchTitles', () => {
    it('finds the titles of the rule itself, in the same order', () => {
        // Always the same draws: a red one can be read again.
        let seed = 20261222;
        const draw = (count: number) => {
            seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff;
            return (seed >>> 8) % count;
        };
        // Few letters, so that terms do meet titles; every joiner, a full
        // width hyphen (it folds into a plain one), marks, letters of two.
        const signs = [..."aabbeeéÉœ1 --'’ \u2011\uff0dᴴÎ"];
        const text = (longest: number) =>
            Array.from(
                { length: 1 + draw(longest) },
                () => signs[draw(signs.length)]
            ).join('');
        const names = Array.from({ length: 1500 }, () => text(9));
        const list = named(names);

        let met = 0;
        let twoForms = 0;
        for (let round = 0; round < 1500; round += 1) {
            const term = text(4);
            const matches = createSearchTitleMatcher(term);
            const expected = names.filter((name) => matches(name));
            const found = namesOf(searchTitles(list, term));
            if (found.join('|') !== expected.join('|')) {
                expect({ term, found }).toEqual({ term, found: expected });
            }
            met += expected.length > 0 ? 1 : 0;
            const { spaced, glued } = searchTextForms(term);
            twoForms += spaced !== glued ? 1 : 0;
        }
        // The draws say something: most terms meet, many have two forms.
        expect(met).toBeGreaterThan(750);
        expect(twoForms).toBeGreaterThan(75);
    });

    it('never meets a glued term by the spaced form of a title', () => {
        const list = named(['Lami-E', 'L’ami est là', 'Mon ami']);
        expect(namesOf(searchTitles(list, 'l’ami e'))).toEqual([
            'L’ami est là',
        ]);
    });

    it('reads the name, else the title, else the name of the stream', () => {
        const list: XtreamCachedContentItem[] = [
            { name: 'Dune' },
            { name: '', title: 'Dune II' },
            { stream_display_name: 'Dune HD' },
            { title: 'Autre' },
            {},
        ];
        expect(searchTitles(list, 'dune')).toEqual(list.slice(0, 3));
        expect(searchTitles(list, ' - ')).toEqual([]);
        expect(searchTitles([], 'dune')).toEqual([]);
    });
});

// 5-TEL-RECHERCHE-REPLIE-TOUT-F8 — every title was folded again at every
// search. The lock of the cause: a title is read once for as long as its
// list is kept, a sheet opened in between included.
describe('PwaXtreamDataSource, each title folded once', () => {
    let dataSource: PwaXtreamDataSource;
    let cache: Map<string, XtreamContentItem[]>;
    let reads: number;

    /** Each read of a listed title, counted from here on. */
    const countReads = (type: string) => {
        for (const row of cache.get(`p-${type}-content`) ?? []) {
            const name = row.name;
            Object.defineProperty(row, 'name', {
                configurable: true,
                enumerable: true,
                get: () => {
                    reads += 1;
                    return name;
                },
            });
        }
    };

    beforeEach(async () => {
        reads = 0;
        const getStreams = async (_: XtreamCredentials, type: string) =>
            [1, 2, 3].map((id) => ({
                ...(type === 'series' ? { series_id: id } : { stream_id: id }),
                name: `Été ${type} ${id}`,
            }));
        const playlists = {
            getPlaylistById: () => of(undefined),
            transformPlaylistMeta: () => of(null),
        };
        TestBed.configureTestingModule({
            providers: [
                PwaXtreamDataSource,
                { provide: XtreamApiService, useValue: { getStreams } },
                { provide: PlaylistsService, useValue: playlists },
                {
                    provide: SettingsStore,
                    useValue: { showFrenchContentOnly: signal(true) },
                },
            ],
        });
        dataSource = TestBed.inject(PwaXtreamDataSource);
        cache = (dataSource as unknown as { contentCache: typeof cache })
            .contentCache;
        for (const type of ['live', 'movie', 'series'] as const) {
            await dataSource.getContent(
                'p',
                {
                    serverUrl: 'http://localhost:3211',
                    username: 'demo',
                    password: 'secret',
                },
                type
            );
            countReads(type);
        }
    });

    afterEach(() => {
        delete (globalThis as { requestIdleCallback?: unknown })
            .requestIdleCallback;
    });

    it('a second search reads no title again', async () => {
        expect(
            await dataSource.searchContent('p', 'ete movie', ['movie'])
        ).toHaveLength(3);
        expect(reads).toBe(3);
        const found = await dataSource.searchContent('p', 'movie 2', ['movie']);
        expect(reads).toBe(3);
        expect(found).toHaveLength(1);
        expect(found[0]).toBe(cache.get('p-movie-content')?.[1]);
    });

    it('nor does a search after a sheet told more about a title', async () => {
        await dataSource.searchContent('p', 'ete', ['movie', 'series']);
        const movies = cache.get('p-movie-content');
        const series = cache.get('p-series-content');
        const patch = { tmdbId: 100, backdropUrl: 'https://e.com/b.png' };
        await dataSource.setContentMetadataIfMissing(
            { id: 2, type: 'movie' },
            'p',
            patch
        );

        // The store holds the old list: it is replaced, never changed.
        const enriched = cache.get('p-movie-content');
        expect(enriched).not.toBe(movies);
        expect(movies?.[1].tmdb_id).toBeUndefined();
        expect(enriched?.[1].tmdb_id).toBe(100);
        expect(cache.get('p-series-content')).toBe(series);

        reads = 0;
        const [found] = await dataSource.searchContent('p', 'movie 2', [
            'movie',
        ]);
        expect(found).toBe(enriched?.[1]);
        expect(reads).toBe(0);

        // The same sheet again tells nothing new: the list stays.
        await dataSource.setContentMetadataIfMissing(
            { id: 2, type: 'movie' },
            'p',
            patch
        );
        expect(cache.get('p-movie-content')).toBe(enriched);
    });

    it('the three lists are folded ahead, the page idle, before a search', async () => {
        const idle: ((deadline: unknown) => void)[] = [];
        Object.assign(globalThis, {
            requestIdleCallback: (run: (typeof idle)[0]) => idle.push(run),
        });
        dataSource.prepareSearch('p');
        await new Promise((done) => setTimeout(done));
        expect(idle).toHaveLength(1);
        expect(reads).toBe(0);
        idle[0]({ timeRemaining: () => 50 });
        expect(reads).toBe(9);

        reads = 0;
        const found = await dataSource.searchContent('p', 'ete', [
            'live',
            'movie',
            'series',
        ]);
        expect(reads).toBe(0);
        expect(found.map(({ type }) => type)).toEqual([
            ...Array(3).fill('live'),
            ...Array(3).fill('movie'),
            ...Array(3).fill('series'),
        ]);
    });
});
