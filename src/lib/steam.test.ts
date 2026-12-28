import assert from 'node:assert/strict';
import { test } from 'node:test';
import { steam, SteamError } from './steam.ts';

const reply = (status: number, body: unknown = {}) => new Response(JSON.stringify(body), { status });
const answers = (fn: (url: string) => Response) => (async (url: any) => fn(String(url))) as typeof fetch;

test('a rejected key surfaces its status without the key', async () => {
    const error = await steam('games/1', 'SECRET', answers(() => reply(403))).catch(e => e);
    assert.ok(error instanceof SteamError);
    assert.equal(error.response.status, 403);
    assert.ok(!error.message.includes('SECRET'));
});

test('private profiles are told apart from games without achievements', async () => {
    const get = (error: string) => answers(url => url.includes('GetPlayerAchievements') ? reply(403, { playerstats: { error } }) : reply(200));
    assert.equal((await steam('achievements/1/2', 'k', get('Profile is not public'))).achievements.playerstats.error, 'Private Profile');
    assert.equal((await steam('achievements/1/2', 'k', get('Requested app has no stats'))).achievements.playerstats.error, undefined);
});

test('a rate-limited store lookup is an error, ids are escaped, unknown routes are 404', async () => {
    await assert.rejects(steam('store/5', 'k', answers(() => reply(429))), SteamError);
    assert.deepEqual((await steam('store/5', 'k', answers(() => reply(200, { 5: { success: false } })))).genres, []);
    let seen = '';
    await steam('games/1&x=2', 'k', answers(url => { seen = url; return reply(200); }));
    assert.ok(seen.includes('steamid=1%26x%3D2'));
    await assert.rejects(steam('nope/1', 'k'), SteamError);
});

test('a rate-limited achievements read is an error, not an empty game', async () => {
    const fake = (async () => new Response('{}', { status: 429 })) as typeof fetch;
    await assert.rejects(steam('achievements/1/2', 'k', fake), SteamError);
});
