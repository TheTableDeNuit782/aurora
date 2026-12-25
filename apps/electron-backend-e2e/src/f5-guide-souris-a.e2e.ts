// THROWAWAY (window 5, 25 Dec 2026), never on master: what a still mouse meets once the TV guide is closed (f5-guide-souris.support.ts).
import { test } from './electron-test-fixtures';
import { jouer } from './f5-guide-souris.support';

test('@electron @xtream names what a still mouse meets once the TV guide is closed, while the channel plays', async ({
    dataDir,
    request,
}) => {
    await jouer(dataDir, request, false);
});
