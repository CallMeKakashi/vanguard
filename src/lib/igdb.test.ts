import assert from 'node:assert/strict';
import { test } from 'node:test';
import { timeToBeat } from './igdb.ts';

const answers = (times: unknown[], game = [{ game: 7 }]) => (async (url: string) => new Response(JSON.stringify(
    url.includes('oauth2') ? { access_token: 't', expires_in: 3600 } : url.includes('external_games') ? game : times,
))) as unknown as typeof fetch;

test('time to beat: found, unknown game, refused sign-in', async () => {
    assert.deepEqual(await timeToBeat(1, 'a', 's', answers([{ normally: 3600 }])), { normally: 3600 });
    assert.equal(await timeToBeat(1, 'a', 's', answers([], [])), null);
    await assert.rejects(timeToBeat(1, 'b', 's', (async () => new Response('', { status: 403 })) as typeof fetch), /403/);
});
