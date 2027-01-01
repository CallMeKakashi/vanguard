import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

// In the desktop app window.confirm returns a promise, which counts as "yes" unless it is awaited.
test('every confirmation is awaited, and the desktop app may show it', () => {
    const src = new URL('..', import.meta.url);
    const calls = readdirSync(src, { recursive: true, encoding: 'utf8' })
        .filter(f => /\.tsx?$/.test(f) && !f.endsWith('.test.ts'))
        .flatMap(f => [...readFileSync(new URL(f.replace(/\\/g, '/'), src), 'utf8').matchAll(/(.{0,7})window\.confirm\(/g)].map(m => [f, m[1]]));
    assert.ok(calls.length >= 4);
    assert.deepEqual(calls.filter(([, before]) => !/await \(?$/.test(before)), []);
    const allowed = readFileSync(new URL('../../src-tauri/capabilities/default.json', import.meta.url), 'utf8');
    assert.match(allowed, /"dialog:allow-message"/);
});
