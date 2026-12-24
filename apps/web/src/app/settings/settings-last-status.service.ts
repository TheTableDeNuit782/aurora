import { Injectable } from '@angular/core';
import type {
    FirebaseBackupStatus,
    HostedServerStatus,
} from '@iptvnator/shared/interfaces';

/**
 * 5-REGLAGES-SAUVEGARDE-ET-TELEPHONE-VIDES-D-ABORD-F3: what the main process
 * said last of the backup and of the phone's server. Their cards asked it at
 * every visit: the backup's opened on its sign-in fields though signed in,
 * the phone's on nothing, and what was under them moved once the answer came.
 * Now each opens on what is known and asks again behind; Settings asks as it
 * opens, so the first visit knows it too.
 */
@Injectable({ providedIn: 'root' })
export class SettingsLastStatus {
    /** Null before its first answer, and never one of a send under way. */
    backup: FirebaseBackupStatus | null = null;
    server: HostedServerStatus | null = null;
    /** The phone's code, as the card shows it. */
    phoneCode: string | null = null;

    keepBackup(status: FirebaseBackupStatus): void {
        if (status.state !== 'sending' && status.state !== 'restoring')
            this.backup = status;
    }

    /** Settings opened: asked before their pages are, never over an answer. */
    askAhead(): void {
        const main = typeof window === 'undefined' ? null : window.electron;
        const unheard = () => undefined;
        if (!this.backup)
            main?.firebaseBackupStatus?.().then((status) => {
                if (!this.backup) this.keepBackup(status);
            }, unheard);
        if (!this.server)
            main?.hostedServerControl?.('status').then((status) => {
                this.server ??= status;
            }, unheard);
    }
}
