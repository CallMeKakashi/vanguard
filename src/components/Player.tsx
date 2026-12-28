import { useEffect } from 'react';
import { useCredentials, useManyAchievements } from '../lib/api';
import { sfx } from '../lib/sfx';
import { useStored, write } from '../lib/store';
import { badges, COMPLETE_BONUS, level, newUnlocks, playerStats, POINTS, quests, streaks } from '../lib/xp';
import { Game } from '../types';

function usePlayer(games: Game[]) {
    const { byId, pending, failed } = useManyAchievements(games.filter(g => g.playtime_forever > 0));
    const stats = playerStats(byId.values());
    return { stats, ...level(stats.xp), byId, pending, failed };
}

export const XpBar = ({ value, max, className = '' }: { value: number; max: number; className?: string }) => (
    <span className={`xp ${className}`} aria-hidden><span style={{ clipPath: `inset(0 ${100 - (max ? Math.min(1, value / max) : 0) * 100}% 0 0)` }} /></span>
);

const Confetti = () => (
    <span className="confetti" aria-hidden>{Array.from({ length: 24 }, (_, i) => <i key={i} style={{ '--i': i } as React.CSSProperties} />)}</span>
);

/** The level in the header. Also says so, once, when it has gone up or something new is unlocked. */
export function LevelBadge({ games }: { games: Game[] }) {
    const { steamId } = useCredentials();
    const p = usePlayer(games);
    const key = `vanguard-level-${steamId}`;
    const seen = Number(useStored(key));
    const settled = !p.pending && !p.failed;
    // Announced until dismissed; the first reading and a drop are just remembered.
    const up = settled && seen > 0 && p.level > seen;

    useEffect(() => {
        if (settled && (!seen || p.level < seen)) write(key, String(p.level));
    }, [settled, seen, p.level, key]);
    useEffect(() => { if (up) sfx('levelup'); }, [up]);

    // The newest unlock time already announced. Kept as one number, not every unlock.
    const unlockKey = `vanguard-unlocked-${steamId}`;
    const since = Number(useStored(unlockKey));
    const fresh = settled && since > 0 ? newUnlocks(p.byId, since) : [];
    const newest = settled ? Math.max(0, ...newUnlocks(p.byId, 0).slice(0, 1).map(a => a.unlocktime)) : 0;
    useEffect(() => { if (newest && !since) write(unlockKey, String(newest)); }, [newest, since, unlockKey]);
    useEffect(() => { if (fresh.length) sfx('unlock'); }, [fresh.length]);

    return (
        <>
            <a href="#/goals" className="level max-md:hidden" aria-label={`Lv ${p.level}: ${p.into} of ${p.need} XP. See badges`} title={`${p.into} of ${p.need} XP to the next level`}>
                <strong>Lv {p.level}</strong>
                <XpBar value={p.into} max={p.need} className="w-20 max-lg:hidden" />
            </a>
            <div role="status" className="fixed inset-x-4 top-20 z-30 flex flex-col items-center gap-2">
                {up && (
                    <div className="toast levelup card flex flex-wrap items-center justify-center gap-3 p-3 pl-5">
                        <Confetti />
                        <strong className="text-xl">Level up! You reached level {p.level}.</strong>
                        <button className="btn" onClick={() => write(key, String(p.level))}>Dismiss</button>
                    </div>
                )}
                {fresh.length > 0 && (
                    <div className="toast levelup card flex max-w-xl flex-wrap items-center justify-center gap-3 p-3 pl-5">
                        <Confetti />
                        <span className="min-w-0 break-words">
                            <strong className="text-xl">{fresh.length === 1 ? 'Achievement unlocked!' : `${fresh.length} achievements unlocked!`}</strong>
                            <span className="block text-muted">{fresh.slice(0, 3).map(a => a.name ?? a.apiname).join(', ')}{fresh.length > 3 && ` and ${fresh.length - 3} more`}</span>
                        </span>
                        <button className="btn" onClick={() => write(unlockKey, String(newest))}>Dismiss</button>
                    </div>
                )}
            </div>
        </>
    );
}

/** This week's quests and the run of days with an unlock. */
export function Quests({ games }: { games: Game[] }) {
    const p = usePlayer(games);
    const run = streaks([...p.byId.values()].flat().filter(a => a.achieved).map(a => a.unlocktime));
    const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;
    return (
        <section aria-labelledby="quests" className="space-y-3">
            <div className="flex flex-wrap items-baseline justify-between gap-3">
                <h2 id="quests" className="text-xl">This week's quests</h2>
                <p className="tabular-nums">
                    <strong className="text-mark">{run.current ? `${days(run.current)} streak` : 'No streak yet'}</strong>
                    <span className="text-muted"> · best {days(run.best)}</span>
                </p>
            </div>
            <ul className="deal grid grid-cols-[repeat(auto-fill,minmax(min(100%,14rem),1fr))] gap-3">
                {p.pending ? <li className="text-muted">Reading achievements…</li> : quests(p.byId).map(q => (
                    <li key={q.name} className="badge" data-earned={q.earned || undefined}>
                        <p className="font-bold">{q.name}</p>
                        <p className="text-[13px] text-muted">{q.how} this week</p>
                        <XpBar value={q.have} max={q.need} className="my-2" />
                        <p className="text-[13px] tabular-nums">{q.earned ? 'Done' : `${q.have} of ${q.need}`}</p>
                    </li>
                ))}
            </ul>
        </section>
    );
}

export function Trophies({ games }: { games: Game[] }) {
    const p = usePlayer(games);
    return (
        <section aria-labelledby="badges" className="space-y-4">
            <div className="card space-y-2 p-5">
                <div className="flex flex-wrap items-baseline justify-between gap-3">
                    <h2 className="text-[28px]">Level {p.level}</h2>
                    <p className="text-muted tabular-nums">{p.into} of {p.need} XP to level {p.level + 1}</p>
                </div>
                <XpBar value={p.into} max={p.need} className="h-4" />
                <p className="text-muted">
                    Shelf XP comes from your unlocks: {['Common', 'Uncommon', 'Rare', 'Very rare'].map(w => `${w} ${POINTS[w]}`).join(', ')}, plus {COMPLETE_BONUS} for each completed game.
                </p>
            </div>
            <h2 id="badges" className="text-xl">Badges</h2>
            <ul className="deal grid grid-cols-[repeat(auto-fill,minmax(min(100%,14rem),1fr))] gap-3">
                {badges(p.stats).map(b => (
                    <li key={b.name} className="badge" data-earned={b.earned || undefined}>
                        <p className="font-bold">{b.name}</p>
                        <p className="text-[13px] text-muted">{b.how}</p>
                        <XpBar value={b.have} max={b.need} className="my-2" />
                        <p className="text-[13px] tabular-nums">{b.earned ? 'Earned' : `${b.have} of ${b.need}`}</p>
                    </li>
                ))}
            </ul>
        </section>
    );
}
