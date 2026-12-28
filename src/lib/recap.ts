import { rarity } from './goals.ts';

// Steam only reports lifetime playtime, so yearly hours come from saved snapshots.
export interface Snapshot { date: string; minutes: Record<number, number> }

/** Keep the first and the latest snapshot of each month, at most one new one per day. */
export function addSnapshot(list: Snapshot[], next: Snapshot): Snapshot[] {
    const last = list[list.length - 1];
    if (last && last.date >= next.date) return list;
    const month = next.date.slice(0, 7);
    const inMonth = list.filter(s => s.date.startsWith(month)).length;
    return inMonth >= 2 ? [...list.slice(0, -1), next] : [...list, next];
}

export interface Recap {
    from: string;
    to: string;
    minutes: number;
    top: { appid: number; minutes: number }[];
    firstPlayed: number[];
    added: number[];
}

/** Null when there are not two snapshots to compare for that year. */
export function computeRecap(list: Snapshot[], year: number): Recap | null {
    const inYear = list.filter(s => s.date.startsWith(`${year}-`));
    // A snapshot from the first week of January closes the year better than the last one in December.
    const end = list.find(s => s.date >= `${year + 1}-01-01` && s.date <= `${year + 1}-01-07`) ?? inYear[inYear.length - 1];
    const before = list.filter(s => s.date < `${year}-`).pop();
    // A December snapshot from the previous year is the best baseline; otherwise the first one this year.
    const base = before && before.date >= `${year - 1}-12` ? before : inYear[0];
    if (!end || !base || base === end) return null;

    const played = Object.entries(end.minutes)
        .map(([id, total]) => ({ appid: Number(id), total, was: base.minutes[Number(id)] }))
        // A game missing from the baseline has unknown earlier playtime, so it counts no hours.
        .map(g => ({ appid: g.appid, minutes: g.was === undefined ? 0 : Math.max(0, g.total - g.was), was: g.was, total: g.total }));

    return {
        from: base.date,
        to: end.date,
        minutes: played.reduce((sum, g) => sum + g.minutes, 0),
        top: played.filter(g => g.minutes > 0).sort((a, b) => b.minutes - a.minutes).slice(0, 5)
            .map(({ appid, minutes }) => ({ appid, minutes })),
        firstPlayed: played.filter(g => g.was === 0 && g.total > 0).map(g => g.appid),
        added: played.filter(g => g.was === undefined).map(g => g.appid),
    };
}

/** Games seen as played in each year. Steam only keeps the latest date, so it is collected as the year goes. */
export type Played = Record<string, number[]>;

export function addPlayed(played: Played, games: { appid: number; rtime_last_played?: number }[]): Played {
    const next: Played = { ...played };
    let changed = false;
    for (const g of games) {
        if (!g.rtime_last_played) continue;
        const year = new Date(g.rtime_last_played * 1000).getFullYear();
        if (next[year]?.includes(g.appid)) continue;
        next[year] = [...(next[year] ?? []), g.appid];
        changed = true;
    }
    return changed ? next : played;
}

export interface Unlockable { apiname: string; achieved: number; unlocktime: number; percent: number }

export interface YearSummary<A> {
    unlocked: number;
    completed: number[];
    /** Unlocks per month, January first. */
    months: number[];
    /** Games with unlocks this year, most first. */
    games: { appid: number; unlocked: number }[];
    rarest: { appid: number; achievement: A }[];
    first?: { appid: number; achievement: A };
    last?: { appid: number; achievement: A };
    /** The date with the most unlocks; the earliest one when several tie. */
    bestDay?: { time: number; unlocked: number };
    /** Unlocks by rarity word. Those Steam gave no percentage for are left out. */
    rarity: Record<string, number>;
}

/** Everything Steam can date: unlocks have a time, so this is exact for any year. */
export function summarizeYear<A extends Unlockable>(byId: Map<number, A[]>, year: number): YearSummary<A> {
    const summary: YearSummary<A> = { unlocked: 0, completed: [], months: Array(12).fill(0), games: [], rarest: [], rarity: {} };
    byId.forEach((list, appid) => {
        const inYear = list.filter(a => a.achieved && new Date(a.unlocktime * 1000).getFullYear() === year);
        if (!inYear.length) return;
        summary.unlocked += inYear.length;
        summary.games.push({ appid, unlocked: inYear.length });
        inYear.forEach(a => {
            summary.months[new Date(a.unlocktime * 1000).getMonth()]++;
            summary.rarest.push({ appid, achievement: a });
        });
        const finished = list.every(a => a.achieved) && new Date(Math.max(...list.map(a => a.unlocktime)) * 1000).getFullYear() === year;
        if (finished) summary.completed.push(appid);
    });
    summary.games.sort((a, b) => b.unlocked - a.unlocked);
    const inOrder = [...summary.rarest].sort((a, b) => a.achievement.unlocktime - b.achievement.unlocktime);
    summary.first = inOrder[0];
    summary.last = inOrder[inOrder.length - 1];
    const days = new Map<string, { time: number; unlocked: number }>();
    for (const { achievement: a } of inOrder) {
        const date = new Date(a.unlocktime * 1000).toDateString();
        const d = days.get(date) ?? { time: a.unlocktime, unlocked: 0 };
        d.unlocked++;
        days.set(date, d);
        if (!summary.bestDay || d.unlocked > summary.bestDay.unlocked) summary.bestDay = d;
        const word = rarity(a.percent);
        if (word) summary.rarity[word] = (summary.rarity[word] ?? 0) + 1;
    }
    // A percentage of 0 means Steam gave none, not that nobody has it.
    summary.rarest = summary.rarest.filter(r => r.achievement.percent > 0)
        .sort((a, b) => a.achievement.percent - b.achievement.percent).slice(0, 5);
    return summary;
}

export interface Replay {
    seconds: number;
    /** Time played per month, January first. All zero when Steam gives no times. */
    months: number[];
    games: { appid: number; seconds: number; share: number; isNew: boolean }[];
    streak: number;
}

interface PlayStats { total_playtime_seconds?: number; total_playtime_percentagex100?: number }

/** Reads Steam's year-in-review answer. Null when it holds no playtime. */
export function parseReplay(data: any): Replay | null {
    const stats = data?.response?.stats?.playtime_stats;
    if (!stats?.games?.length) return null;
    const fresh = new Set((stats.game_summary ?? []).filter((g: any) => g.new_this_year).map((g: any) => g.appid));
    const months = Array(12).fill(0);
    (stats.months ?? []).forEach((m: { rtime_month: number; stats?: PlayStats }) => {
        // Month starts are given in UTC, or close to it.
        months[new Date(m.rtime_month * 1000).getUTCMonth()] += m.stats?.total_playtime_seconds ?? 0;
    });
    const games = stats.games.map((g: { appid: number; stats?: PlayStats }) => ({
        appid: g.appid,
        seconds: g.stats?.total_playtime_seconds ?? 0,
        share: (g.stats?.total_playtime_percentagex100 ?? 0) / 100,
        isNew: fresh.has(g.appid),
    })).sort((a: { seconds: number; share: number }, b: { seconds: number; share: number }) => b.seconds - a.seconds || b.share - a.share);
    return { seconds: stats.total_stats?.total_playtime_seconds ?? 0, months, games, streak: stats.playtime_streak?.longest_consecutive_days ?? 0 };
}
