// Every screen, in the web build, with sample data. Run: npm run test:e2e
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { fake, games, STEAM_ID } from './fake.mjs';

const axe = readFileSync(new URL('../node_modules/axe-core/axe.min.js', import.meta.url), 'utf8');
let server, browser, context, page, state, errors;
const base = 'http://localhost:5181/';
const year = new Date().getFullYear();

before(async () => {
    server = await createServer({ server: { port: 5181 }, logLevel: 'error' });
    await server.listen();
    browser = await chromium.launch({ channel: 'msedge' });
});
after(async () => { await browser.close(); await server.close(); });

beforeEach(async () => {
    await context?.close();
    state = {};
    errors = [];
    context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: 'dark', acceptDownloads: true });
    await fake(context, state);
    page = await context.newPage();
    page.setDefaultTimeout(8000);
    page.setDefaultNavigationTimeout(60000); // Vite compiles on the first visit
    page.on('pageerror', e => errors.push(e.message));
});

const open = async (hash = '', { signedIn = true, store = {} } = {}) => {
    await page.goto(base);
    await page.evaluate(([signedIn, id, store]) => {
        localStorage.clear();
        if (signedIn) { localStorage.setItem('vanguard-steam-id', id); localStorage.setItem('vanguard-steam-key', 'test-key'); }
        for (const [k, v] of Object.entries(store)) localStorage.setItem(k, v);
    }, [signedIn, STEAM_ID, store]);
    await page.goto(base + hash);
    await page.reload();
};
const see = (text, options) => page.getByText(text, options).first().waitFor();
const button = (name, options = {}) => page.getByRole('button', { name, ...options });
const stored = key => page.evaluate(k => localStorage.getItem(k), key);
const count = feature => page.evaluate(f => Object.values(JSON.parse(localStorage.getItem('vanguard-usage') ?? '{"features":{}}').features[f]?.months ?? {}).reduce((a, b) => a + b, 0), feature);
const cards = () => page.locator('main li.card');

test('sign-in validates, saves and signs out', async () => {
    await open('', { signedIn: false });
    await button('Save and continue').click();
    await see('17 digits');
    await page.getByLabel('SteamID64').fill(STEAM_ID);
    await button('Save and continue').click();
    await see('Enter your Steam Web API key');
    await page.getByLabel('Steam Web API key').fill('test-key');
    await button('Save and continue').click();
    await page.getByRole('region', { name: 'Suggested game' }).waitFor();
    await page.getByRole('link', { name: 'Settings' }).click();
    await button('Sign out').click();
    await see('Connect your Steam account');
    assert.equal(await stored('vanguard-steam-key'), null);
});

for (const [status, title] of [[403, 'Steam rejected the sign-in details'], [500, "Can't reach Steam"]]) {
    test(`Steam answering ${status} explains itself and offers a way out`, async () => {
        state.steamStatus = status;
        await open();
        await see(title);
        assert.ok(await page.locator('main button').count() > 0);
    });
}

test('an empty library is explained', async () => {
    state.games = [];
    await open();
    await see('Steam returned no games');
});

test('Home suggests, lists sections, and hides with undo', async () => {
    await open();
    await see('Continue playing');
    await see('4 of 5 achievements');
    const pick = page.locator('[aria-label="Suggested game"] h2');
    const first = await pick.innerText();
    await button('Suggest another').click();
    assert.notEqual(await pick.innerText(), first);
    assert.equal(await count('home.suggest'), 1);
    await button('More actions for Hades').first().click();
    await button('Hide', { exact: true }).click();
    await see('Hades hidden.');
    await button('Undo').click();
    await button('More actions for Hades').first().waitFor();
    assert.equal(await count('game.hide'), 1);
    await button('More actions for Hades').first().click();
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200); // the menu fades out
    assert.equal(await button('View details', { exact: true }).count(), 1); // only the hero's
    await page.getByRole('link', { name: 'See all in Library, from Continue playing' }).click();
    await page.waitForURL(/sort=recent/);
});

