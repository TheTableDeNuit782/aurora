// THROWAWAY (window 8, 26 Dec 2026), never on master: a measure (f8-tailles-affiches.support.ts).
import { test } from './electron-test-fixtures';
import { jouer } from './f8-tailles-affiches.support';

test('@electron @xtream which size of poster asks the graphics card for a new program (2)', async ({
    dataDir,
    request,
}) => {
    await jouer(
        dataDir,
        request,
        [
            '300x450 webp',
            '400x600 webp',
            '667x1000 webp',
            '2000x3000 webp',
            '342x513 jpeg',
        ],
        2,
        false
    );
});
