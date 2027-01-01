// The library shared between PCs: which non-Steam games there are, and setting them up on another one.
import { EpicInstall, portablePath } from './device';
import { Shortcut, sourceOf } from './shortcuts';

export interface ProfileGame { appid: number; name: string; exe: string; startDir: string; options: string; collections: string[] }

/** Worked out on each PC, or never to be changed. */
const OWN = /^(not installed|do not touch)$/i;

/**
 * This PC's games over what the other PCs saved. `real` holds the program behind a launcher script,
 * which another PC does not have. A game whose program is not known here keeps what was saved.
 */
// ponytail: a game removed on every PC stays listed; setting up only adds the ones it can find.
export function buildProfile(saved: ProfileGame[], games: Shortcut[], collections: Map<string, Set<number>>, real: Map<number, { exe: string; startDir: string }>): ProfileGame[] {
    const out = new Map(saved.map(g => [g.name.toLowerCase(), g]));
    for (const game of games) {
        const known = out.get(game.name.toLowerCase());
        const script = !!sourceOf(game).launcher;
        const found = script ? real.get(game.appid) : game;
        const program = found?.exe
            ? { exe: portablePath(found.exe), startDir: portablePath(found.startDir), options: script ? '' : game.options }
            : { exe: known?.exe ?? '', startDir: known?.startDir ?? '', options: known?.options ?? '' };
        out.set(game.name.toLowerCase(), {
            appid: game.appid, name: game.name, ...program,
            collections: [...collections].filter(([name, ids]) => !OWN.test(name) && ids.has(game.appid)).map(([name]) => name),
        });
    }
    return [...out.values()];
}

export interface Setup {
    add: ProfileGame[];
    /** Already a shortcut here; `appid` is the one it has here. */
    here: ProfileGame[];
    missing: { game: ProfileGame; why: string }[];
}

const isPath = (exe: string) => /^(%|[a-z]:\\)/i.test(exe);
const isWindows = (exe: string) => /^[a-z]:\\windows\\/i.test(exe);

/** The programs to look for on this PC. */
export const programs = (games: ProfileGame[]) => games.filter(g => isPath(g.exe) && !isWindows(g.exe)).map(g => g.exe);

const quote = (s: string) => s && `"${s}"`;

/**
 * What setting up this PC would do. `located` holds where programs were found, by the path saved for them;
 * `epic` the games Epic has installed here.
 */
export function planSetup(profile: ProfileGame[], mine: Shortcut[], located: Map<string, string>, epic: EpicInstall[]): Setup {
    const setup: Setup = { add: [], here: [], missing: [] };
    for (const game of profile) {
        const have = mine.find(s => s.appid === game.appid) ?? mine.find(s => s.name.toLowerCase() === game.name.toLowerCase());
        if (have) { setup.here.push({ ...game, appid: have.appid }); continue; }
        const { store, epicApp } = sourceOf({ ...game, lastPlayed: 0 });
        const skip = (why: string) => setup.missing.push({ game, why });
        const exe = located.get(game.exe) ?? (isPath(game.exe) ? undefined : game.exe);
        if (store === 'Epic' && !epic.some(e => e.artifactId === epicApp)) skip('Epic has not installed it here');
        else if (!game.exe) skip('Shelf never saw it installed');
        else if (isWindows(game.exe)) skip('Windows starts it, so Shelf cannot tell whether it is here');
        else if (!exe) skip(store === 'Epic' ? 'Not found: Epic Games Launcher' : `Not found: ${game.exe}`);
        else {
            // The folder moved with the program: the same tail under another drive or user.
            // A file picked by hand may not end the same way; then it starts from its own folder.
            const tail = game.exe.slice(game.startDir.replace(/\\$/, '').length).toLowerCase();
            const inside = tail.startsWith('\\') && game.exe.toLowerCase() === game.startDir.replace(/\\$/, '').toLowerCase() + tail;
            const startDir = inside && exe.toLowerCase().endsWith(tail) ? exe.slice(0, -tail.length)
                : located.has(game.exe) ? exe.replace(/\\[^\\]*$/, '') : game.startDir;
            setup.add.push({ ...game, exe, startDir });
        }
    }
    return setup;
}

/** The change for Steam: new shortcuts with their art, and everyone's collections. */
export function setupChange(setup: Setup, art: string[]) {
    const added = new Set(setup.add.map(g => g.appid));
    const games = [...setup.add, ...setup.here];
    return {
        fillIcons: true,
        upsert: setup.add.map(g => ({ appid: g.appid, name: g.name, exe: quote(g.exe), startDir: quote(g.startDir), options: g.options })),
        // Games already here keep their own art.
        art: art.flatMap(from => {
            const file = /(\d+)(p|_hero|_logo|_icon)?\.(png|jpe?g|ico|webp)$/i.exec(from);
            return file && added.has(Number(file[1])) ? [{ appid: Number(file[1]), kind: file[2] ?? '', from }] : [];
        }),
        collections: [...new Set(games.flatMap(g => g.collections))].filter(name => !OWN.test(name))
            .map(name => ({ name, add: games.filter(g => g.collections.includes(name)).map(g => g.appid), remove: [] })),
    };
}
