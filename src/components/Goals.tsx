import { useEffect } from 'react';
import { displayId, FullAchievement, useManyAchievements } from '../lib/api';
import { completions, findGoals, Flags, flagsKey, Found } from '../lib/goals';
import { readJson, useHidden } from '../lib/store';
import { track } from '../lib/usage';
import { Game } from '../types';
import { rarity } from '../lib/goals';
import { Trophies } from './Player';
import { AchievementIcon, GameCard, grid } from './ui';

export default function Goals({ games }: { games: Game[] }) {
    const { hidden } = useHidden();
    const played = games.filter(g => g.playtime_forever > 0);
    const shown = played.filter(g => !hidden.includes(g.appid));
    // Hidden games are read too: hiding one does not undo having completed it.
    const { byId, pending, failed, retry } = useManyAchievements(played);
    const done = completions(byId.values());
    const byDisplay = new Map(shown.map(g => [displayId(g), g]));
    const goals = findGoals(new Map([...byId].filter(([id]) => byDisplay.has(id))), 20,
        (id, apiname) => readJson<Flags>(flagsKey(byDisplay.get(id)!.appid), {})[apiname] === 'skip');

    useEffect(() => { track('goals.open'); }, []);

    const list = (id: string, title: string, items: Found<FullAchievement>[], icon: 'icon' | 'icongray', empty: string) => (
        <section aria-labelledby={id} className="min-w-0">
            <h2 id={id} className="mb-2 text-xl">{title}</h2>
            {items.length ? (
                <ol className="divide-y divide-line">
                    {items.map(({ appid, achievement: a }) => {
                        const game = byDisplay.get(appid)!;
                        return (
                            <li key={`${appid}-${a.apiname}`} className="flex items-start gap-3 py-3" data-rarity={rarity(a.percent) || undefined}>
                                <AchievementIcon src={a[icon]} />
                                <div className="min-w-0 flex-1">
                                    <p className="font-bold break-words">{a.name}</p>
                                    {a.description && <p className="text-muted">{a.description}</p>}
                                    <a className="text-muted underline break-words" href={`#/game/${game.appid}`}>{game.name}</a>
                                </div>
                                <p className="shrink-0 text-right tabular-nums"><strong>{a.percent.toFixed(1)}%</strong><span className="block text-[13px] text-muted">of players</span><span className="rar block text-[13px]">{rarity(a.percent)}</span></p>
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
            <section aria-labelledby="completed">
                <h2 id="completed" className="mb-2 text-xl">Completed games</h2>
                {done.total ? (
                    <>
                        <p className="tabular-nums"><strong>{done.total}</strong> in total</p>
                        <ul className="flex flex-wrap gap-x-5 text-muted tabular-nums">
                            {done.years.map(([year, n]) => <li key={year}>{year}: {n}</li>)}
                        </ul>
                    </>
                ) : <p className="text-muted">{pending > 0 ? 'Still reading…' : 'No game has every achievement unlocked yet.'}</p>}
            </section>
            <section aria-labelledby="almost">
                <h2 id="almost" className="mb-3 text-xl">A few to go</h2>
                {goals.almost.length ? (
                    <ul className={`deal ${grid}`}>
                        {goals.almost.slice(0, 8).map(g => <GameCard key={g.appid} game={byDisplay.get(g.appid)!} meta={`${g.left} to go`} />)}
                    </ul>
                ) : <p className="text-muted">No started game has five or fewer achievements left.</p>}
            </section>
            <div className="grid gap-10 lg:grid-cols-2">
                {list('easiest', 'Easiest next', goals.easiest, 'icongray', 'Nothing left to unlock in the games you have played.')}
                {list('cabinet', 'Your rarest, all time', goals.rarest, 'icon', 'No achievements unlocked yet.')}
            </div>
            <Trophies games={games} />
        </div>
    );
}
