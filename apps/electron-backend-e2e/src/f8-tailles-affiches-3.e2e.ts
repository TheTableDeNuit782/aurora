// THROWAWAY (window 8, 26 Dec 2026), never on master: a measure (f8-tailles-affiches.support.ts).
import { test } from './electron-test-fixtures';
import { jouer } from './f8-tailles-affiches.support';

test('@electron @xtream which size of poster asks the graphics card for a new program (3)', async ({
    dataDir,
    request,
}) => {
    await jouer(
        dataDir,
        request,
        [
            '300x444 jpeg',
            '300x445 jpeg',
            '600x900 jpeg',
            '1000x1481 jpeg',
            '2025x3000 jpeg',
        ],
        2,
        false
    );
});
