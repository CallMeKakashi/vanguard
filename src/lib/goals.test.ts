import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findGoals } from './goals.ts';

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
