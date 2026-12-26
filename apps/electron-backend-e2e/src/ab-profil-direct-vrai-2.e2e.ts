// THROWAWAY (window 3): one machine, see ab-profil.ts.
import { test } from './electron-test-fixtures';
import { profileGestures } from './ab-profil';

test('@electron the gestures « direct-vrai », where the time goes (2)', async ({
    dataDir,
    request,
}) => profileGestures('direct-vrai', 2, dataDir, request));
