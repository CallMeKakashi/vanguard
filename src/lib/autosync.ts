// The parts of syncing and writing that run on their own, kept apart from the app so they can be tested.
import { canTell, Shortcut } from './shortcuts';

interface Report { first: boolean; conflicts: string[] }

export interface SyncOps<S> {
    /** The appids running now. */
    running(): Promise<number[]>;
    saves(game: Shortcut): S[];
    sync(save: S, apply: boolean): Promise<Report>;
}

/**
 * Syncs, without asking, the saves of games that are not running. Only saves this PC has synced before,
 * with no conflict: the first sync and every conflict are settled by hand on the game's page.
 * `leftAlone` names games that may be running although nothing shows it.
 * Returns the games whose saves have a conflict or could not be synced.
 */
export async function autoSync<S extends { name: string }>(
    games: Shortcut[], all: Shortcut[], ops: SyncOps<S>, leftAlone: (game: Shortcut) => boolean = () => false,
): Promise<number[]> {
    // Asked again for each save: a game may have been started while the ones before it synced.
    const busy = async (name: string) => {
        const running = await ops.running();
        return all.some(g => (running.includes(g.appid) || leftAlone(g)) && ops.saves(g).some(s => s.name === name));
    };
    const failed: number[] = [];
    const done = new Set<string>();
    for (const game of games) {
        for (const save of ops.saves(game)) {
            if (done.has(save.name)) continue;
            done.add(save.name);
            try {
                // A folder shared with a running game is left alone too.
                if (await busy(save.name)) continue;
                const report = await ops.sync(save, false);
                if (report.first) continue;
                if (report.conflicts.length || (!await busy(save.name) && (await ops.sync(save, true)).conflicts.length)) failed.push(game.appid);
            } catch (error) {
                console.error(error);
                failed.push(game.appid);
            }
        }
    }
    return failed;
}

/** Whether background syncing must skip a game: nothing would show that it is running. */
export const unseen = (all: Shortcut[]) => (game: Shortcut) => !canTell(game, all);

/** Writes once Steam has been closed. Nothing when `stopped` says so, which leaving the screen must. */
export async function writeWhenClosed<T>(
    steamRunning: () => Promise<boolean>, write: () => Promise<T>, waiting: () => void, stopped: () => boolean,
    pause = () => new Promise<void>(done => setTimeout(done, 3000)),
): Promise<T | undefined> {
    while (await steamRunning()) {
        waiting();
        await pause();
        if (stopped()) return;
    }
    return stopped() ? undefined : write();
}