test('Library searches, sorts, filters, groups, pages and reads genres', async () => {
    await open('#/library');
    await see(`${games.length + 1} games`); // the co-op entry is added
    // Only the rows near the viewport are rendered; scrolling moves them.
    await cards().first().waitFor();
    const top = (await cards().first().innerText()).split('\n')[0];
    assert.ok(await cards().count() < games.length);
    const first = () => document.querySelector('main li.card').innerText.split('\n')[0];
    await page.mouse.wheel(0, 100000);
    await page.waitForFunction(`(${first})() !== ${JSON.stringify(top)}`);
    assert.ok(await cards().count() < games.length);
    await page.mouse.wheel(0, -100000);
    await page.waitForFunction(`(${first})() === ${JSON.stringify(top)}`);
    const names = () => page.locator('main li.card .card-name').allInnerTexts();
    assert.equal((await names())[0], 'ELDEN RING');
    for (const sort of ['name', 'recent', 'metacritic', 'release', 'playtime']) await page.getByLabel('Sort').selectOption(sort);
    await page.getByLabel('Sort').selectOption('name');
    assert.equal((await names())[0], 'A game with a deliberately very long title to check that wrapping works everywhere it appears');
    await page.getByLabel('Group').selectOption('status');
    await page.getByRole('heading', { name: 'Completed', exact: true }).waitFor();
    assert.equal(await page.locator('main h2').first().innerText(), 'Completed');
    await button('Completed', { exact: true }).click();
    await see('1 game', { exact: true });
    await button('Hidden', { exact: true }).click();
    await see('No games match');
    await button('Clear filters').click();
    await page.getByLabel('Search your games').fill('zzz');
    await see('No games match “zzz”');
    await page.getByLabel('Search your games').fill('hades');
    await see('1 game', { exact: true });
    await page.getByLabel('Search your games').fill('');
    await page.getByText('Genres', { exact: true }).click(); // genres are read on their own
    await page.getByLabel('Action', { exact: true }).check({ timeout: 20000 });
    await page.getByText(/^\d+ games?$/).waitFor();
    for (const f of ['library.sort', 'library.group', 'library.filter', 'library.search', 'library.genre']) assert.ok(await count(f) > 0, f);
});

test('Back from a game keeps the Library view', async () => {
    await open('#/library');
    await page.getByLabel('Sort').selectOption('name');
    await page.getByRole('link', { name: /^ELDEN RING,/ }).click();
    await button('Back').click();
    assert.match(page.url(), /sort=name/);
});

test('game page: achievements, notes that persist', async () => {
    await open('#/game/1001');
    await see('4 of 5 unlocked');
    await see('Hidden achievement');
    await button('Guide and note for Trophy 4').click();
    const video = page.getByRole('link', { name: 'Find video guide' });
    assert.match(await video.getAttribute('href'), /youtube\.com\/results/);
    await video.click();
    await page.getByLabel('Achievement note').fill('try the bow');
    assert.equal(await stored('vanguard-notes-1001-A4'), 'try the bow');
    await page.getByRole('link', { name: 'Game notes' }).click();
    await page.getByLabel('Game notes').fill('remember this');
    await page.reload();
    assert.equal(await page.getByLabel('Game notes').inputValue(), 'remember this');
    await button('Hide', { exact: true }).click();
    await button('Unhide').click();
    await button('Play', { exact: true }).click(); // steam:// link; the browser ignores it
    for (const f of ['game.open', 'notes.game', 'notes.achievement', 'guide.video', 'game.launch']) assert.ok(await count(f) > 0, f);
});

test('achievement hunting: flags, rarity, filter and completions', async () => {
    await open('#/goals');
    await see('Completed games');
    await see(`${year}: 1`);
    const easiest = page.getByRole('region', { name: 'Easiest next' });
    await easiest.locator('li', { hasText: 'Hades' }).waitFor();

    await open('#/game/1001');
    await see('Common');
    const titles = () => page.locator('main li h3').allInnerTexts();
    assert.equal((await titles())[0], 'Trophy 4');
    await button('Guide and note for Trophy 4').click();
    await page.getByLabel('Flag').selectOption('skip');
    await page.reload();
    await page.getByRole('heading', { name: 'Trophy 4' }).waitFor();
    assert.ok((await titles()).indexOf('Trophy 4') === 0); // the only locked one, so still ahead of unlocked
    await see('Skip', { exact: true });
    await button('Unlocked', { exact: true }).click();
    assert.ok(!(await titles()).includes('Trophy 4'));

    await page.goto(base + '#/goals');
    await easiest.locator('li').first().waitFor();
    assert.equal(await easiest.locator('li', { hasText: 'Hades' }).count(), 0);

    await page.goto(base + '#/settings');
    const download = page.waitForEvent('download');
    await button('Export my data').click();
    assert.match(readFileSync(await (await download).path(), 'utf8'), /vanguard-flags-1001/);
});

test('new unlocks are celebrated once, and quests show on Home', async () => {
    await open('', { store: { [`vanguard-unlocked-${STEAM_ID}`]: '1' } });
    await see("This week's quests");
    await see(/achievements unlocked!/);
    await button('Dismiss').click();
    await page.reload();
    await see("This week's quests");
    await page.waitForTimeout(1500);
    assert.equal(await page.getByText(/achievements unlocked!/).count(), 0);
});

