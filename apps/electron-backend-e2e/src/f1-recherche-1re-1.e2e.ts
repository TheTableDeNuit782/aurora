// THROWAWAY (window 1, 28 Dec 2026), never on master: a measure (f1-recherche.support.ts).
import { test } from './electron-test-fixtures';
import { jouer } from './f1-recherche.support';

test('@electron @xtream the first search of a launch, its drawings made at rest (1)', async ({
    dataDir,
    request,
}) => {
    await jouer(dataDir, request, 0);
});
