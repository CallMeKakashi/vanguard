import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parsePrices, valueOf } from './value.ts';

test('adds up what the owned games cost', () => {
    const p = (final: number, initial = final) => ({ success: true, data: { price_overview: { currency: 'INR', initial, final } } });
    const prices = parsePrices({ 1: p(100000, 200000), 2: p(5000), 3: { success: true, data: [] }, 4: { success: false } });
    const v = valueOf([{ appid: 1, playtime_forever: 120 }, { appid: 2, playtime_forever: 0 }, { appid: 3, playtime_forever: 5 }], prices);
    assert.deepEqual([v.total, v.full, v.unplayed, v.average, v.perHour, v.unpriced], [1050, 2050, 50, 525, 500, 1]);
    assert.deepEqual(v.bands.map(b => b.count), [0, 0, 0, 1, 0, 0, 1]);
});
