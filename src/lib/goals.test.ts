import assert from 'node:assert/strict';
import { test } from 'node:test';
import { completions, findGoals, orderByFlag, rarity } from './goals.ts';

const a = (apiname: string, achieved: number, percent: number) => ({ apiname, achieved, percent });

test('goals: easiest locked, rarest unlocked, games with little left', () => {
    const goals = findGoals(new Map([
        [1, [a('done', 1, 5), a('easy', 0, 90), a('unknown', 0, 0)]],
        [2, [a('rare', 1, 1), a('hard', 0, 2)]],
        [3, [a('untouched', 0, 50)]],
    ]));
    assert.deepEqual(goals.easiest.map(x => x.achievement.apiname), ['easy', 'untouched', 'hard']);
    assert.deepEqual(goals.rarest.map(x => x.achievement.apiname), ['rare', 'done']);
    assert.deepEqual(goals.almost.map(g => g.appid), [2, 1]);
});

test('flags order locked achievements and leave unlocked ones last', () => {
    const list = [a('skip', 0, 90), a('grind', 0, 80), a('easy', 0, 70), a('hard', 0, 10), a('miss', 0, 5), a('done', 1, 50)];
    const flags = { skip: 'skip', grind: 'grind', miss: 'missable', done: 'missable' } as const;
    assert.deepEqual(orderByFlag(list, flags).map(x => x.apiname), ['miss', 'easy', 'hard', 'grind', 'skip', 'done']);
    const goals = findGoals(new Map([[1, list]]), 20, (_, name) => name === 'skip');
    assert.equal(goals.easiest[0].achievement.apiname, 'grind');
});

test('rarity boundaries', () => {
    assert.deepEqual([0, 0.1, 4.9, 5, 19.9, 20, 49.9, 50].map(rarity),
        ['', 'Very rare', 'Very rare', 'Rare', 'Rare', 'Uncommon', 'Uncommon', 'Common']);
});

test('completions count by the year of the latest unlock', () => {
    const u = (achieved: number, date?: string) => ({ achieved, unlocktime: date ? Date.parse(date) / 1000 : 0 });
    assert.deepEqual(completions([
        [u(1, '2024-06-01'), u(1, '2025-06-01')],
        [u(1, '2025-03-01')],
        [u(1, '2023-06-01')],
        [u(1)],
        [u(1, '2025-06-01'), u(0)],
        [],
    ]), { total: 4, years: [[2025, 2], [2023, 1]] });
});
