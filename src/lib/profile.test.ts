import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildProfile, planSetup, programs, setupChange } from './profile.ts';

const shortcut = (appid: number, name: string, exe: string, options = '') =>
    ({ appid, name, exe, startDir: exe.replace(/\\[^\\]*$/, ''), options, lastPlayed: 0 });

describe('shared library', () => {
    const games = [
        shortcut(1, 'Here', 'D:\\Games\\Here\\here.exe'),
        shortcut(2, 'Moved', 'F:\\Games\\Moved\\moved.exe'),
        shortcut(3, 'Gone', 'E:\\Gone\\gone.exe'),
        shortcut(4, 'Repacked', 'C:\\Windows\\powershell.exe', '-File "F:\\RepackLauncher\\play.ps1" 7'),
        shortcut(5, 'Saved', 'C:\\Users\\Ann\\AppData\\Local\\Saved\\s.exe'),
    ];
    const collections = new Map([['Horror', new Set([1, 2, 3])], ['Not Installed', new Set([3])]]);
    const real = new Map([[4, { exe: 'D:\\Games\\Repacked\\r.exe', startDir: 'D:\\Games\\Repacked' }]]);
    const profile = buildProfile([], games, collections, real);

    it('saves the real program and paths any user can read', () => {
        assert.deepEqual([profile[3].exe, profile[3].options], ['D:\\Games\\Repacked\\r.exe', '']);
        assert.equal(profile[4].exe, '%USERPROFILE%\\AppData\\Local\\Saved\\s.exe');
        assert.deepEqual(profile[2].collections, ['Horror']);
        // A PC without the repack keeps what the other one saved.
        assert.equal(buildProfile(profile, games, collections, new Map())[3].exe, 'D:\\Games\\Repacked\\r.exe');
    });

    it('adds only what is found and leaves what is here', () => {
        const located = new Map([['F:\\Games\\Moved\\moved.exe', 'D:\\Games\\Moved\\moved.exe']]);
        const setup = planSetup(profile, [{ ...games[0], appid: 9 }], located, []);
        assert.ok(programs(profile).includes('E:\\Gone\\gone.exe'));
        assert.deepEqual(setup.here.map(g => g.appid), [9]);
        assert.deepEqual(setup.add.map(g => [g.name, g.startDir]), [['Moved', 'D:\\Games\\Moved']]);
        assert.deepEqual(setup.missing.map(m => m.game.name), ['Gone', 'Repacked', 'Saved']);
        const change = setupChange(setup, ['x\\shelf-art\\2p.png', 'x\\shelf-art\\9p.png', 'x\\shelf-art\\3_icon.ico']);
        assert.deepEqual(change.art, [{ appid: 2, kind: 'p', from: 'x\\shelf-art\\2p.png' }]);
        assert.deepEqual(change.collections, [{ name: 'Horror', add: [2, 9], remove: [] }]);
        assert.equal(change.upsert[0].exe, '"D:\\Games\\Moved\\moved.exe"');
    });
});
