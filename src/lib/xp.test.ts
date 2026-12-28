import assert from 'node:assert/strict';
import { test } from 'node:test';
import { badges, level, newUnlocks, playerStats, quests, streaks } from './xp.ts';

const a = (achieved: number, percent: number) => ({ achieved, percent });

test('XP follows rarity, with a bonus for a completed game', () => {
    const stats = playerStats([[a(1, 80), a(1, 30), a(1, 10), a(1, 1), a(1, 0)], [a(1, 60), a(0, 60)], []]);
    assert.deepEqual(stats, { xp: 10 + 20 + 40 + 80 + 10 + 100 + 10, unlocked: 6, completed: 1, veryRare: 1 });
    assert.deepEqual(badges(stats).filter(b => b.earned).map(b => b.name), ['First blood', 'Clean sweep', 'Rare find']);
});

test('levels', () => {
    assert.deepEqual(level(0), { level: 1, into: 0, need: 50 });
    assert.deepEqual(level(49), { level: 1, into: 49, need: 50 });
    assert.deepEqual(level(50), { level: 2, into: 0, need: 150 });
    assert.equal(level(200).level, 3);
});

const at = (date: string, percent = 50) => ({ achieved: 1, unlocktime: new Date(date).getTime() / 1000, percent });

test('streaks count days in a row and lapse after a missed day', () => {
    const times = ['2026-03-01T23:00', '2026-03-02T01:00', '2026-03-03T12:00', '2026-03-09T12:00', '2026-03-10T12:00'].map(d => at(d).unlocktime);
    assert.deepEqual(streaks(times, new Date('2026-03-11T09:00')), { current: 2, best: 3 });
    assert.deepEqual(streaks(times, new Date('2026-03-12T09:00')), { current: 0, best: 3 });
    assert.deepEqual(streaks([], new Date()), { current: 0, best: 0 });
});

test('quests count only this week, from Monday', () => {
    // 2026-03-11 is a Wednesday.
    const done = quests(new Map([[1, [at('2026-03-09T08:00', 3), at('2026-03-08T23:00', 3)]], [2, [at('2026-03-10T08:00')]]]), new Date('2026-03-11T12:00'));
    assert.deepEqual(done.map(q => [q.have, q.earned]), [[2, false], [2, true], [1, true]]);
});

test('new unlocks are those after the last one seen', () => {
    const list = [at('2026-01-01'), at('2026-01-03'), { achieved: 0, unlocktime: 0, percent: 5 }];
    assert.deepEqual(newUnlocks(new Map([[1, list]]), list[0].unlocktime), [list[1]]);
});
