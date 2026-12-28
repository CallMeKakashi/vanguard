import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addPlayed, addSnapshot, computeRecap, parseReplay, Snapshot, summarizeYear } from './recap.ts';

test('keeps first and latest snapshot per month, one per day', () => {
    let list: Snapshot[] = [];
    for (const date of ['2027-01-01', '2027-01-01', '2027-01-05', '2027-01-09', '2027-02-01']) {
        list = addSnapshot(list, { date, minutes: {} });
    }
    assert.deepEqual(list.map(s => s.date), ['2027-01-01', '2027-01-09', '2027-02-01']);
});

test('recap counts playtime since the December baseline', () => {
    const recap = computeRecap([
        { date: '2026-12-30', minutes: { 1: 100, 2: 0 } },
        { date: '2027-12-30', minutes: { 1: 400, 2: 60, 3: 999 } },
    ], 2027)!;
    assert.equal(recap.minutes, 360);
    assert.deepEqual(recap.top.map(g => g.appid), [1, 2]);
    assert.deepEqual(recap.firstPlayed, [2]);
    assert.deepEqual(recap.added, [3]);
});

test('one snapshot is not enough', () => {
    assert.equal(computeRecap([{ date: '2026-12-28', minutes: {} }], 2026), null);
});

test('the first week of January closes the previous year', () => {
    const list = [{ date: '2026-12-31', minutes: { 1: 0 } }, { date: '2027-12-20', minutes: { 1: 50 } }, { date: '2028-01-03', minutes: { 1: 70 } }];
    assert.equal(computeRecap(list, 2027)!.minutes, 70);
});

test('a year summary uses unlock dates', () => {
    const at = (y: number, m: number) => new Date(y, m, 15).getTime() / 1000;
    const a = (apiname: string, unlocktime: number, percent: number) => ({ apiname, achieved: unlocktime ? 1 : 0, unlocktime, percent });
    const summary = summarizeYear(new Map([
        [1, [a('x', at(2026, 0), 40), a('y', at(2026, 2), 5)]],
        [2, [a('z', at(2025, 5), 1), a('w', 0, 2), a('v', at(2026, 2), 0)]],
    ]), 2026);
    assert.equal(summary.unlocked, 3);
    assert.deepEqual(summary.completed, [1]);
    assert.equal(summary.months[2], 2);
    assert.deepEqual(summary.games.map(g => g.appid), [1, 2]);
    assert.deepEqual(summary.rarest.map(r => r.achievement.apiname), ['y', 'x']);
});

test('played games accumulate by year', () => {
    const first = addPlayed({}, [{ appid: 1, rtime_last_played: new Date(2026, 4, 1).getTime() / 1000 }, { appid: 2 }]);
    const later = addPlayed(first, [{ appid: 1, rtime_last_played: new Date(2027, 0, 9).getTime() / 1000 }]);
    assert.deepEqual(later, { 2026: [1], 2027: [1] });
    assert.equal(addPlayed(later, []), later);
});

test('reads a year in review, and nothing from an empty one', () => {
    assert.equal(parseReplay({ response: {} }), null);
    const replay = parseReplay({ response: { stats: { playtime_stats: {
        total_stats: { total_playtime_seconds: 7200 },
        games: [{ appid: 2, stats: { total_playtime_seconds: 100 } }, { appid: 1, stats: { total_playtime_seconds: 7100 } }],
        months: [{ rtime_month: Date.UTC(2026, 2, 1) / 1000, stats: { total_playtime_seconds: 7200 } }],
        game_summary: [{ appid: 2, new_this_year: true }],
        playtime_streak: { longest_consecutive_days: 9 },
    } } } })!;
    assert.deepEqual(replay.games.map(g => [g.appid, g.isNew]), [[1, false], [2, true]]);
    assert.equal(replay.months[2], 7200);
    assert.equal(replay.streak, 9);
});

test('a year summary has moments and a rarity mix', () => {
    const a = (apiname: string, date: string, percent: number) => ({ apiname, achieved: 1, unlocktime: new Date(date).getTime() / 1000, percent });
    const summary = summarizeYear(new Map([[1, [a('b', '2026-05-02T10:00', 60), a('c', '2026-05-02T23:00', 3), a('a', '2026-01-09T12:00', 0), a('d', '2026-08-01T12:00', 10)]]]), 2026);
    assert.equal(summary.first!.achievement.apiname, 'a');
    assert.equal(summary.last!.achievement.apiname, 'd');
    assert.equal(summary.bestDay!.unlocked, 2);
    assert.deepEqual(summary.rarity, { Common: 1, 'Very rare': 1, Rare: 1 });
    assert.equal(summarizeYear(new Map(), 2026).bestDay, undefined);
});