test('game page: private, no achievements, unknown game', async () => {
    await open('#/game/1002');
    await see('Your achievements are private');
    await page.goto(base + '#/game/1006');
    await see('This game has no achievements.');
    await page.goto(base + '#/game/9');
    await see('Game not found');
});

test('recap: this year from unlock dates, hours from snapshots', async () => {
    const minutes = Object.fromEntries(games.map(g => [g.appid, g.playtime_forever]));
    delete minutes[1006];
    minutes[1001] -= 600;
    await open('#/stats', { store: { [`vanguard-snapshots-${STEAM_ID}`]: JSON.stringify([{ date: `${year - 1}-12-31`, minutes }]), 'vanguard-meta-1001': '{"genres":[{"description":"Action"}]}' } });
    await see('Total time played');
    await page.getByRole('link', { name: 'Open recap' }).click();
    await page.getByRole('heading', { name: `${year} in games` }).waitFor();
    await see(/You unlocked 15 achievements in 5 games and completed 1\./);
    await see('Month by month');
    await see('Your rarest unlocks');
    for (const heading of ['Moments', 'How rare they were', 'Unlocks by genre', 'Completed this year']) await page.getByRole('heading', { name: heading }).first().waitFor();
    await see(/Biggest day:/);
    await see('6 games you played');
    await see(/10 h played between/);
    await see(/New in your library: .*Terraria/);
    await page.locator('main select').selectOption(String(year));
    assert.ok(await count('recap.open') > 0);
});

