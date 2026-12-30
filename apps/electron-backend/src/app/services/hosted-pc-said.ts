import { hostedPcFilm } from './hosted-pc-film';
import { hostedPcStops } from './hosted-pc-stops';
import type { PcSaid } from './pc-live';

/**
 * What the PC's page says to its server, for his backup too (the mobile app,
 * 5.1): its stops, what it reads, the places it lost, who it saw, its film.
 */
export const hostedPcSaid: PcSaid = {
    said: () => {
        const { pcStops, pcPlaying, pcLost, pcSeen } = hostedPcStops.now();
        return {
            playing: pcPlaying ?? [],
            without: [],
            stopped: pcStops,
            losses: pcLost ?? [],
            seen: pcSeen ?? [],
            film: hostedPcFilm.now(),
        };
    },
    onChange: (listener) => {
        hostedPcStops.onChange(listener);
        hostedPcFilm.onChange(listener);
    },
};
