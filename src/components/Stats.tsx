import { useEffect } from 'react';
import { hours, neverPlayed } from '../lib/api';
import { track } from '../lib/usage';
import { Game } from '../types';
import Value from './Value';

export function Bars({ rows }: { rows: { label: string; href?: string; value: number; text: string }[] }) {
    const max = Math.max(1, ...rows.map(r => r.value));
    return (
        <ul className="space-y-3">
            {rows.map(r => (
                <li key={r.label}>
                    <div className="flex justify-between gap-4">
                        {r.href ? <a className="min-w-0 break-words underline" href={r.href}>{r.label}</a> : <span>{r.label}</span>}
                        <span className="shrink-0 text-muted tabular-nums">{r.text}</span>
                    </div>
                    <div className="mt-1 h-2 rounded bg-line" aria-hidden><div className="h-2 rounded bg-edge" style={{ width: `${(r.value / max) * 100}%` }} /></div>
                </li>
            ))}
        </ul>
    );
}

const Figure = ({ label, value }: { label: string; value: string | number }) => (
    <div className="card p-4"><dt className="text-muted">{label}</dt><dd className="text-[28px] font-bold break-words tabular-nums">{value}</dd></div>
);

export default function Stats({ games }: { games: Game[] }) {
    useEffect(() => { track('stats.open'); }, []);
    const total = games.reduce((sum, g) => sum + g.playtime_forever, 0);
    const top = [...games].sort((a, b) => b.playtime_forever - a.playtime_forever).slice(0, 5);
    const band = (min: number, max: number) => games.filter(g => g.playtime_forever > min && g.playtime_forever <= max).length;
    const spread = [
        { label: 'Over 100 hours', value: band(6000, Infinity) },
        { label: '50 to 100 hours', value: band(3000, 6000) },
        { label: '10 to 50 hours', value: band(600, 3000) },
        { label: 'Under 10 hours', value: band(0, 600) },
        { label: 'Never played', value: games.filter(neverPlayed).length },
    ].map(r => ({ ...r, text: `${r.value}` }));

    return (
        <div className="space-y-10">
            <h1 className="text-[28px]">Stats</h1>
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Figure label="Total time played" value={hours(total)} />
                <Figure label="Games" value={games.length} />
                <Figure label="Most played" value={top[0]?.name ?? 'None'} />
            </dl>
            <div className="grid gap-8 md:grid-cols-2">
                <section><h2 className="mb-3 text-xl">Top games</h2>
                    <Bars rows={top.map(g => ({ label: g.name, href: `#/game/${g.appid}`, value: g.playtime_forever, text: hours(g.playtime_forever) }))} />
                </section>
                <section><h2 className="mb-3 text-xl">Playtime spread</h2><Bars rows={spread} /></section>
            </div>
            <Value games={games} />
            <section aria-labelledby="recap" className="card flex flex-wrap items-center justify-between gap-4 p-5">
                <div>
                    <h2 id="recap" className="text-xl">Your {new Date().getFullYear()} recap</h2>
                    <p className="text-muted">Achievements, games and hours from this year.</p>
                </div>
                <a className="btn" href={`#/recap/${new Date().getFullYear()}`}>Open recap</a>
            </section>
        </div>
    );
}
