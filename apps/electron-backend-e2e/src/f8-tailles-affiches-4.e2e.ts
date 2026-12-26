// THROWAWAY (window 8, 26 Dec 2026), never on master: a measure (f8-tailles-affiches.support.ts).
import { test } from './electron-test-fixtures';
import { jouer } from './f8-tailles-affiches.support';

test('@electron @xtream which size of poster asks the graphics card for a new program (4)', async ({
    dataDir,
    request,
}) => {
    await jouer(
        dataDir,
        request,
        ['bornée', 'bornée, une seule carte'],
        2,
        true
    );
});
