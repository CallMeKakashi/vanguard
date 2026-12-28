export interface Goal { apiname: string; name?: string; description?: string; icon?: string; icongray?: string; achieved: number; percent: number }
export interface Found<T> { appid: number; achievement: T }

/** Locked achievements most players have, unlocked ones few players have, and games with little left. */
export function findGoals<T extends Goal>(byGame: Map<number, T[]>, limit = 20) {
    const all = [...byGame].flatMap(([appid, list]) => list.map(achievement => ({ appid, achievement })));
    return {
        // A share of 0 means Steam gave no figure, so it says nothing about how easy or rare it is.
        easiest: all.filter(x => !x.achievement.achieved && x.achievement.percent > 0)
            .sort((a, b) => b.achievement.percent - a.achievement.percent).slice(0, limit),
        rarest: all.filter(x => x.achievement.achieved && x.achievement.percent > 0)
            .sort((a, b) => a.achievement.percent - b.achievement.percent).slice(0, limit),
        almost: [...byGame]
            .map(([appid, list]) => ({ appid, left: list.filter(a => !a.achieved).length, done: list.filter(a => a.achieved).length }))
            .filter(g => g.done > 0 && g.left > 0 && g.left <= 5)
            .sort((a, b) => a.left - b.left || b.done - a.done),
    };
}
