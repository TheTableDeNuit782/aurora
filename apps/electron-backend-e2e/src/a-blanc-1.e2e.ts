// THROWAWAY (window 7): one machine of the dry run, see a-blanc.ts.
import { playDry } from './a-blanc';
import { test } from './electron-test-fixtures';

test('@electron the probes of the speed measures, once each (1)', async ({
    dataDir,
    request,
}) => {
    test.setTimeout(19 * 60_000);
    await playDry(["listes-fixe-a-m1","listes-court-a-m1","listes-court-b-m1","listes-fixe-b-m1"], 1, { dataDir, request });
});
