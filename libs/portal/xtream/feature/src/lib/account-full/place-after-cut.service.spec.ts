import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { XtreamApiService } from '@iptvnator/portal/xtream/data-access';
import { DownloadsService } from '@iptvnator/services';
import {
    OTHERS_SEEN_KEY,
    PlayingAnywhereService,
    PlayingStreamsService,
    SeenThisEveningService,
} from '@iptvnator/ui/playback';
import { DOUBT_ASKED_AGAIN_MS } from './account-others.service';
import {
    OTHERS_SEEN_DOUBTS_KEY,
    OthersSeenService,
} from './others-seen.service';
import { PlaceAfterCutService } from './place-after-cut.service';

const FILM = 'http://x.example:8080/movie/u/p%40ss/9.mkv';

/** 3R-FILM-COUPE-REPART-SEUL-F1 (C647 B): may a film just cut start again? */
describe('PlaceAfterCutService', () => {
    const getAccountInfo = jest.fn();
    const downloads = signal<{ status: string; url: string }[]>([]);
    /** What this app stopped, and what his PC did once asked. */
    let stopped: string[];
    let elsewhere: string[];
    /** What his phone reads, seen from the PC; his PC, from the phone. */
    let phoneReads: string[];
    let pcReads: string[];
    const refreshElsewhereStops = jest.fn();

    beforeEach(() => {
        localStorage.removeItem(OTHERS_SEEN_KEY);
        localStorage.removeItem(OTHERS_SEEN_DOUBTS_KEY);
        downloads.set([]);
        getAccountInfo.mockReset();
        stopped = [];
        elsewhere = [];
        phoneReads = [];
        pcReads = [];
        refreshElsewhereStops.mockReset().mockResolvedValue(undefined);
        TestBed.configureTestingModule({
            providers: [
                { provide: XtreamApiService, useValue: { getAccountInfo } },
                { provide: DownloadsService, useValue: { downloads } },
                {
                    provide: PlayingStreamsService,
                    useValue: {
                        stoppedWithin: () => stopped,
                        losses: { within: () => [] },
                    },
                },
                {
                    provide: PlayingAnywhereService,
                    useValue: {
                        elsewhereStoppedWithin: () => elsewhere,
                        elsewhereHeldNow: () => phoneReads,
                        pcReadingNow: () => pcReads,
                        refreshElsewhereStops,
                    },
                },
            ],
        });
    });

    afterEach(() => {
        jest.useRealTimers();
        TestBed.resetTestingModule();
    });

    const ask = (userInfo: unknown, streamUrl = FILM, letGo?: boolean) => {
        getAccountInfo.mockResolvedValue({ user_info: userInfo });
        return TestBed.inject(PlaceAfterCutService).ask({
            streamUrl,
            userAgent: 'VLC',
            letGo,
        });
    };

    it('asks the account the address carries, once, never the film', async () => {
        await expect(
            ask({ active_cons: '0', max_connections: '1' })
        ).resolves.toBe('free');
        expect(getAccountInfo).toHaveBeenCalledTimes(1);
        expect(getAccountInfo).toHaveBeenCalledWith(
            {
                serverUrl: 'http://x.example:8080',
                username: 'u',
                password: 'p@ss',
                userAgent: 'VLC',
            },
            expect.objectContaining({ suppressErrorLog: true })
        );
    });

    it.each([
        // One place, one taken: whoever cut the film.
        ['full', { active_cons: '1', max_connections: '1' }],
        ['free', { active_cons: '1', max_connections: '2' }],
        ['full', { active_cons: 2, max_connections: 2 }],
        // The plan or the count unsaid: nothing to go by.
        ['unknown', { active_cons: '1', max_connections: '0' }],
        ['unknown', { max_connections: '1' }],
    ])('says « %s » for %j', async (place, userInfo) => {
        await expect(ask(userInfo)).resolves.toBe(place);
    });

    // DEFAUT-PARENT-COUPE-SIX-MINUTES (C655 = 3): « Compte plein » said after
    // a cut is somebody seen, for the starts of the next three hours.
    describe('who has the place of a film cut', () => {
        const FREE = { active_cons: '0', max_connections: '1' };
        const FULL = { active_cons: '1', max_connections: '1' };
        const seen = () =>
            TestBed.inject(OthersSeenService).lately({ username: 'u' });
        /** What his other devices are told. */
        const said = () => TestBed.inject(SeenThisEveningService).seenHere();
        const later = (ms: number) => jest.setSystemTime(Date.now() + ms);

        it('notes somebody, nobody on a free one', async () => {
            jest.useFakeTimers();
            await ask(FREE);
            expect(seen()).toBe(false);
            await ask(FULL);
            expect(seen()).toBe(true);
            // A doubt yet: his other devices are not told, nor once Aurora is
            // closed and opened again — this one still asks then.
            expect(said()).toEqual([]);
            const reopened = () =>
                TestBed.runInInjectionContext(() => new OthersSeenService());
            const [free, cutAgain, taken] = [
                reopened(),
                reopened(),
                reopened(),
            ];
            const account = {
                serverUrl: 'http://x.example:8080',
                username: 'u',
                password: 'p@ss',
            };
            later(60 * 60_000);
            expect(free.lately(account)).toBe(true);
            // Never sure by itself: the next answer tells.
            expect(free.inDoubt(account)).toBe(true);
            free.nobody(account);
            expect(free.lately(account)).toBe(false);
            // A film cut since: a doubt of its own.
            expect(cutAgain.note(account, true)).toBe(Date.now());
            expect(said()).toEqual([]);
            // Still counted that long after the cut: somebody.
            expect(taken.note(account)).toBeNull();
            expect(taken.inDoubt(account)).toBe(false);
            expect(said()).toEqual([{ username: 'u', at: Date.now() }]);
        });

        // His internet went: the provider counts his own dead connection for
        // five minutes, then nobody.
        it('takes it back when the account counts nobody within six minutes, never after', async () => {
            jest.useFakeTimers();
            const before = { u: Date.now() - 60_000 };
            localStorage.setItem(OTHERS_SEEN_KEY, JSON.stringify(before));
            const kept = (key = OTHERS_SEEN_KEY) =>
                JSON.parse(localStorage.getItem(key) ?? '{}');
            const doubts = () => kept(OTHERS_SEEN_DOUBTS_KEY);
            const since = Date.now();
            await ask(FULL);
            later(4 * 60_000);
            await ask(FULL);
            expect(doubts()).toEqual({ u: { since, at: Date.now() } });
            later(70_000);
            await ask({ max_connections: '1' });
            expect(doubts()).not.toEqual({});
            await ask(FREE);
            expect(doubts()).toEqual({});
            // Whoever was there before the cut stays known, and no later.
            expect(kept()).toEqual(before);
            expect(seen()).toBe(true);

            // Counted longer than a dead connection is: somebody.
            await ask(FULL);
            const at = Date.now();
            later(6 * 60_000);
            await ask(FREE);
            expect(kept()).toEqual({ u: at });
        });

        it.each([
            ['nobody', FREE, false],
            ['somebody', FULL, true],
        ])(
            'asks once more when he left the film: %s there',
            async (_, answer, there) => {
                jest.useFakeTimers();
                await ask(FULL);
                await jest.advanceTimersByTimeAsync(60_000);
                await ask(FULL);
                const at = Date.now();
                getAccountInfo.mockClear().mockResolvedValue({
                    user_info: answer,
                });
                await jest.advanceTimersByTimeAsync(
                    DOUBT_ASKED_AGAIN_MS - 60_001
                );
                expect(getAccountInfo).not.toHaveBeenCalled();
                expect(said()).toEqual([]);
                await jest.advanceTimersByTimeAsync(1);
                expect(seen()).toBe(there);
                // Sure now: said at once, nothing else asked of him.
                expect(said()).toEqual(there ? [{ username: 'u', at }] : []);
                await jest.advanceTimersByTimeAsync(60 * 60_000);
                expect(getAccountInfo).toHaveBeenCalledTimes(1);
                expect(seen()).toBe(there);
            }
        );

        it('asks no more once the doubt is gone', async () => {
            jest.useFakeTimers();
            await ask(FULL);
            await ask(FREE);
            getAccountInfo.mockClear();
            await jest.advanceTimersByTimeAsync(60 * 60_000);
            expect(getAccountInfo).not.toHaveBeenCalled();
        });

        it('sees nobody else in his own phone, which cut the film', async () => {
            phoneReads = [FILM];
            await expect(ask(FULL)).resolves.toBe('full');
            expect(seen()).toBe(false);
            // It let go since: the provider counts it a while.
            phoneReads = [];
            elsewhere = [FILM];
            await ask(FULL);
            expect(seen()).toBe(false);
            // Another account's film explains nothing.
            elsewhere = ['http://y.example/movie/a/b/1.mkv'];
            await ask(FULL);
            expect(seen()).toBe(true);
        });

        it('on the phone, asks his PC without holding « Compte plein » back', async () => {
            let answer: () => void = () => undefined;
            refreshElsewhereStops.mockReturnValue(
                new Promise<void>((resolve) => (answer = resolve))
            );
            await expect(ask(FULL)).resolves.toBe('full');
            expect(seen()).toBe(true);
            pcReads = [FILM];
            answer();
            await Promise.resolve();
            expect(seen()).toBe(false);
        });
    });

    it('counts a download of this account as ours, not another one', async () => {
        const full = { active_cons: '1', max_connections: '1' };
        downloads.set([
            { status: 'downloading', url: 'http://y.example/movie/a/b/1.mkv' },
            { status: 'paused', url: FILM },
        ]);
        await expect(ask(full)).resolves.toBe('full');
        downloads.set([{ status: 'downloading', url: FILM }]);
        await expect(ask(full)).resolves.toBe('free');
    });

    // APK-MOBILE.md, 3.19: the provider counts a stream five minutes more.
    it('takes this app’s own stops out for a channel it let go, never for a cut one', async () => {
        const full = { active_cons: '1', max_connections: '1' };
        const channel = 'http://x.example:8080/live/u/p%40ss/7.ts';
        stopped = [channel];
        await expect(ask(full, channel, true)).resolves.toBe('free');
        expect(refreshElsewhereStops).not.toHaveBeenCalled();
        await expect(ask(full, channel)).resolves.toBe('full');

        // Somebody else as well: one more than ours.
        const two = { active_cons: '2', max_connections: '1' };
        await expect(ask(two, channel, true)).resolves.toBe('full');
        // Another account's stop is nobody's place here.
        stopped = ['http://y.example/live/a/b/7.ts'];
        await expect(ask(full, channel, true)).resolves.toBe('full');
    });

    it('asks his PC for its stops before it says « full » of a channel let go', async () => {
        refreshElsewhereStops.mockImplementation(async () => {
            elsewhere = [FILM];
        });
        await expect(
            ask({ active_cons: '1', max_connections: '1' }, FILM, true)
        ).resolves.toBe('free');
        expect(refreshElsewhereStops).toHaveBeenCalledTimes(1);
    });

    it('says « unreachable » when the provider gives nothing', async () => {
        await expect(ask(undefined)).resolves.toBe('unreachable');
        getAccountInfo.mockRejectedValue(new Error('down'));
        await expect(
            TestBed.inject(PlaceAfterCutService).ask({ streamUrl: FILM })
        ).resolves.toBe('unreachable');
    });

    it.each([
        'https://example.com/films/42.mkv',
        'http://x.example/movie/u/p',
        'file:///D:/movie/u/p/9.mkv',
        '',
    ])('asks nothing for an address without an account: %s', async (url) => {
        await expect(ask({}, url)).resolves.toBe('unknown');
        expect(getAccountInfo).not.toHaveBeenCalled();
    });
});
