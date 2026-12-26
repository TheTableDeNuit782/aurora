// THROWAWAY (window 8, 26 Dec 2026), never on master: a measure (f8-tuiles-remontee.support.ts).
import { test } from './electron-test-fixtures';
import { jouer } from './f8-tuiles-remontee.support';

test('@electron @xtream back up the tiles of Direct: when does the long picture fall (1)', async ({
    dataDir,
    request,
}) => {
    await jouer(
        dataDir,
        request,
        ['comme aujourd’hui', 'sans animations', 'curseur en ombre'],
        4
    );
});
