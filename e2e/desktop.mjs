// The built desktop app, against a throwaway data folder. Run: npm run desktop:build, then npm run test:desktop
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';

const exe = process.env.VANGUARD_EXE ?? path.resolve('src-tauri/target/release/shelf.exe');
const data = mkdtempSync(path.join(tmpdir(), 'vanguard-e2e-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let app, browser, page;

async function launch() {
    app = spawn(exe, [], { env: { ...process.env, WEBVIEW2_USER_DATA_FOLDER: data, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=9333' } });
    for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await chromium.connectOverCDP('http://127.0.0.1:9333').catch(() => undefined); }
    page = browser.contexts()[0].pages()[0];
    await page.waitForURL(/tauri\.localhost/);
    await page.waitForLoadState('load');
}

/** Closes the window the way a user does, and waits for the process to end. */
async function close() {
    const exited = new Promise(r => app.once('exit', r));
    execFileSync('taskkill', ['/PID', String(app.pid)]);
    await Promise.race([exited, sleep(10000).then(() => { throw new Error('app did not exit'); })]);
    browser = undefined;
}

const invoke = (cmd, args, options) => page.evaluate(([cmd, args, options]) =>
    window.__TAURI_INTERNALS__.invoke(cmd, args, options).then(() => 'allowed', e => `refused: ${e}`), [cmd, args, options]);
const get = url => invoke('plugin:http|fetch', [], { headers: { 'client-config': encodeURIComponent(JSON.stringify({ method: 'GET', url, headers: [] })) } });

before(async () => {
    assert.ok(existsSync(exe), `build first: ${exe}`);
    await launch();
    // Nothing below may run against a real profile.
    assert.equal(await page.evaluate(() => localStorage.length), 0, 'test data folder is not isolated');
});
after(async () => { if (app.exitCode === null) app.kill(); });

test('starts at sign-in', async () => {
    await page.getByRole('button', { name: 'Save and continue' }).waitFor();
});

test('the app may only reach Steam, and only open steam and https links', async () => {
    assert.equal(await get('https://store.steampowered.com/api/appdetails?appids=620&filters=basic'), 'allowed');
    assert.match(await get('https://example.com/'), /^refused/);
    assert.match(await invoke('plugin:opener|open_url', { url: 'file:///C:/Windows/win.ini' }), /^refused/);
    assert.match(await invoke('plugin:opener|open_url', { url: 'ms-settings:' }), /^refused/);
});

test('the content policy blocks unlisted hosts', async () => {
    assert.equal(await page.evaluate(() => fetch('https://example.com/').then(() => 'reached', () => 'blocked')), 'blocked');
    assert.equal(await page.evaluate(() => fetch('http://localhost:8000/health').then(() => 'reached', () => 'blocked')), 'blocked');
});

test('a wrong key is rejected by Steam, with a way to fix it', async () => {
    await page.getByLabel('SteamID64').fill('00000000000000001');
    await page.getByLabel('Steam Web API key').fill('not-a-real-key');
    await page.getByRole('button', { name: 'Save and continue' }).click();
    await page.getByText('Steam rejected the sign-in details').waitFor({ timeout: 30000 });
    await page.getByRole('button', { name: 'Edit details' }).click();
    await page.getByRole('button', { name: 'Check for updates' }).click();
    await page.getByText(/You are up to date|Couldn't check/).or(page.getByRole('button', { name: /^Download/ })).waitFor({ timeout: 20000 });
    await page.keyboard.press('Escape');
});

test('closing the window exits, and data is still there next time', async () => {
    await page.evaluate(() => localStorage.setItem('vanguard-notes-1', 'kept'));
    await sleep(1500);
    await close();
    await launch();
    assert.equal(await page.evaluate(() => localStorage.getItem('vanguard-notes-1')), 'kept');
    await close();
    assert.ok(!execFileSync('tasklist', ['/FI', `PID eq ${app.pid}`]).toString().includes('shelf'));
});
