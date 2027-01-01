import type { Game } from '../types';
import type { Replay } from './recap.ts';

/** Elden Ring co-op ran under Spacewar, and from 31 December 2026 runs under TOXIKK. Both count as one game. */
export const SPACEWAR = 480;
export const TOXIKK = 324810;

/** Adds TOXIKK's time to Spacewar's entry and drops TOXIKK's own. Call after recent playtime is merged in. */
export function foldCoop(owned: Game[], recent: Game[]): Game[] {
    // A game Steam only lists as recently played still counts.
    const toxikk = owned.find(g => g.appid === TOXIKK) ?? recent.find(g => g.appid === TOXIKK);
    if (!toxikk) return owned;
    return owned.filter(g => g.appid !== TOXIKK).map(g => g.appid !== SPACEWAR ? g : {
        ...g,
        playtime_forever: g.playtime_forever + toxikk.playtime_forever,
        playtime_2weeks: (g.playtime_2weeks ?? 0) + (toxikk.playtime_2weeks ?? 0) || undefined,
        rtime_last_played: Math.max(g.rtime_last_played ?? 0, toxikk.rtime_last_played ?? 0) || undefined,
    });
}

/** The same for Steam's year in review, which lists the two apart. */
export function foldCoopReplay(replay: Replay | null): Replay | null {
    const toxikk = replay?.games.find(g => g.appid === TOXIKK);
    if (!replay || !toxikk) return replay;
    const coop = replay.games.find(g => g.appid === SPACEWAR);
    const merged = {
        appid: SPACEWAR,
        seconds: toxikk.seconds + (coop?.seconds ?? 0),
        share: toxikk.share + (coop?.share ?? 0),
        isNew: toxikk.isNew && (coop?.isNew ?? true),
    };
    return { ...replay, games: [...replay.games.filter(g => g !== toxikk && g !== coop), merged].sort((a, b) => b.seconds - a.seconds || b.share - a.share) };
}
