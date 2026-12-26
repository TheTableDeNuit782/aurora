// THROWAWAY (window 8, 26 Dec 2026), never on master: a measure (f8-menus-fin.support.ts).
import { test } from './electron-test-fixtures';
import { jouer } from './f8-menus-fin.support';

test('@electron how soon a closed menu or list leaves a page that does not move (3)', async ({
    dataDir,
}) => {
    await jouer(dataDir);
});
