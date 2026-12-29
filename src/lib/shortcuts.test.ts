import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCollections, parseShortcuts, runningShortcuts, Shortcut, shortcutUrl, sourceOf } from './shortcuts.ts';

const z = (s: string) => [...new TextEncoder().encode(s), 0];
const str = (k: string, v: string) => [1, ...z(k), ...z(v)];
const int = (k: string, v: number) => [2, ...z(k), v & 255, (v >>> 8) & 255, (v >>> 16) & 255, v >>> 24];

test('reads Steam\'s shortcuts file, leaving out hidden entries', () => {
    const entry = (i: string, ...fields: number[][]) => [0, ...z(i), ...fields.flat(), 8];
    const bytes = new Uint8Array([0, ...z('shortcuts'),
        ...entry('0', int('appid', 0x9abcdef0), str('AppName', 'Bloodborne'), str('Exe', '"C:\\Emu\\emu.exe"'),
            str('StartDir', '"C:\\Emu\\"'), str('LaunchOptions', '-g bb'), int('LastPlayTime', 100), int('IsHidden', 0)),
        ...entry('1', int('appid', 0x80000001), str('appname', 'Secret'), int('IsHidden', 1)),
        8, 8]);
    assert.deepEqual(parseShortcuts(bytes), [{ appid: 0x9abcdef0, name: 'Bloodborne', exe: 'C:\\Emu\\emu.exe', startDir: 'C:\\Emu\\', options: '-g bb', lastPlayed: 100 }]);
    assert.deepEqual(parseShortcuts(new Uint8Array([0, ...z('shortcuts'), 8, 8])), []);
    assert.throws(() => parseShortcuts(new Uint8Array([7, ...z('x')])));
    assert.equal(shortcutUrl(0x80000000), 'steam://rungameid/9223372036888330240');
});

test('running games are matched by program, options and own folder', () => {
    const s = (appid: number, exe: string, startDir: string, options = ''): Shortcut => ({ appid, name: '', exe, startDir, options, lastPlayed: 0 });
    const list = [
        s(1, 'C:\\Emu\\emu.exe', 'C:\\Emu', '-g "one"'),
        s(2, 'C:\\Emu\\emu.exe', 'C:\\Emu', '-g two'),
        s(3, 'D:\\Games\\Three\\launcher.exe', 'D:\\Games\\Three\\'),
        s(4, 'C:\\Windows\\explorer.exe', 'C:\\Windows'),
        s(5, 'D:\\Five.exe', 'D:\\'),
    ];
    assert.deepEqual(runningShortcuts(list, [
        ['c:\\emu\\EMU.exe', '-g one'],
        ['D:\\Games\\Three\\bin\\game.exe', ''],
        ['C:\\Windows\\explorer.exe', ''],
        ['D:\\Other\\other.exe', ''],
    ]), [1, 3]);
});

test('tells the store or launcher from the shortcut', () => {
    const s = (exe: string, options = '') => sourceOf({ appid: 1, name: '', exe, startDir: '', options, lastPlayed: 0 });
    assert.deepEqual(s('C:\\Epic\\EpicGamesLauncher.exe', 'com.epicgames.launcher://apps/ns%3Acat%3AFig?action=launch'), { store: 'Epic', epicApp: 'Fig' });
    assert.deepEqual(s('C:\\Windows\\System32\\conhost.exe', '--headless powershell.exe -File "F:\\Games\\RepackLauncher\\play.ps1" 3000001001'),
        { store: 'Repack', launcher: { folder: 'F:\\Games\\RepackLauncher', id: 3000001001 } });
    assert.equal(s('C:\\Windows\\explorer.exe', 'shell:AppsFolder\\Microsoft.X!Game').store, 'Microsoft Store');
    assert.equal(s('D:\\GOG Games\\A\\a.exe').store, 'GOG');
    assert.equal(s('D:\\Games\\A\\a.exe').store, 'Non-Steam');
});

test('reads Steam collections, joining accounts', () => {
    const c = (id: string, value: object, extra = {}) => [`user-collections.${id}`, { value: JSON.stringify(value), ...extra }];
    const one = JSON.stringify([c('a', { name: 'Horror', added: [1, 2] }), c('hidden', { name: 'Hidden', added: [3] }),
        c('b', { name: 'Gone', added: [4] }, { is_deleted: true }), c('d', { name: 'Smart', added: [], filterSpec: {} })]);
    const two = JSON.stringify([c('z', { name: 'Horror', added: [2, 5] })]);
    assert.deepEqual(parseCollections([one, two, 'broken']), new Map([['Horror', new Set([1, 2, 5])]]));
});
