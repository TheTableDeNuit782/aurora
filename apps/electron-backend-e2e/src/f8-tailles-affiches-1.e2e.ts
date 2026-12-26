// THROWAWAY (window 8, 26 Dec 2026), never on master: a measure (f8-tailles-affiches.support.ts).
import { test } from './electron-test-fixtures';
import { jouer } from './f8-tailles-affiches.support';

test('@electron @xtream which size of poster asks the graphics card for a new program (1)', async ({
    dataDir,
    request,
}) => {
    await jouer(
        dataDir,
        request,
        [
            '500x750 webp',
            '600x900 webp',
            '1000x1500 webp',
            '680x1000 webp',
            '1000x1426 webp',
        ],
        2,
        false
    );
});
