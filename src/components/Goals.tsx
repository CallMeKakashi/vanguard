import { useEffect } from 'react';
import { displayId, FullAchievement, useManyAchievements } from '../lib/api';
import { findGoals, Found } from '../lib/goals';
import { useHidden } from '../lib/store';
import { track } from '../lib/usage';
import { Game } from '../types';
import { AchievementIcon, GameCard, grid } from './ui';

export default function Goals({ games }: { games: Game[] }) {
    const { hidden } = useHidden();
    const shown = games.filter(g => g.playtime_forever > 0 && !hidden.includes(g.appid));
    const { byId, pending, failed, retry } = useManyAchievements(shown);
    const byDisplay = new Map(shown.map(g => [displayId(g), g]));
    const goals = findGoals(new Map([...byId].filter(([id]) => byDisplay.has(id))));

    useEffect(() => { track('goals.open'); }, []);

    const list = (id: string, title: string, items: Found<FullAchievement>[], icon: 'icon' | 'icongray', empty: string) => (
        <section aria-labelledby={id} className="min-w-0">
            <h2 id={id} className="mb-2 text-xl">{title}</h2>
            {items.length ? (
                <ol className="divide-y divide-line">
                    {items.map(({ appid, achievement: a }) => {
                        const game = byDisplay.get(appid)!;
                        return (
                            <li key={`${appid}-${a.apiname}`} className="flex items-start gap-3 py-3">
                                <AchievementIcon src={a[icon]} />
                                <div className="min-w-0 flex-1">
                                    <p className="font-bold break-words">{a.name}</p>
                                    {a.description && <p className="text-muted">{a.description}</p>}
                                    <a className="text-muted underline break-words" href={`#/game/${game.appid}`}>{game.name}</a>
                                </div>
                                <p className="shrink-0 text-right tabular-nums"><strong>{a.percent.toFixed(1)}%</strong><span className="block text-[13px] text-muted">of players</span></p>
                            </li>
                        );
                    })}
                </ol>
            ) : <p className="text-muted">{empty}</p>}
        </section>
    );

    return (
        <div className="space-y-10">
            <h1 className="text-[28px]">Goals</h1>
            {pending > 0 && <p role="status" className="card p-4">Reading achievements, {pending} {pending === 1 ? 'game' : 'games'} left…</p>}
            {failed > 0 && (
                <p role="alert" className="card flex flex-wrap items-center gap-3 p-4">
                    Some games couldn't be read.<button className="btn" onClick={retry}>Try again</button>
                </p>
            )}
            <section aria-labelledby="almost">
                <h2 id="almost" className="mb-3 text-xl">A few to go</h2>
                {goals.almost.length ? (
                    <ul className={grid}>
                        {goals.almost.slice(0, 8).map(g => <GameCard key={g.appid} game={byDisplay.get(g.appid)!} meta={`${g.left} to go`} />)}
                    </ul>
                ) : <p className="text-muted">No started game has five or fewer achievements left.</p>}
            </section>
            <div className="grid gap-10 lg:grid-cols-2">
                {list('easiest', 'Easiest next', goals.easiest, 'icongray', 'Nothing left to unlock in the games you have played.')}
                {list('cabinet', 'Your rarest, all time', goals.rarest, 'icon', 'No achievements unlocked yet.')}
            </div>
        </div>
    );
}
