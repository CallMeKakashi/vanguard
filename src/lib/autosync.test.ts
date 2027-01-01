import assert from 'node:assert/strict';
import { test } from 'node:test';
import { autoSync, unseen, writeWhenClosed } from './autosync.ts';

const game = (appid: number, exe: string, options = '') => ({ appid, name: `g${appid}`, exe, startDir: exe.replace(/\\[^\\]*$/, ''), options, lastPlayed: 0 });
const games = [game(1, 'D:\\Games\\A\\a.exe'), game(2, 'D:\\Games\\B\\b.exe'), game(3, 'C:\\Windows\\explorer.exe', 'shell:AppsFolder\\x')];

test('syncs only saves of games known to be closed, and reports failures', async () => {
    const applied: string[] = [];
    let started = false;
    const failed = await autoSync(games, games, {
        // Game 2 starts while game 1 is syncing.
        running: async () => started ? [2] : [],
        saves: g => [{ name: g.name }],
        sync: async (save, apply) => {
            if (apply) { applied.push(save.name); started = true; }
            return { first: false, conflicts: [] };
        },
    }, unseen(games));
    assert.deepEqual([applied, failed], [['g1'], []]);
    // A copy that cannot be made is not silence.
    const offline = await autoSync(games.slice(0, 1), games, {
        running: async () => [], saves: g => [{ name: g.name }],
        sync: async () => { throw new Error('offline'); },
    });
    assert.deepEqual(offline, [1]);
});

test('a write waiting for Steam is dropped when its screen is left', async () => {
    let writes = 0, left = false;
    const write = async () => ++writes;
    assert.equal(await writeWhenClosed(async () => true, write, () => {}, () => left, async () => { left = true; }), undefined);
    assert.equal(writes, 0);
    assert.equal(await writeWhenClosed(async () => false, write, () => {}, () => false), 1);
});
