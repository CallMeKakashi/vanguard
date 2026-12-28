import { ArrowLeft } from 'lucide-react';
import { useEffect } from 'react';
import { art, displayId, headerFallback, hours, useCredentials, useManyAchievements, useReplay } from '../lib/api';
import { saveRecapImage } from '../lib/card';
import { rarity } from '../lib/goals';
import { computeRecap, Played, Snapshot, summarizeYear } from '../lib/recap';
import { go } from '../lib/route';
import { readJson, useStored } from '../lib/store';
import { track } from '../lib/usage';
import { Game } from '../types';
import { Bars } from './Stats';
import { AchievementIcon, VirtualRows } from './ui';

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const day = (date: string) => new Date(`${date}T00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const date = (unix: number) => new Date(unix * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'long' });
const change = (now: number, before: number) => now === before ? 'the same' : `${Math.abs(now - before)} ${now > before ? 'more' : 'fewer'}`;

const Cover = ({ game, className }: { game: Game; className: string }) => (
    <img src={art(game)} alt="" className={`art ${className}`} onError={e => headerFallback(e.currentTarget, displayId(game))} />
);

/** One column per month. The numbers are text, so nothing depends on seeing the bars. */
function Months({ values, label, say }: { values: number[]; label: (v: number) => string; say: (v: number) => string }) {
    const max = Math.max(1, ...values);
    return (
        <ol className="grid grid-cols-12 items-end gap-1 sm:gap-2">
            {values.map((value, i) => (
                <li key={MONTHS[i]} className="flex min-w-0 flex-col items-center gap-1">
                    <span className={`text-[13px] tabular-nums ${value === max ? 'font-bold' : 'text-muted'}`} aria-hidden>{value ? label(value) : ''}</span>
                    <span className="flex h-32 w-full items-end" aria-hidden>
                        <span className={`w-full rounded-t ${value === max && value ? 'bg-text' : value ? 'bg-edge' : 'bg-line'}`}
                            style={{ height: value ? `${Math.max(4, (value / max) * 100)}%` : '2px' }} />
                    </span>
                    <span className="text-[13px] text-muted" aria-hidden>{MONTHS[i].slice(0, 1)}<span className="max-sm:hidden">{MONTHS[i].slice(1, 3)}</span></span>
                    <span className="sr-only">{MONTHS[i]}: {say(value)}</span>
                </li>
            ))}
        </ol>
    );
}

export default function Recap({ games, year }: { games: Game[]; year: number }) {
    const { steamId } = useCredentials();
    const snapshots: Snapshot[] = JSON.parse(useStored(`vanguard-snapshots-${steamId}`) ?? '[]');
    const played: Played = JSON.parse(useStored(`vanguard-played-${steamId}`) ?? '{}');
    const now = new Date();
    const thisYear = now.getFullYear();

    // A game untouched since before last year cannot hold an unlock from it or from this one.
    const start = new Date(year - 1, 0, 1).getTime() / 1000;
    const dated = games.some(g => g.rtime_last_played);
    const candidates = games.filter(g => g.playtime_forever > 0 && (!dated || (g.rtime_last_played ?? 0) >= start));
    const achievements = useManyAchievements(candidates);
    const summary = summarizeYear(achievements.byId, year);
    const last = summarizeYear(achievements.byId, year - 1);
    const hoursRecap = computeRecap(snapshots, year);
    const replay = useReplay(year);
    const time = replay.data;

    const byId = new Map(games.flatMap(g => [[g.appid, g], [displayId(g), g]] as const));
    const nameOf = (id: number) => byId.get(id)?.name ?? `App ${id}`;
    const unlockedBy = new Map(summary.games.map(g => [g.appid, g.unlocked]));
    const playedGames = [...new Set([...(time?.games.map(g => g.appid) ?? []), ...(played[year] ?? []), ...summary.games.map(g => g.appid)].flatMap(id => byId.get(id) ?? []))]
        .sort((a, b) => (unlockedBy.get(displayId(b)) ?? 0) - (unlockedBy.get(displayId(a)) ?? 0) || b.playtime_forever - a.playtime_forever);
    const top = summary.games[0] && byId.get(summary.games[0].appid);
    const genres = new Map<string, number>();
    summary.games.forEach(g => {
        const game = byId.get(g.appid);
        const meta = game && readJson<{ genres?: { description: string }[] } | null>(`vanguard-meta-${game.appid}`, null);
        meta?.genres?.forEach(x => genres.set(x.description, (genres.get(x.description) ?? 0) + g.unlocked));
    });
    const topGenres = [...genres].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const busiest = summary.months.indexOf(Math.max(...summary.months));

    const earliest = Math.min(thisYear, ...Object.keys(played).map(Number), ...snapshots.map(s => Number(s.date.slice(0, 4))));
    const years = Array.from({ length: thisYear - Math.min(earliest, year) + 1 }, (_, i) => thisYear - i);
    const state = year < thisYear ? 'The year is complete.'
        : now.getMonth() === 11 ? `Still counting until 31 December ${year}.` : 'The year so far.';

    useEffect(() => { track('recap.open'); window.scrollTo(0, 0); }, []);

    return (
        <article className="space-y-12">
            <header className="space-y-3">
                <a className="btn btn-quiet -ml-4" href="#/stats"><ArrowLeft size={16} aria-hidden />Stats</a>
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <h1 className="text-[40px]">{year} in games</h1>
                    <label className="flex items-center gap-2 text-muted">Year
                        <select className="field w-auto" value={year} onChange={e => go(`/recap/${e.target.value}`)}>
                            {years.map(y => <option key={y}>{y}</option>)}
                        </select>
                    </label>
                </div>
                <p className="text-muted">{state}</p>
                <button className="btn" disabled={achievements.pending > 0 || replay.isLoading} onClick={() => {
                    track('recap.image');
                    saveRecapImage(year, [
                        summary.unlocked ? `${count(summary.unlocked, 'achievement')} unlocked in ${count(summary.games.length, 'game')}` : 'No achievements unlocked yet',
                        ...(summary.completed.length ? [`${count(summary.completed.length, 'game')} completed`] : []),
                        ...(summary.bestDay && summary.bestDay.unlocked > 1 ? [`Biggest day: ${summary.bestDay.unlocked} on ${date(summary.bestDay.time)}`] : []),
                        ...(time?.seconds ? [`${hours(time.seconds / 60)} played`] : []),
                        ...(time && time.streak > 1 ? [`Longest run: ${time.streak} days in a row`] : []),
                        ...(top ? [`Most achievements in ${top.name}`] : []),
                        ...(summary.rarest[0] ? [`Rarest: ${summary.rarest[0].achievement.name}, held by ${summary.rarest[0].achievement.percent.toFixed(1)}% of players`] : []),
                    ]);
                }}>Save as image</button>
            </header>

            {achievements.pending > 0 ? (
                <p role="status" className="card p-5">Reading achievements, {count(achievements.pending, 'game')} left…</p>
            ) : (
                <>
                    {achievements.failed > 0 && (
                        <p role="alert" className="card flex flex-wrap items-center gap-3 p-4">
                            {count(achievements.failed, 'game')} couldn't be read, so the totals may be low.
                            <button className="btn" onClick={achievements.retry}>Try again</button>
                        </p>
                    )}
                    <p className="max-w-[24ch] text-[28px] leading-tight text-balance sm:text-[40px]">
                        {summary.unlocked ? <>
                            You unlocked <strong>{count(summary.unlocked, 'achievement')}</strong> in <strong>{count(summary.games.length, 'game')}</strong>
                            {summary.completed.length > 0 && <> and completed <strong>{summary.completed.length}</strong></>}.
                        </> : `No achievements unlocked in ${year} yet.`}
                    </p>

                    {last.unlocked > 0 && (
                        <p className="text-muted">
                            Compared with {year - 1}: achievements {change(summary.unlocked, last.unlocked)}, games with unlocks {change(summary.games.length, last.games.length)}, completed {change(summary.completed.length, last.completed.length)}.
                        </p>
                    )}

                    {top && (
                        <section aria-labelledby="top" className="card grid overflow-hidden md:grid-cols-[3fr_2fr]">
                            <Cover game={top} className="aspect-[460/215] h-full" />
                            <div className="flex flex-col items-start justify-center gap-3 p-6">
                                <h2 id="top" className="text-[28px] break-words">{top.name}</h2>
                                <p className="text-muted">Your most achievements this year: {summary.games[0].unlocked}.</p>
                                <a className="btn" href={`#/game/${top.appid}`}>View game</a>
                            </div>
                        </section>
                    )}

                    {summary.unlocked > 0 && (
                        <section aria-labelledby="months" className="space-y-4">
                            <h2 id="months" className="text-xl">Month by month</h2>
                            <p className="text-muted">{MONTHS[busiest]} was your busiest, with {count(summary.months[busiest], 'unlock')}.</p>
                            <Months values={summary.months} label={String} say={v => count(v, 'achievement')} />
                        </section>
                    )}

                    {summary.bestDay && summary.first && summary.last && (
                        <section aria-labelledby="moments" className="space-y-3">
                            <h2 id="moments" className="text-xl">Moments</h2>
                            <ul className="space-y-1">
                                <li>Biggest day: <strong>{count(summary.bestDay.unlocked, 'unlock')}</strong> on {date(summary.bestDay.time)}.</li>
                                {([['First', summary.first], ['Latest', summary.last]] as const).map(([label, m]) => (
                                    <li key={label} className="break-words">{label} unlock: <strong>{m.achievement.name}</strong> in {nameOf(m.appid)}, {date(m.achievement.unlocktime)}.</li>
                                ))}
                            </ul>
                        </section>
                    )}

                    {Object.keys(summary.rarity).length > 0 && (
                        <section aria-labelledby="mix" className="space-y-3">
                            <h2 id="mix" className="text-xl">How rare they were</h2>
                            <Bars rows={['Common', 'Uncommon', 'Rare', 'Very rare'].filter(w => summary.rarity[w])
                                .map(w => ({ label: w, value: summary.rarity[w], text: String(summary.rarity[w]) }))} />
                        </section>
                    )}

                    {topGenres.length > 0 && (
                        <section aria-labelledby="genres" className="space-y-3">
                            <h2 id="genres" className="text-xl">Unlocks by genre</h2>
                            <Bars rows={topGenres.map(([label, value]) => ({ label, value, text: String(value) }))} />
                        </section>
                    )}

                    {summary.completed.length > 0 && (
                        <section aria-labelledby="finished" className="space-y-3">
                            <h2 id="finished" className="text-xl">Completed this year</h2>
                            <ul className="flex flex-wrap gap-x-5 gap-y-1">
                                {summary.completed.map(id => <li key={id}><a className="underline break-words" href={`#/game/${byId.get(id)?.appid ?? id}`}>{nameOf(id)}</a></li>)}
                            </ul>
                        </section>
                    )}

                    {summary.rarest.length > 0 && (
                        <section aria-labelledby="rarest" className="space-y-3">
                            <h2 id="rarest" className="text-xl">Your rarest unlocks</h2>
                            <ol className="divide-y divide-line">
                                {summary.rarest.map(r => (
                                    <li key={`${r.appid}-${r.achievement.apiname}`} className="flex items-center gap-4 py-3" data-rarity={rarity(r.achievement.percent) || undefined}>
                                        <AchievementIcon src={r.achievement.icon} />
                                        <div className="min-w-0 flex-1">
                                            <p className="font-bold break-words">{r.achievement.name}</p>
                                            <a className="text-muted underline break-words" href={`#/game/${byId.get(r.appid)?.appid ?? r.appid}`}>{nameOf(r.appid)}</a>
                                        </div>
                                        <p className="shrink-0 text-right tabular-nums"><strong className="text-xl">{r.achievement.percent.toFixed(1)}%</strong><span className="block text-[13px] text-muted">of players</span><span className="rar block text-[13px]">{rarity(r.achievement.percent)}</span></p>
                                    </li>
                                ))}
                            </ol>
                        </section>
                    )}
                </>
            )}

            {playedGames.length > 0 && (
                <section aria-labelledby="played" className="space-y-4">
                    <h2 id="played" className="text-xl">{count(playedGames.length, 'game')} you played</h2>
                    <VirtualRows rows={() => {
                        // The same breakpoints as `grid-cols-2 sm:grid-cols-3 lg:grid-cols-5`.
                        const columns = matchMedia('(min-width: 64rem)').matches ? 5 : matchMedia('(min-width: 40rem)').matches ? 3 : 2;
                        const tile = (g: (typeof playedGames)[number]) => {
                            const n = unlockedBy.get(displayId(g));
                            return (
                                <li key={g.appid} className="min-w-0">
                                    <a href={`#/game/${g.appid}`} className="block rounded-lg">
                                        <Cover game={g} className="aspect-[460/215] rounded-lg" />
                                        <span className="mt-1 block truncate font-bold" title={g.name}>{g.name}</span>
                                        <span className="block text-[13px] text-muted">
                                            {summary.completed.includes(displayId(g)) ? 'Completed this year' : n ? count(n, 'unlock') : 'Played'}
                                        </span>
                                    </a>
                                </li>
                            );
                        };
                        return Array.from({ length: Math.ceil(playedGames.length / columns) }, (_, i) => {
                            const row = playedGames.slice(i * columns, (i + 1) * columns);
                            return { key: String(row[0].appid), size: 180, node: <ul className="grid grid-cols-2 gap-x-3 pb-5 sm:grid-cols-3 lg:grid-cols-5">{row.map(tile)}</ul> };
                        });
                    }} />
                </section>
            )}

            <section aria-labelledby="hours" className="space-y-4">
                <h2 id="hours" className="text-xl">Hours</h2>
                {replay.isLoading ? <p role="status" className="text-muted">Asking Steam for your year…</p> : time ? (
                    <>
                        <p className="max-w-[65ch]">
                            {time.seconds > 0 && <><strong>{hours(time.seconds / 60)}</strong> played, </>}
                            {count(time.games.length, 'game')}
                            {time.streak > 1 && <>, and a longest run of <strong>{time.streak} days</strong> in a row</>}. From Steam's year in review.
                        </p>
                        {time.months.some(Boolean) && (
                            <Months values={time.months.map(s => s / 3600)} label={v => `${Math.round(v)}h`} say={v => hours(v * 60)} />
                        )}
                        <Bars rows={time.games.slice(0, 5).map(g => ({
                            label: nameOf(g.appid), href: `#/game/${byId.get(g.appid)?.appid ?? g.appid}`,
                            value: g.seconds || g.share, text: g.seconds ? hours(g.seconds / 60) : `${g.share}% of your time`,
                        }))} />
                        {time.games.some(g => g.isNew) && <p className="text-muted">New to you: {time.games.filter(g => g.isNew).map(g => nameOf(g.appid)).join(', ')}.</p>}
                    </>
                ) : (
                    <>
                        <p className="max-w-[65ch] text-muted">
                            {replay.isError ? "Steam's year in review couldn't be read." : `Steam has no year in review for ${year} yet.`}
                            {!hoursRecap && ` Without it, Shelf can only count hours from ${snapshots[0] ? day(snapshots[0].date) : 'the first day you open it'}.`}
                        </p>
                        {replay.isError && <button className="btn" onClick={() => replay.refetch()}>Try again</button>}
                        {hoursRecap && (
                            <>
                                <p className="max-w-[65ch]"><strong>{hours(hoursRecap.minutes)}</strong> played between {day(hoursRecap.from)} and {day(hoursRecap.to)}.</p>
                                {hoursRecap.top.length > 0 && <Bars rows={hoursRecap.top.map(g => ({ label: nameOf(g.appid), href: `#/game/${g.appid}`, value: g.minutes, text: hours(g.minutes) }))} />}
                                {hoursRecap.added.length > 0 && <p className="text-muted">New in your library: {hoursRecap.added.map(nameOf).join(', ')}.</p>}
                            </>
                        )}
                    </>
                )}
            </section>
        </article>
    );
}
