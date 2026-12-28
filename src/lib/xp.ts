import { rarity } from './goals.ts';

// Shelf's own score, worked out from real unlocks. It is not a Steam figure.
export const POINTS: Record<string, number> = { '': 10, Common: 10, Uncommon: 20, Rare: 40, 'Very rare': 80 };
export const COMPLETE_BONUS = 100;

export interface PlayerStats { xp: number; unlocked: number; completed: number; veryRare: number }

export function playerStats(lists: Iterable<{ achieved: number; percent: number }[]>): PlayerStats {
    const stats = { xp: 0, unlocked: 0, completed: 0, veryRare: 0 };
    for (const list of lists) {
        for (const a of list) {
            if (!a.achieved) continue;
            stats.unlocked++;
            stats.xp += POINTS[rarity(a.percent)];
            if (rarity(a.percent) === 'Very rare') stats.veryRare++;
        }
        if (list.length && list.every(a => a.achieved)) {
            stats.completed++;
            stats.xp += COMPLETE_BONUS;
        }
    }
    return stats;
}

/** Level n starts at 50·(n−1)² XP, so each level asks for a little more than the last. */
export function level(xp: number) {
    const n = Math.floor(Math.sqrt(xp / 50)) + 1;
    const from = 50 * (n - 1) ** 2;
    return { level: n, into: xp - from, need: 50 * n ** 2 - from };
}

export function badges(s: PlayerStats) {
    return ([
        ['First blood', 'Unlock an achievement', s.unlocked, 1],
        ['Collector', 'Unlock 100 achievements', s.unlocked, 100],
        ['Hoarder', 'Unlock 500 achievements', s.unlocked, 500],
        ['Legend', 'Unlock 2000 achievements', s.unlocked, 2000],
        ['Clean sweep', 'Complete a game', s.completed, 1],
        ['Perfectionist', 'Complete 10 games', s.completed, 10],
        ['Rare find', 'Unlock a very rare achievement', s.veryRare, 1],
        ['Relic hunter', 'Unlock 25 very rare achievements', s.veryRare, 25],
    ] as const).map(([name, how, have, need]) => ({ name, how, have: Math.min(have, need), need, earned: have >= need }));
}

interface Dated { achieved: number; unlocktime: number; percent: number }

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** Days in a row with an unlock. The current run still counts if its last day was yesterday. */
export function streaks(times: number[], now = new Date()) {
    // Rounded, so a day that is 23 or 25 hours long still counts as one.
    const days = [...new Set(times.filter(Boolean).map(t => Math.round(dayStart(new Date(t * 1000)) / 86400_000)))].sort((a, b) => a - b);
    let best = 0, run = 0;
    days.forEach((day, i) => {
        run = i && day === days[i - 1] + 1 ? run + 1 : 1;
        best = Math.max(best, run);
    });
    const today = Math.round(dayStart(now) / 86400_000);
    return { current: days.length && days[days.length - 1] >= today - 1 ? run : 0, best };
}

/** Three goals that start again each Monday, worked out from unlock dates. */
export function quests(byId: Map<number, Dated[]>, now = new Date()) {
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - (now.getDay() + 6) % 7).getTime() / 1000;
    let unlocks = 0, rare = 0, games = 0;
    for (const list of byId.values()) {
        const week = list.filter(a => a.achieved && a.unlocktime >= monday);
        unlocks += week.length;
        rare += week.filter(a => ['Rare', 'Very rare'].includes(rarity(a.percent))).length;
        if (week.length) games++;
    }
    return ([
        ['Warm up', 'Unlock 3 achievements', unlocks, 3],
        ['Explorer', 'Unlock in 2 different games', games, 2],
        ['Treasure', 'Unlock a rare or very rare one', rare, 1],
    ] as const).map(([name, how, have, need]) => ({ name, how, have: Math.min(have, need), need, earned: have >= need }));
}

/** Unlocks newer than `since` (a Steam time), newest first. */
export function newUnlocks<A extends Dated>(byId: Map<number, A[]>, since: number) {
    return [...byId.values()].flat().filter(a => a.achieved && a.unlocktime > since).sort((a, b) => b.unlocktime - a.unlocktime);
}
