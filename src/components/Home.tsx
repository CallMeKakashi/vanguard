import { ArrowDown, ArrowUp, Play, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { art, hours, neverPlayed, played, useProgress, headerFallback } from '../lib/api';
import { useList } from '../lib/lists';
import { go } from '../lib/route';
import { useHidden } from '../lib/store';
import { track } from '../lib/usage';
import { Game } from '../types';
import { Quests, XpBar } from './Player';
import { GameCard, launch, Source } from './ui';

type Reason = 'recent' | 'nearly' | 'never';
const REASONS: Record<Reason, string> = { recent: 'You played this recently', nearly: 'Nearly complete', never: 'Never started' };

// A different order each time the app opens, but stable while it is open.
const LAUNCH = Math.floor(Math.random() * 2 ** 32);
const shuffled = (g: Game) => Math.imul(g.appid ^ LAUNCH, 0x9e3779b1) >>> 0;

export default function Home({ games }: { games: Game[] }) {
    const { hidden } = useHidden();
    const { progress, pending } = useProgress(games);
    const [seed, setSeed] = useState(() => Math.random());

    useEffect(() => { track('home.open'); }, []);

    const rows = useMemo(() => {
        const shown = games.filter(g => !hidden.includes(g.appid));
        const ratio = (g: Game) => { const p = progress.get(g.appid); return p ? p.done / p.total : 0; };
        return {
            recent: shown.filter(g => g.playtime_2weeks).sort((a, b) => b.playtime_2weeks! - a.playtime_2weeks!),
            nearly: shown.filter(g => ratio(g) >= 0.7 && ratio(g) < 1).sort((a, b) => ratio(b) - ratio(a)),
            never: shown.filter(neverPlayed).sort((a, b) => shuffled(a) - shuffled(b)),
        };
    }, [games, hidden, progress]);

    const pool = useMemo(
        () => (Object.keys(REASONS) as Reason[]).flatMap(reason => rows[reason].map(game => ({ game, reason }))),
        [rows],
    );
    // The pick is held by id so late-arriving achievement data does not swap it under the reader.
    const [picked, setPicked] = useState<number>();
    const pick = pool.find(p => p.game.appid === picked) ?? pool[Math.floor(seed * pool.length)];
    useEffect(() => { if (pick && !pending && picked !== pick.game.appid) setPicked(pick.game.appid); }, [pick, picked, pending]);

    const another = () => {
        track('home.suggest');
        const others = pool.filter(p => p.game.appid !== pick?.game.appid);
        if (others.length) setPicked(others[Math.floor(Math.random() * others.length)].game.appid);
        else setSeed(Math.random());
    };

    const pins = useList('vanguard-pins');
    const queue = useList('vanguard-queue');
    const inOrder = (ids: number[]) => ids.flatMap(id => games.find(g => g.appid === id) ?? []);
    const pinned = inOrder(pins.ids);
    const queued = inOrder(queue.ids);
    const done = pick && progress.get(pick.game.appid);
    // Announced in December for this year, and in January for the one just finished.
    const now = new Date();
    const recapYear = now.getMonth() === 11 ? now.getFullYear() : now.getMonth() === 0 ? now.getFullYear() - 1 : undefined;
    const section = (title: string, key: Reason, empty: string, meta: (g: Game) => string) => (
        <section aria-labelledby={`row-${key}`}>
            <div className="mb-3 flex items-baseline justify-between gap-4">
                <h2 id={`row-${key}`} className="text-xl">{title}</h2>
                <a className="underline" href={key === 'recent' ? '#/library?sort=recent' : '#/library'} aria-label={`See all in Library, from ${title}`}>See all</a>
            </div>
            {rows[key].length ? (
                <ul className="deal grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-4">
                    {rows[key].slice(0, 4).map(g => <GameCard key={g.appid} game={g} meta={meta(g)} progress={progress.get(g.appid)} />)}
                </ul>
            ) : <p className="text-muted">{empty}</p>}
        </section>
    );

    return (
        <div className="space-y-10">
            <h1 className="sr-only">Home</h1>
            {recapYear && (
                <p className="card flex flex-wrap items-center justify-between gap-3 p-3 pl-5">
                    <span>{recapYear === new Date().getFullYear() ? `Your ${recapYear} recap is ready.` : `Your ${recapYear} recap is now complete.`}</span>
                    <a className="btn" href={`#/recap/${recapYear}`}>Open recap</a>
                </p>
            )}
            {pick ? (
                <section key={pick.game.appid} aria-label="Suggested game" className="roll card grid overflow-hidden md:grid-cols-[3fr_2fr]">
                    <img key={pick.game.appid} src={art(pick.game, 'library_hero')} alt="" className="art h-48 md:h-full md:max-h-80"
                        onError={e => {
                            const img = e.currentTarget;
                            if (img.src !== art(pick.game)) img.src = art(pick.game);
                            else headerFallback(img, pick.game.display_appid || pick.game.appid);
                        }} />
                    <div className="flex flex-col justify-center gap-3 p-6">
                        <p className="font-bold text-mark">Your quest · {REASONS[pick.reason]}</p>
                        <Source game={pick.game} />
                        <h2 className="text-[28px] break-words md:text-[40px]" aria-live="polite">{pick.game.name}</h2>
                        <p className="text-muted tabular-nums">
                            {pick.game.playtime_forever ? `${hours(pick.game.playtime_forever)} played` : played(pick.game)}
                            {done ? `, ${done.done} of ${done.total} achievements` : ''}
                        </p>
                        {done && <XpBar value={done.done} max={done.total} />}
                        <div className="flex flex-wrap gap-2">
                            <button className="btn btn-play" data-sound="play" onClick={() => launch(pick.game)}><Play size={18} aria-hidden />Play</button>
                            <button className="btn" data-sound="reroll" onClick={another}>Suggest another</button>
                            <button className="btn btn-quiet" onClick={() => go(`/game/${pick.game.appid}`)}>View details</button>
                        </div>
                    </div>
                </section>
            ) : (
                <section className="card p-6">
                    <h2 className="text-xl">Nothing to suggest yet</h2>
                    <p className="my-3 text-muted">No game is recently played, nearly complete or unstarted.</p>
                    <a className="btn" href="#/library">Open library</a>
                </section>
            )}
            <Quests games={games} />
            {pinned.length > 0 && (
                <section aria-labelledby="row-pinned">
                    <h2 id="row-pinned" className="mb-3 text-xl">Pinned</h2>
                    <ul className="deal grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 lg:grid-cols-4">
                        {pinned.map(g => {
                            const p = progress.get(g.appid);
                            return <GameCard key={g.appid} game={g} progress={p} meta={p ? `${p.done} of ${p.total} achievements` : played(g)} />;
                        })}
                    </ul>
                </section>
            )}
            {queued.length > 0 && (
                <section aria-labelledby="row-queue">
                    <h2 id="row-queue" className="mb-3 text-xl">Play Next</h2>
                    <ol className="divide-y divide-line">
                        {queued.map((g, i) => (
                            <li key={g.appid} className="flex flex-wrap items-center gap-2 py-2">
                                <span className="w-6 text-muted tabular-nums">{i + 1}</span>
                                <a className="min-w-0 flex-1 basis-40 break-words underline" href={`#/game/${g.appid}`}>{g.name}</a>
                                <button className="btn btn-quiet" disabled={i === 0} aria-label={`Move ${g.name} up`} onClick={() => queue.move(g.appid, -1)}><ArrowUp size={16} aria-hidden /></button>
                                <button className="btn btn-quiet" disabled={i === queued.length - 1} aria-label={`Move ${g.name} down`} onClick={() => queue.move(g.appid, 1)}><ArrowDown size={16} aria-hidden /></button>
                                <button className="btn btn-quiet" aria-label={`Remove ${g.name} from Play Next`} onClick={() => queue.toggle(g.appid)}><X size={16} aria-hidden /></button>
                                <button className="btn" aria-label={`Play ${g.name}`} onClick={() => launch(g)}>Play</button>
                            </li>
                        ))}
                    </ol>
                </section>
            )}
            {section('Continue playing', 'recent', 'Nothing played in the last two weeks.', g => `${hours(g.playtime_2weeks!)} recently`)}
            {section('Nearly complete', 'nearly', pending ? 'Checking achievements…' : 'None of your games is at 70% or more.',
                g => { const p = progress.get(g.appid)!; return `${p.done} of ${p.total} achievements`; })}
            {section('Never started', 'never', 'You have started every game.', () => 'Not played yet')}
        </div>
    );
}
