// What the owned games cost in the store, as Steam's own store answers it.

/** One game's store price in cents: what it costs now and without a discount. */
export interface Price { currency: string; initial: number; final: number }

/** Prices by appid from the store's answer. Free and unlisted games have none. */
export function parsePrices(data: Record<string, { success?: boolean; data?: { price_overview?: Price } | [] }> | null): Record<number, Price> {
    const out: Record<number, Price> = {};
    for (const [id, entry] of Object.entries(data ?? {})) {
        const price = entry?.success && entry.data && !Array.isArray(entry.data) ? entry.data.price_overview : undefined;
        if (price) out[Number(id)] = { currency: price.currency, initial: price.initial, final: price.final };
    }
    return out;
}

const BANDS: Record<string, number[]> = { INR: [2299, 1649, 1149, 499, 309, 109], other: [60, 40, 30, 20, 10, 5] };

export function valueOf<G extends { appid: number; playtime_forever: number }>(games: G[], prices: Record<number, Price>) {
    const priced = games.flatMap(game => prices[game.appid] ? [{ game, price: prices[game.appid].final / 100, full: prices[game.appid].initial / 100 }] : [])
        .sort((a, b) => b.price - a.price);
    const currency = Object.values(prices)[0]?.currency;
    const sum = (list: typeof priced, of: 'price' | 'full' = 'price') => list.reduce((total, x) => total + x[of], 0);
    const played = priced.filter(x => x.game.playtime_forever > 0);
    const hours = played.reduce((total, x) => total + x.game.playtime_forever / 60, 0);
    const bounds = BANDS[currency ?? ''] ?? BANDS.other;
    const bands = [...bounds, 0].map((from, i) => ({
        from, to: i ? bounds[i - 1] : undefined,
        count: priced.filter(x => x.price >= from && (!i || x.price < bounds[i - 1])).length,
    }));
    return {
        currency, priced, bands,
        total: sum(priced), full: sum(priced, 'full'),
        unplayed: sum(priced.filter(x => !x.game.playtime_forever)),
        average: priced.length ? sum(priced) / priced.length : 0,
        perHour: hours >= 1 ? sum(played) / hours : undefined,
        unpriced: games.length - priced.length,
    };
}
