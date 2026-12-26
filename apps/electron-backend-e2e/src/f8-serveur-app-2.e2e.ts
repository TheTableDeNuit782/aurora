// THROWAWAY (window 8, 26 Dec 2026), never on master: a measure (f8-serveur-app.support.ts).
import { HOSTED_SERVER_PORT_LOCK } from './e2e-locks';
import { test } from './electron-test-fixtures';
import { jouer } from './f8-serveur-app.support';

// The phone server's fixed port: never two such e2e at once (e2e-locks.ts).
test.describe.configure({ lock: HOSTED_SERVER_PORT_LOCK });

test('@electron « Démarrer le serveur » with the app part as before and without (2)', async ({
    dataDir,
}) => {
    await jouer(dataDir);
});
