export interface Goal { apiname: string; name?: string; description?: string; icon?: string; icongray?: string; achieved: number; percent: number }
export interface Found<T> { appid: number; achievement: T }

export type Flag = 'missable' | 'grind' | 'skip';
export type Flags = Record<string, Flag>;
export const FLAGS: Record<Flag, string> = { missable: 'Missable', grind: 'Grind', skip: 'Skip' };
export const flagsKey = (appid: number) => `vanguard-flags-${appid}`;

/** Locked achievements go Missable, unflagged, Grind, Skip. The order within each, and of unlocked ones, is kept. */
export function orderByFlag<T extends { apiname: string; achieved: number }>(list: T[], flags: Flags) {
    const rank = (a: T) => a.achieved ? 4 : { missable: 0, none: 1, grind: 2, skip: 3 }[flags[a.apiname] ?? 'none'];
    return [...list].sort((a, b) => rank(a) - rank(b));
}

/** A word for the share of players who have it. 0 means Steam gave no figure. */
export function rarity(percent: number) {
    if (percent <= 0) return '';
    return percent >= 50 ? 'Common' : percent >= 20 ? 'Uncommon' : percent >= 5 ? 'Rare' : 'Very rare';
}

/** Completed games, and how many per year of their latest unlock, newest first. */
export function completions(lists: Iterable<{ achieved: number; unlocktime: number }[]>) {
    let total = 0;
    const years = new Map<number, number>();
    for (const list of lists) {
        if (!list.length || list.some(a => !a.achieved)) continue;
        total++;
        const last = Math.max(...list.map(a => a.unlocktime));
        if (!last) continue;
        const year = new Date(last * 1000).getFullYear();
        years.set(year, (years.get(year) ?? 0) + 1);
    }
    return { total, years: [...years].sort((a, b) => b[0] - a[0]) };
}

/** Locked achievements most players have, unlocked ones few players have, and games with little left. */
export function findGoals<T extends Goal>(byGame: Map<number, T[]>, limit = 20, skipped: (appid: number, apiname: string) => boolean = () => false) {
    const all = [...byGame].flatMap(([appid, list]) => list.map(achievement => ({ appid, achievement })));
    return {
        // A share of 0 means Steam gave no figure, so it says nothing about how easy or rare it is.
        easiest: all.filter(x => !x.achievement.achieved && x.achievement.percent > 0 && !skipped(x.appid, x.achievement.apiname))
            .sort((a, b) => b.achievement.percent - a.achievement.percent).slice(0, limit),
        rarest: all.filter(x => x.achievement.achieved && x.achievement.percent > 0)
            .sort((a, b) => a.achievement.percent - b.achievement.percent).slice(0, limit),
        almost: [...byGame]
            .map(([appid, list]) => ({ appid, left: list.filter(a => !a.achieved).length, done: list.filter(a => a.achieved).length }))
            .filter(g => g.done > 0 && g.left > 0 && g.left <= 5)
            .sort((a, b) => a.left - b.left || b.done - a.done),
    };
}
