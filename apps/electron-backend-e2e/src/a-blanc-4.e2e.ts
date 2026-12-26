// THROWAWAY (window 7): one machine of the dry run, see a-blanc.ts.
import { playDry } from './a-blanc';
import { test } from './electron-test-fixtures';

test('@electron the probes of the speed measures, once each (4)', async ({
    dataDir,
    request,
}) => {
    test.setTimeout(19 * 60_000);
    await playDry(["listes-court-a-m4","listes-fixe-a-m4","listes-fixe-b-m4","listes-court-b-m4"], 4, { dataDir, request });
});
