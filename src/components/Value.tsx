import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { hours, steamGet } from '../lib/api';
import { cacheGet, cacheSet } from '../lib/cache';
import { readJson, useStored, write } from '../lib/store';
import { parsePrices, Price, valueOf } from '../lib/value';
import { Game } from '../types';

const SPEND_KEY = 'vanguard-spend';
const SPEND = { total: 'Total spent (TotalSpend)', games: 'Spent on games (PackageOnlySpend)', saved: 'Saved on games (PackageOnlySavings)' };
type Spend = Partial<Record<keyof typeof SPEND, number>> & { currency?: string };

const money = (value: number, currency?: string) => {
    try {
        return new Intl.NumberFormat(undefined, { style: 'currency', currency: currency || 'USD' }).format(value);
    } catch {
        return `${value.toFixed(2)} ${currency}`; // not a currency code
    }
};

/** Prices for many games at once, kept for a day. A refusal is an error, so nothing empty is kept. */
async function readPrices(ids: number[]): Promise<Record<number, Price>> {
    const key = `prices:${ids.join(',')}`;
    const saved = await cacheGet<{ at: number; data: Record<number, Price> }>(key);
    if (saved && Date.now() - saved.at < 24 * 60 * 60_000) return saved.data;
    const data: Record<number, Price> = {};
    for (let i = 0; i < ids.length; i += 100) {
        Object.assign(data, parsePrices(await steamGet(`prices/${ids.slice(i, i + 100).join(',')}`)));
    }
    await cacheSet(key, { at: Date.now(), data });
    return data;
}

/** What Steam says was spent. It is behind a sign-in, so the player copies it here. */
function Spent() {
    const raw = useStored(SPEND_KEY);
    const spend = raw ? readJson<Spend>(SPEND_KEY, {}) : {};
    const save = (change: Spend) => write(SPEND_KEY, { ...readJson<Spend>(SPEND_KEY, {}), ...change });
    return (
        <div className="space-y-3">
            <h3 className="text-lg">What you spent</h3>
            <p className="text-muted">Copy these from <a className="underline" href="https://help.steampowered.com/en/accountdata/AccountSpend" target="_blank" rel="noreferrer">Steam's external funds page</a>. They stay on this device.</p>
            <div className="grid gap-3 sm:grid-cols-4">
                {Object.entries(SPEND).map(([key, label]) => (
                    <label key={key} className="block">{label}
                        <input className="field mt-1" type="number" min="0" step="0.01" value={spend[key as keyof typeof SPEND] ?? ''}
                            onChange={e => save({ [key]: e.target.value === '' ? undefined : Number(e.target.value) })} />
                    </label>
                ))}
                <label className="block">Currency
                    <input className="field mt-1" maxLength={3} value={spend.currency ?? 'USD'} onChange={e => save({ currency: e.target.value.toUpperCase() })} />
                </label>
            </div>
            {!!spend.total && <p className="tabular-nums">Spent {money(spend.total, spend.currency)} in all{spend.games !== undefined && `, ${money(spend.games, spend.currency)} of it on games`}.</p>}
        </div>
    );
}

export default function Value({ games }: { games: Game[] }) {
    const owned = games.filter(g => !g.shortcut && g.appid !== 480);
    const ids = owned.map(g => g.appid).sort((a, b) => a - b);
    const [all, setAll] = useState(false);
    const { data, isError, refetch } = useQuery({ queryKey: ['prices', ids], queryFn: () => readPrices(ids), enabled: ids.length > 0, staleTime: Infinity });
    const v = data && valueOf(owned, data);
    const cost = (n: number) => money(n, v?.currency);

    return (
        <section aria-labelledby="value" className="space-y-4">
            <h2 id="value" className="text-xl">Account value</h2>
            {isError && <p role="alert">Steam didn't send prices. <button className="btn" onClick={() => refetch()}>Try again</button></p>}
            {!v && !isError && <p role="status" className="text-muted">Asking the store for prices…</p>}
            {v && (
                <>
                    <dl className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        {([['At today\'s prices', cost(v.total)], ['Without discounts', cost(v.full)], ['Never played', cost(v.unplayed)],
                            ['Average price', cost(v.average)], ['Price per hour played', v.perHour === undefined ? 'No hours yet' : cost(v.perHour)], ['Games with a price', `${v.priced.length} of ${owned.length}`]] as const)
                            .map(([label, value]) => <div key={label} className="card p-4"><dt className="text-muted">{label}</dt><dd className="text-[28px] font-bold break-words tabular-nums">{value}</dd></div>)}
                    </dl>
                    <p className="text-muted">Current store prices for your region. Free and delisted games have none.</p>
                    <table className="w-full tabular-nums">
                        <thead><tr className="text-left text-muted"><th>Price</th><th>Games</th></tr></thead>
                        <tbody>{v.bands.map(b => <tr key={b.from} className="border-t border-line"><td>{b.to === undefined ? `${cost(b.from)} and higher` : `${cost(b.from)} to ${cost(b.to)}`}</td><td>{b.count}</td></tr>)}</tbody>
                    </table>
                    <table className="w-full tabular-nums">
                        <thead><tr className="text-left text-muted"><th>Most valuable</th><th>Price</th><th>Played</th><th>Per hour</th></tr></thead>
                        <tbody>{v.priced.slice(0, all ? undefined : 20).map(({ game, price }) => (
                            <tr key={game.appid} className="border-t border-line">
                                <td><a className="underline" href={`#/game/${game.appid}`}>{game.name}</a></td>
                                <td>{cost(price)}</td>
                                <td>{game.playtime_forever ? hours(game.playtime_forever) : 'Never'}</td>
                                <td>{game.playtime_forever >= 60 ? cost(price / (game.playtime_forever / 60)) : '–'}</td>
                            </tr>
                        ))}</tbody>
                    </table>
                    {v.priced.length > 20 && <button className="btn" onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${v.priced.length}`}</button>}
                </>
            )}
            <Spent />
        </section>
    );
}
