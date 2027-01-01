import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gameFolders, folderName, localFolder, mergeRules, parseEpicInstalls, parseSaveRules, portable, rulesFor, playtime } from './device.ts';
import { canTell, parseShortcuts, runningShortcuts } from './shortcuts.ts';

test('reads only finished Epic installs', () => {
    const text = ['{"version":1,"entries":2}', '{"artifactId":"a","complete":true,"dir":"D:\\\\Games\\\\A"}', '{"artifactId":"b","complete":false,"dir":"D:\\\\B"}', ''].join('\r\n');
    assert.deepEqual(parseEpicInstalls(text).map(m => m.artifactId), ['a']);
});

test('finds a game\'s save folders by name or by its own folder', () => {
    const rules = parseSaveRules(`<Pair><Left>%AppData%\\Larian\\Baldur&apos;s Gate 3</Left>
        <Right>%UserProfile%\\iCloudDrive\\GameSaves\\Baldurs Gate 3</Right></Pair>
        <Pair><Left>D:\\Games\\Emu\\user\\save</Left><Right>X\\Zelda</Right></Pair>`);
    assert.equal(rules[0].folder, "%AppData%\\Larian\\Baldur's Gate 3");
    assert.deepEqual(rulesFor(rules, "Baldur's Gate 3", '').map(r => r.name), ['Baldurs Gate 3']);
    assert.deepEqual(rulesFor(rules, 'Ocarina', 'D:\\Games\\Emu\\').map(r => r.name), ['Zelda']);
    assert.deepEqual(rulesFor(rules, 'Other', 'D:\\'), []);
});

test('adds up every PC without counting a day twice', () => {
    const csv = (...rows: string[]) => ['"date","game","minutes"', ...rows, ''].join('\r\n');
    const script = { pc: 'one', shelf: false, text: csv('"2027-01-01","FooDir","5"', '"2027-01-02","Bar","9"') };
    const shelf = { pc: 'ONE', shelf: true, text: csv('"2027-01-01","Foo","7"', '"0000-00-00","Foo","100"') };
    const other = { pc: 'two', shelf: true, text: csv('"2027-01-01","Foo","2"') };
    assert.deepEqual(playtime([script, shelf, other], 'Foo', 'D:\\Games\\FooDir\\bin'), { minutes: 109, last: '2027-01-01' });
    assert.equal(playtime([script], 'Foo', '').minutes, 0);
});

test('names the top game folders', () => {
    assert.deepEqual(gameFolders(['D:\\Games\\A', 'd:\\games\\B\\bin', 'C:\\Program Files\\C', 'F:\\SteamLibrary\\steamapps', '']), ['d:\\games', 'F:\\SteamLibrary']);
});

test('writes save folders so another PC can read them', () => {
    const games = [{ name: 'Emu Game', startDir: 'D:\\Games\\Emu\\' }];
    assert.equal(portable('d:\\games\\emu\\user\\save', games[0].startDir), '<game>\\user\\save');
    assert.equal(portable('%AppData%\\X', games[0].startDir), '%AppData%\\X');
    const [rule] = mergeRules([], [{ name: 'Zelda', folder: 'D:\\Games\\Emu\\save' }], games);
    assert.deepEqual(rule, { name: 'Zelda', game: 'Emu Game', folder: '<game>\\save' });
    assert.equal(localFolder(rule, [{ name: 'emu game', startDir: 'E:\\E' }]), 'E:\\E\\save');
    assert.equal(localFolder(rule, []), undefined);
    assert.equal(mergeRules([rule], [{ name: 'Zelda', folder: 'x' }], games).length, 1);
    assert.equal(folderName("Castlevania: Belmont's Curse."), "Castlevania Belmont's Curse");
});

test('rules do not keep a user name, and old hours are not counted twice', () => {
    const [rule] = mergeRules([{ name: 'A', folder: 'C:\\Users\\Ann\\AppData\\A' }], [], []);
    assert.equal(rule.folder, '%USERPROFILE%\\AppData\\A');
    assert.deepEqual(mergeRules([{ name: 'B', folder: 'D:\\B', here: 1 } as never], [], []), [{ name: 'B', folder: 'D:\\B' }]);
    const script = { pc: 'X', shelf: false, text: '"2026-12-01","Game Dir","600"' };
    const shelf = (moved: string) => ({ pc: 'x', shelf: true, text: `"${moved}","Game","700"` });
    assert.equal(playtime([script, shelf('0000-2027-01-01')], 'Game', 'D:\\Games\\Game Dir').minutes, 700);
    // Days the script counted after the move are separate sessions.
    assert.equal(playtime([script, shelf('0000-2026-11-01')], 'Game', 'D:\\Games\\Game Dir').minutes, 1300);
    // With no folder known, the script's name for it is matched to the game's.
    assert.equal(playtime([script], 'Game Dir', '').minutes, 600);
});

test('a hidden shortcut is read when asked, and unseen games are told apart', () => {
    const bytes = new TextEncoder().encode('\0shortcuts\0\x000\0\x02appid\0abcd\x01appname\0H\0\x02IsHidden\0\x01\0\0\0\x08\x08\x08');
    assert.deepEqual([parseShortcuts(bytes).length, parseShortcuts(bytes, true).length], [0, 1]);
    const s = { appid: 1, name: 'H', exe: '', startDir: 'D:\\Hades', options: '', lastPlayed: 0 };
    assert.equal(canTell(s, [s]), false);
    assert.equal(canTell({ ...s, ownFolder: true }, [s]), true);
    assert.deepEqual(runningShortcuts([{ ...s, ownFolder: true }], [['D:\\Hades\\x64\\h.exe', '']]), [1]);
});