test('recap hours come from the Steam year in review when there is one', async () => {
    state.replay = { response: { stats: { playtime_stats: {
        total_stats: { total_playtime_seconds: 360000 },
        games: [{ appid: 1001, stats: { total_playtime_seconds: 360000 } }],
        months: [{ rtime_month: Date.UTC(year, 2, 1) / 1000, stats: { total_playtime_seconds: 360000 } }],
        playtime_streak: { longest_consecutive_days: 12 },
    } } } };
    await open(`#/recap/${year}`);
    await see(/100 h played/);
    await see('12 days');
    await see(/From Steam's year in review/);
});

test('recap without snapshots says why there are no hours', async () => {
    await open(`#/recap/${year - 1}`);
    await see(`No achievements unlocked in ${year - 1} yet.`);
    await see(/has no year in review/);
});

test('Home announces the recap in December and January only', async () => {
    for (const [date, text] of [[`${year}-12-05`, `Your ${year} recap is ready.`], [`${year + 1}-01-05`, `Your ${year} recap is now complete.`], [`${year}-06-05`, null]]) {
        await page.clock.setFixedTime(new Date(`${date}T12:00:00`));
        await open();
        await see('Continue playing');
        assert.equal(await page.getByText(/recap is/).count(), text ? 1 : 0, date);
        if (text) await see(text);
    }
});

test('achievements are read once, then come from the saved copy', async () => {
    let asked = 0;
    page.on('request', r => { if (r.url().includes('/api/achievements/') && !r.url().endsWith('/1002')) asked++; }); // private results are never saved
    await open();
    await see('4 of 5 achievements');
    await page.getByRole('region', { name: 'Suggested game' }).waitFor();
    assert.ok(asked > 0);
    asked = 0;
    // However old the saved copy is, an unplayed game is not read again.
    await page.clock.setFixedTime(Date.now() + 90 * 86400_000);
    await page.reload();
    await see('Continue playing');
    await page.waitForTimeout(1500);
    assert.equal(asked, 0);
});

test('Friends: none, listed, private', async () => {
    await open();
    await button('Friends').click();
    await see('No friends are online.');
    await page.keyboard.press('Escape');
    await page.locator('dialog').waitFor({ state: 'detached' }); // it fades out, and would swallow the next open
    state.friends = [{ steamid: '1', personaname: 'Away', avatarmedium: '', personastate: 0 }, { steamid: '2', personaname: 'Busy', avatarmedium: '', personastate: 1, gameextrainfo: 'Hades' }];
    await button('Refresh data').click();
    await button('Friends').click();
    await see('Playing Hades');
    assert.equal(await page.getByText('Away').count(), 0);
    await page.keyboard.press('Escape');
    state.friends = 'private';
    await page.reload();
    await button('Friends').click();
    await see("Couldn't load friends");
});

test('Search works from the keyboard alone', async () => {
    await open();
    await see('Continue playing');
    await page.keyboard.press('Control+k');
    await page.keyboard.type('hollow');
    await page.keyboard.press('Enter');
    await page.getByRole('heading', { name: 'Hollow Knight', level: 1 }).waitFor();
    for (const [query, hash] of [['hidden games', 'filter=hidden'], ['stats', '#/stats'], ['library', '#/library']]) {
        await page.keyboard.press('Control+k');
        await page.keyboard.type(query);
        await page.keyboard.press('Enter');
        await page.waitForURL(u => u.hash.includes(hash.replace('#', '')));
    }
    await page.keyboard.press('Control+k');
    await page.keyboard.type('qqqqqq');
    await see('No match.');
    await page.keyboard.press('Escape');
    await page.locator('dialog').waitFor({ state: 'detached' });
});

test('Settings: theme follows the system, usage, export, cache, erase', async () => {
    await open('', { store: { 'vanguard-meta-1001': '{}', 'vanguard-notes-1001': 'keep' } });
    const light = () => page.evaluate(() => document.documentElement.classList.contains('light'));
    assert.equal(await light(), false);
    await page.emulateMedia({ colorScheme: 'light' });
    await page.waitForFunction(() => document.documentElement.classList.contains('light'));
    await page.getByRole('link', { name: 'Settings' }).click();
    await page.getByLabel('Theme').selectOption('dark');
    assert.equal(await light(), false);
    await page.getByLabel('Theme').selectOption('system');
    assert.equal(await light(), true);
    await see('Never used:');
    const [download] = await Promise.all([page.waitForEvent('download'), button('Export my data').click()]);
    const exported = JSON.parse(readFileSync(await download.path(), 'utf8'));
    assert.equal(exported['vanguard-notes-1001'], 'keep');
    assert.ok(!JSON.stringify(exported).includes('test-key'), 'export must not hold the key');
    await button('Reset usage counts').click();
    assert.equal(await stored('vanguard-usage'), null);
    await button('Read everything again').click();
    await page.waitForFunction(() => !localStorage.getItem('vanguard-meta-1001'));
    await page.getByRole('link', { name: 'Settings' }).click();
    await button('Erase all data').click();
    await button('Cancel').click();
    assert.equal(await stored('vanguard-notes-1001'), 'keep');
    await button('Erase all data').click();
    await page.getByRole('alert').getByRole('button', { name: 'Erase all data' }).click();
    await see('Connect your Steam account');
});

test('goals, pins, Play Next, compare and the recap image', async () => {
    state.friends = [{ steamid: '2', personaname: 'Sam', avatarmedium: 'https://img.test/a.png', personastate: 1 }];
    await open('#/goals');
    await see('Easiest next');
    await see('1 to go'); // Hades: four of five
    await button('More actions for Hades').first().click();
    await button('Pin', { exact: true }).first().click();
    await button('Add to Play Next').first().click();
    await page.goto(base + '#/game/1004');
    await button('Add to Play Next').click();
    await page.goto(base + '#/');
    await page.getByRole('heading', { name: 'Pinned' }).waitFor();
    await button('Move Celeste up').click();
    assert.equal(await stored('vanguard-queue'), '[1004,1001]');
    await page.goto(base + '#/game/1001?tab=compare');
    await page.locator('main select').selectOption('2');
    await see('You 4, Sam 4, of 5');
    await page.goto(base + `#/recap/${year}`);
    await see('Month by month');
    const download = page.waitForEvent('download');
    await button('Save as image').click();
    assert.equal((await download).suggestedFilename(), `shelf-${year}.png`);
});

test('import restores own data and refuses other files', async () => {
    await open('#/settings');
    const file = body => ({ name: 'd.json', mimeType: 'application/json', buffer: Buffer.from(body) });
    await page.getByLabel('Import a saved file').setInputFiles(file('{"vanguard-pins":"[1001]","vanguard-steam-key":"x"}'));
    await see('Imported 1 item.');
    assert.equal(await stored('vanguard-pins'), '[1001]');
    assert.equal(await stored('vanguard-steam-key'), 'test-key');
    await page.getByLabel('Import a saved file').setInputFiles(file('nonsense'));
    await see("isn't a Shelf export");
});

test('a saved library still shows when Steam cannot be reached, and old notes are still found', async () => {
    await open('#/game/1001?tab=achievements', { store: { 'vanguard-notes-1001-Trophy 0': 'from before' } });
    await button('Guide and note for Trophy 0').click();
    assert.equal(await page.getByLabel('Achievement note').inputValue(), 'from before');
    await page.getByLabel('Achievement note').fill('edited');
    assert.equal(await stored('vanguard-notes-1001-A0'), 'edited');
    assert.equal(await stored('vanguard-notes-1001-Trophy 0'), null);
    state.steamStatus = 500;
    await page.reload();
    await see('Showing the last loaded data');
    await see('Hades');
});

test('owning Elden Ring, it keeps its own name beside the co-op entry', async () => {
    state.games = [...games, { appid: 1245620, name: 'Real Elden Ring', playtime_forever: 9000, rtime_last_played: games[0].rtime_last_played }];
    await open(`#/recap/${year}`);
    await see('Real Elden Ring');
});

const SCREENS = ['#/', '#/goals', '#/settings', '#/game/1001?tab=compare', '#/library', '#/stats', `#/recap/${year}`, '#/game/1001', '#/game/1007?tab=notes'];
const DIALOGS = ['Friends', 'Search (Ctrl+K)'];

for (const theme of ['dark', 'light']) {
    test(`accessibility (axe) in ${theme}`, async () => {
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
        await open();
        const found = [];
        const check = async where => {
            await page.evaluate(axe);
            const result = await page.evaluate(() => window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'] }));
            found.push(...result.violations.map(v => `${where}: ${v.id} ${v.nodes[0].target}`));
        };
        for (const hash of SCREENS) { await page.goto(base + hash); await page.locator('main h1').waitFor({ state: 'attached' }); await page.waitForTimeout(500); await check(hash); }
        for (const name of DIALOGS) { await button(name).click(); await page.waitForTimeout(400); await check(name); await page.keyboard.press('Escape'); }
        assert.deepEqual(found, []);
    });
}

for (const [label, width, height] of [['320px', 320, 700], ['200% zoom', 640, 400], ['1024px', 1024, 768], ['1440px', 1440, 900]]) {
    test(`layout fits at ${label}`, async () => {
        await page.setViewportSize({ width, height });
        await open();
        const bad = [];
        const check = async where => {
            const result = await page.evaluate(() => {
                const root = document.querySelector('dialog') ?? document.documentElement;
                const small = [...root.querySelectorAll('button, a.btn, select, input:not([type=checkbox])')]
                    .filter(e => e.offsetParent && !e.classList.contains('sr-only'))
                    .filter(e => e.offsetWidth < 39 || e.offsetHeight < 39) // layout size: entrances scale
                    .map(e => e.getAttribute('aria-label') || e.textContent);
                return { overflow: root.scrollWidth - root.clientWidth, small };
            });
            if (result.overflow > 1 || result.small.length) bad.push(`${where}: ${JSON.stringify(result)}`);
        };
        for (const hash of SCREENS) { await page.goto(base + hash); await page.waitForTimeout(600); await check(hash); }
        for (const name of DIALOGS) { await button(name).click(); await page.waitForTimeout(400); await check(name); await page.keyboard.press('Escape'); }
        assert.deepEqual(bad, []);
    });
}

test('keyboard only: every stop is visible and has a focus ring', async () => {
    for (const hash of SCREENS) {
        await open(hash);
        await page.waitForTimeout(700);
        const bad = [];
        for (let i = 0; i < 30; i++) {
            await page.keyboard.press('Tab');
            const problem = await page.evaluate(() => {
                const e = document.activeElement;
                if (!e || e === document.body) return null;
                const s = getComputedStyle(e), r = e.getBoundingClientRect();
                const name = e.getAttribute('aria-label') || e.textContent.trim().slice(0, 30) || e.tagName;
                if (s.outlineStyle === 'none' && s.boxShadow === 'none') return `no focus ring: ${name}`;
                const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
                return top && !e.contains(top) && !top.contains(e) && !e.closest('label')?.contains(top) ? `covered: ${name}` : null;
            });
            if (problem) bad.push(problem);
        }
        assert.deepEqual([...new Set(bad)], [], hash);
    }
});

test('no uncaught errors on a normal walk', async () => {
    await open();
    for (const hash of SCREENS) { await page.goto(base + hash); await page.waitForTimeout(400); }
    assert.deepEqual(errors, []);
});

test('a long achievement list renders only what is near, and remembers open guides', async () => {
    state.games = [...games, { appid: 3000, name: 'Endless', playtime_forever: 10 }];
    await open('#/game/3000?tab=achievements');
    await see('0 of 500 unlocked');
    const guides = page.getByRole('button', { name: /^Guide and note for/ });
    await guides.first().waitFor();
    assert.ok(await guides.count() < 50);
    const first = guides.first();
    const name = await first.getAttribute('aria-label');
    await first.click();
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await page.getByRole('button', { name, exact: true }).waitFor({ state: 'detached' });
    await page.evaluate(() => scrollTo(0, 0));
    assert.equal(await page.getByRole('button', { name, exact: true }).getAttribute('aria-expanded'), 'true');
});
