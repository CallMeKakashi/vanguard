import assert from 'node:assert';
import { test } from 'node:test';
import { foldCoop, foldCoopReplay } from './coop.ts';

const spacewar = { appid: 480, name: 'Spacewar', playtime_forever: 100 };
const toxikk = { appid: 324810, name: 'TOXIKK', playtime_forever: 30, playtime_2weeks: 30, rtime_last_played: 5 };

test('TOXIKK time counts as co-op', () => {
    for (const [owned, recent] of [[[spacewar, toxikk], []], [[spacewar], [toxikk]]]) {
        assert.deepStrictEqual(foldCoop(owned, recent), [{ ...spacewar, playtime_forever: 130, playtime_2weeks: 30, rtime_last_played: 5 }]);
    }
});

test('the year in review lists them as one', () => {
    const row = { share: 1, isNew: false };
    const out = foldCoopReplay({ seconds: 0, months: [], streak: 0, games: [{ ...row, appid: 480, seconds: 1 }, { ...row, appid: 324810, seconds: 2 }] });
    assert.deepStrictEqual(out?.games, [{ appid: 480, seconds: 3, share: 2, isNew: false }]);
});
