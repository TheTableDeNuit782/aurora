import type {
    ElectronBridgeDbOperationEvent,
    PhoneDatabaseMessage,
    PhoneDatabaseQuestion,
} from '@iptvnator/shared/interfaces';
import { isDbAbortError } from './database-electron.service';
import { openPhoneDatabase } from './phone-database';

class FakeWorker {
    readonly heard: PhoneDatabaseQuestion[] = [];
    readonly terminate = jest.fn();
    onmessage?: (event: { data: PhoneDatabaseMessage }) => void;
    onerror?: (event: { message?: string }) => void;
    postMessage(question: PhoneDatabaseQuestion): void {
        this.heard.push(question);
    }
}

describe('the database of the phone, for its page', () => {
    const started: FakeWorker[] = [];
    const open = () =>
        openPhoneDatabase(() => {
            const worker = new FakeWorker();
            started.push(worker);
            return worker as unknown as Worker;
        });
    beforeEach(() => void started.splice(0));

    it('asks by the names of the PC, and gives each request its own answer', async () => {
        const database = open();
        expect(started).toEqual([]);

        const state = database.dbGetAppState('theme');
        const stopped = database.dbSaveContent('a', [], 'movie', 'import');
        const [worker] = started;
        expect(started).toHaveLength(1);
        expect(worker.heard).toEqual([
            { id: 1, channel: 'DB_GET_APP_STATE', args: ['theme'] },
            {
                id: 2,
                channel: 'DB_SAVE_CONTENT',
                args: ['a', [], 'movie', 'import'],
            },
        ]);

        const error = { name: 'AbortError', message: 'Stopped' };
        worker.onmessage?.({ data: { id: 2, error } });
        worker.onmessage?.({ data: { id: 1, result: 'dark' } });
        await expect(state).resolves.toBe('dark');
        const refusal = await stopped.catch((reason: unknown) => reason);
        expect(refusal).toMatchObject(error);
        expect(isDbAbortError(refusal)).toBe(true);
    });

    it('tells the steps of a long operation until its listener leaves', () => {
        const database = open();
        const told: ElectronBridgeDbOperationEvent[] = [];
        const leave = database.onDbOperationEvent((step) => told.push(step));
        void database.dbCancelOperation('import');
        const event = {
            operationId: 'import',
            operation: 'save-content',
            status: 'progress',
        } as ElectronBridgeDbOperationEvent;

        started[0].onmessage?.({ data: { event } });
        leave();
        started[0].onmessage?.({ data: { event } });
        expect(told).toEqual([event]);
    });

    it('refuses what waited when its worker falls, and starts another', async () => {
        const database = open();
        const waited = Promise.allSettled([
            database.dbGetAppState('one'),
            database.dbGetAppState('two'),
        ]);
        started[0].onerror?.({ message: 'out of memory' });
        const fallen = { reason: { message: 'out of memory' } };
        expect(await waited).toMatchObject([fallen, fallen]);
        expect(started[0].terminate).toHaveBeenCalledTimes(1);

        const next = database.dbGetAppState('one');
        expect(started).toHaveLength(2);
        // A file that does not load says nothing.
        started[1].onerror?.({});
        await expect(next).rejects.toThrow('The database did not start');
    });
});
