// What this computer has for the non-Steam games: Epic installs, save folders and tracked hours.

export interface EpicInstall { artifactId: string; dir: string; complete?: boolean }

/** Epic's installations.jsonl: one JSON object a line, after a header line. Only finished installs. */
export function parseEpicInstalls(text: string): EpicInstall[] {
    return text.split('\n').flatMap(line => {
        try {
            const m = JSON.parse(line.replace(/^\uFEFF/, '')) as EpicInstall;
            return m.complete && m.artifactId && m.dir ? [m] : [];
        } catch { return []; }
    });
}

/** `game` is the shortcut a rule was made for; `<game>` in its folder is that game's own folder. */
export interface SaveRule { name: string; folder: string; game?: string }

const entities: Record<string, string> = { '&amp;': '&', '&apos;': "'", '&quot;': '"', '&lt;': '<', '&gt;': '>' };

/** The folder pairs of a FreeFileSync batch file. The left side is the game's own folder; the right one names the game. */
export function parseSaveRules(xml: string): SaveRule[] {
    const plain = (s: string) => s.replace(/&(amp|apos|quot|lt|gt);/g, e => entities[e]);
    return [...xml.matchAll(/<Pair>\s*<Left>([^<]+)<\/Left>\s*<Right>([^<]+)<\/Right>/g)]
        .map(([, left, right]) => ({ folder: plain(left), name: plain(right).split('\\').pop()! }));
}

const key = (s: string) => s.replace(/\(.*?\)/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');

/** A folder as every PC can read it: one inside the game's own folder is written from `<game>`. */
export function portable(folder: string, gameFolder: string): SaveRule['folder'] {
    const root = gameFolder.replace(/\\+$/, '');
    const inside = root.split('\\').length > 1 && folder.toLowerCase().startsWith(`${root.toLowerCase()}\\`);
    return inside ? `<game>${folder.slice(root.length)}` : folder;
}

/** A path inside a user's folder, written so any PC and user name can read it. */
export const portablePath = (path: string) => path.replace(/^[a-z]:\\Users\\(?!Public\\)[^\\]+(?=\\|$)/i, '%USERPROFILE%');

/** The folder on this PC; nothing when it hangs on a game that is not here. */
export function localFolder(rule: SaveRule, games: { name: string; startDir: string }[]): string | undefined {
    if (!rule.folder.startsWith('<game>')) return rule.folder;
    const root = games.find(g => g.name.toLowerCase() === rule.game?.toLowerCase())?.startDir.replace(/\\+$/, '');
    return root ? `${root}${rule.folder.slice(6)}` : undefined;
}

/** The shared rules, then those of the batch file that the shared ones do not name yet. */
export function mergeRules(shared: SaveRule[], batch: SaveRule[], games: { name: string; startDir: string }[]): SaveRule[] {
    const added = batch.filter(b => !shared.some(s => s.name === b.name)).map(b => {
        const game = games.find(g => portable(b.folder, g.startDir) !== b.folder);
        return game ? { ...b, game: game.name, folder: portable(b.folder, game.startDir) } : b;
    });
    // A rule saved with one PC's user name would point nowhere on another.
    // Only a rule's own fields: an extra one read from the file would change the list with every sync.
    return [...shared, ...added].map(({ name, folder, game }) => ({ name, folder: portablePath(folder), ...(game && { game }) }));
}

/** A name Windows accepts for a folder. */
export const folderName = (name: string) => name.replace(/[<>:"/\\|?*]/g, '').replace(/[. ]+$/, '').trim();

/** The save folders of one game: those inside its own folder, or named like it. */
// ponytail: names are matched loosely ("Jackbox" for every Jackbox pack); phase 3 stores the game's id with each rule.
export function rulesFor(rules: SaveRule[], name: string, gameFolder: string): SaveRule[] {
    const game = key(name), folder = portablePath(gameFolder).toLowerCase().replace(/\\+$/, '');
    return rules.filter(r => {
        if (r.game) return r.game.toLowerCase() === name.toLowerCase();
        const rule = key(r.name);
        return (folder.split('\\').length > 2 && r.folder.toLowerCase().startsWith(`${folder}\\`))
            || (!!rule && !!game && (game.includes(rule) || rule.includes(game)));
    });
}

export interface PlaytimeFile { pc: string; shelf: boolean; text: string }

/**
 * One game's minutes over every PC, and the last day it was played. Shelf's rows name the game; the older
 * script's name its folder, or the game when its folder is not known here. Both may have counted the same
 * day on a PC, so the larger of the two is taken.
 *
 * Shelf's hours from before it had files are dated `0000-<the day they were moved>`. The script may have
 * counted those same sessions, on days Shelf has no row for, so only what goes beyond them is added.
 */
export function playtime(files: PlaytimeFile[], name: string, gameFolder: string): { minutes: number; last: string } {
    const game = name.toLowerCase(), folders = gameFolder.toLowerCase().split('\\').filter(Boolean).slice(1);
    const days = new Map<string, { pc: string; date: string; shelf: number; script: number }>();
    const moved = new Map<string, { minutes: number; until: string }>();
    let last = '';
    for (const file of files) {
        const pc = file.pc.toLowerCase();
        for (const line of file.text.split('\n')) {
            const row = /^"?([\d-]+)"?,"?(.*?)"?,"?(\d+)"?\r?$/.exec(line);
            if (!row) continue;
            const [, date, title, minutes] = row;
            const found = title.replace(/""/g, '"').toLowerCase();
            const ours = file.shelf ? found === game : folders.length ? folders.includes(found) : !!key(found) && key(found) === key(game);
            if (!ours) continue;
            if (file.shelf && date.startsWith('0000')) {
                const until = date === '0000-00-00' ? '9999' : date.slice(5);
                moved.set(pc, { minutes: (moved.get(pc)?.minutes ?? 0) + Number(minutes), until });
                continue;
            }
            const day = days.get(`${pc} ${date}`) ?? { pc, date, shelf: 0, script: 0 };
            day[file.shelf ? 'shelf' : 'script'] += Number(minutes);
            days.set(`${pc} ${date}`, day);
            if (date > last) last = date;
        }
    }
    let total = [...days.values()].reduce((sum, d) => sum + Math.max(d.shelf, d.script), 0);
    for (const [pc, old] of moved) {
        const counted = [...days.values()].filter(d => d.pc === pc && !d.shelf && d.date <= old.until).reduce((sum, d) => sum + d.script, 0);
        total += Math.max(0, old.minutes - counted);
    }
    return { minutes: total, last };
}

/** The top folders games were found in, such as D:\Games. Windows' own and program folders do not count. */
export function gameFolders(folders: string[]): string[] {
    const found = folders.flatMap(f => /^[a-z]:\\[^\\]+(?=\\)/i.exec(f)?.[0] ?? [])
        .filter(f => !/\\(windows|users|program files( \(x86\))?|programdata)$/i.test(f));
    return [...new Map(found.map(f => [f.toLowerCase(), f])).values()].sort((a, b) => a.localeCompare(b));
}
