// THROWAWAY (window 8, 26 Dec 2026), never on master: a measure (f8-formes-affiches.support.ts).
import { test } from './electron-test-fixtures';
import { jouer } from './f8-formes-affiches.support';

test('@electron @xtream the first wheel down Films, with multisampling and without (1)', async ({
    dataDir,
    request,
}) => {
    await jouer(
        dataDir,
        request,
        [
            'petites cartes',
            'petites cartes, réglage',
            'petites cartes, réglage sans dessins',
        ],
        4
    );
});
