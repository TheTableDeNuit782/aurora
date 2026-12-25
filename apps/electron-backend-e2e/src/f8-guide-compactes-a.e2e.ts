// THROWAWAY (window 8, 25 Dec 2026), never on master: a measure (f8-guide-compactes.support.ts).
import { test } from './electron-test-fixtures';
import { jouer } from './f8-guide-compactes.support';

test('@electron @xtream the wheel over the TV guide in compact rows, words held at both edges against one, machine 1', async ({
    dataDir,
    request,
}) => {
    await jouer(dataDir, request);
});
