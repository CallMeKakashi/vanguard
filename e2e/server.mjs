// The web version's Steam proxy. Uses the real Steam API with a made-up key.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { after, before, test } from 'node:test';

const base = 'http://127.0.0.1:3099/api';
let server, log = '';
before(async () => {
    server = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], { env: { ...process.env, PORT: '3099' } });
    server.stdout.on('data', d => log += d);
    server.stderr.on('data', d => log += d);
    for (let i = 0; i < 50 && !log.includes('listening'); i++) await new Promise(r => setTimeout(r, 200));
});
after(() => server.kill());

test('refuses requests until it has a key, then passes on Steam errors without logging it', async () => {
    assert.match(log, /127\.0\.0\.1:3099/);
    assert.equal((await fetch(`${base}/games/1`)).status, 401);
    assert.equal((await fetch(`${base}/config`, { method: 'POST' })).status, 400);
    assert.equal((await fetch(`${base}/config`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"apiKey":"not-a-real-key"}' })).status, 200);
    const res = await fetch(`${base}/games/00000000000000001`);
    // 429 and 5xx are Steam having a bad day, not a fault here.
    assert.ok([400, 401, 403, 429].includes(res.status) || res.status >= 500, String(res.status));
    assert.equal((await fetch(`${base}/nope/1`)).status, 404);
    assert.ok(!log.includes('not-a-real-key'));
});
