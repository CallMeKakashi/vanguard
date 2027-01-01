// Games added to Steam by hand ("non-Steam games"). Steam's web API does not list them,
// so the desktop app reads them from Steam's own file.
export interface Shortcut {
    appid: number; name: string; exe: string; startDir: string; options: string; lastPlayed: number;
    /** `startDir` is this game's alone, as a store's install record says, however close to the drive it is. */
    ownFolder?: boolean;
    installed?: boolean;
}

type Entry = { [key: string]: string | number | Entry };

/** Steam's ids for shortcuts have the top bit set, which no store game has. */
export const isShortcutId = (appid: number) => appid >= 0x80000000;

/** Reads Steam's binary key/value format. Throws on anything it does not know. */
export function parseShortcuts(bytes: Uint8Array, hidden = false): Shortcut[] {
    let at = 0;
    const text = new TextDecoder();
    const string = () => {
        const end = bytes.indexOf(0, at);
        if (end < 0) throw new Error('shortcuts.vdf ends early');
        const s = text.decode(bytes.subarray(at, end));
        at = end + 1;
        return s;
    };
    const map = (): Entry => {
        const out: Entry = {};
        for (;;) {
            const type = bytes[at++];
            if (type === 8 || type === undefined) return out;
            const key = string().toLowerCase();
            if (type === 0) out[key] = map();
            else if (type === 1) out[key] = string();
            else if (type === 2) {
                out[key] = new DataView(bytes.buffer, bytes.byteOffset + at, 4).getUint32(0, true);
                at += 4;
            } else throw new Error(`shortcuts.vdf has an unknown type ${type}`);
        }
    };
    const unquote = (s: unknown) => String(s ?? '').replace(/^"(.*)"$/, '$1');
    return Object.values((map().shortcuts ?? {}) as Record<string, Entry>)
        .filter(s => s.appid && s.appname && (hidden || !s.ishidden))
        .map(s => ({
            appid: Number(s.appid), name: String(s.appname), exe: unquote(s.exe), startDir: unquote(s.startdir),
            options: String(s.launchoptions ?? ''), lastPlayed: Number(s.lastplaytime ?? 0),
        }));
}

/** Steam's address for starting a shortcut. */
export const shortcutUrl = (appid: number) => `steam://rungameid/${(BigInt(appid) << 32n) | 0x02000000n}`;

const plain = (s: string) => s.toLowerCase().replace(/\//g, '\\').replace(/"/g, '').replace(/\\+$/, '').trim();

// Windows' own programs are always running, so they say nothing about a game.
const system = /^[a-z]:\\windows(\\|$)/;
/** Programs that start a game and are not it. */
const starter = /\\(galaxyclient|upc|uplay|ealauncher|eadesktop|origin|battle\.net|steam|explorer|cmd|powershell|pwsh|wscript)\.exe$/;

/** Whether anything run from the shortcut's folder is this game. */
function ownsFolder(s: Shortcut, all: Shortcut[]) {
    const folder = plain(s.startDir);
    // Without a store's word for it, at least drive\a\b, so a whole drive or "Program Files" never counts.
    return !plain(s.options) && folder.split('\\').length > (s.ownFolder ? 1 : 2) && !system.test(folder)
        && !folder.endsWith('\\steam') && all.filter(x => plain(x.startDir) === folder).length === 1;
}

/** Whether `runningShortcuts` would see this game run. One that is not installed cannot be running. */
export function canTell(s: Shortcut, all: Shortcut[]) {
    const exe = plain(s.exe);
    return s.installed === false || ownsFolder(s, all) || (/^([a-z]:\\|\\)/.test(exe) && !system.test(exe) && !starter.test(exe));
}

/**
 * Which shortcuts are running. The program must match and, when the shortcut has launch options,
 * so must the command line: that tells apart games sharing an emulator or a store launcher.
 * A game started by a small launcher is found by the folder it runs from, if no other game shares it.
 */
export function runningShortcuts(shortcuts: Shortcut[], programs: [exe: string, args: string][]): number[] {
    return shortcuts.filter(s => {
        const exe = plain(s.exe), folder = plain(s.startDir), options = plain(s.options);
        const own = ownsFolder(s, shortcuts);
        return programs.some(([path, args]) => {
            const running = plain(path);
            if (system.test(running)) return false;
            if (running === exe) return !options || plain(args).includes(options);
            return own && running.startsWith(`${folder}\\`);
        });
    }).map(s => s.appid);
}

export interface Source {
    store: string;
    /** Epic's own name for the game, to find its install record. */
    epicApp?: string;
    /** The folder and game id of a repack launcher script. */
    launcher?: { folder: string; id: number };
}

/** Which store or launcher a shortcut goes through, as far as its own details say. */
export function sourceOf(s: Shortcut): Source {
    const all = `${s.exe} ${s.options} ${s.startDir}`;
    if (/com\.epicgames\.launcher:/i.test(all)) {
        const address = /com\.epicgames\.launcher:\/\/apps\/([^?&" ]+)/i.exec(all)?.[1] ?? '';
        return { store: 'Epic', epicApp: decodeURIComponent(address).split(':').pop() || undefined };
    }
    const script = /-File\s+"?([^"]*repack[^"]*)\\[^\\"]+\.ps1"?\s+(\d+)/i.exec(s.options);
    if (script) return { store: 'Repack', launcher: { folder: script[1], id: Number(script[2]) } };
    if (/repack/i.test(all)) return { store: 'Repack' };
    if (/shell:AppsFolder/i.test(s.options)) return { store: 'Microsoft Store' };
    const known = ([['GOG', /\\GOG (Galaxy|Games)\\|goggalaxy:/i], ['Ubisoft', /\\Ubisoft\\|uplay:/i], ['EA', /\\(EA Games|Electronic Arts)\\|origin2?:|link2ea:/i], ['Battle.net', /battle\.net|battlenet:/i]] as const)
        .find(([, pattern]) => pattern.test(all));
    return { store: known?.[0] ?? 'Non-Steam' };
}

/**
 * The collections made in Steam, by name, from its local copy of them. Lists from several accounts
 * are joined. Left out: Steam's Hidden list and dynamic collections, which hold a filter, not games.
 */
export function parseCollections(files: string[]): Map<string, Set<number>> {
    const out = new Map<string, Set<number>>();
    for (const file of files) {
        try {
            for (const [key, entry] of JSON.parse(file) as [string, { value?: string; is_deleted?: boolean }][]) {
                if (!key.startsWith('user-collections.') || key === 'user-collections.hidden' || entry.is_deleted || !entry.value) continue;
                const { name, added, filterSpec } = JSON.parse(entry.value) as { name?: string; added?: number[]; filterSpec?: unknown };
                if (!name || !added?.length || filterSpec) continue;
                const games = out.get(name) ?? new Set<number>();
                added.forEach(id => games.add(id));
                out.set(name, games);
            }
        } catch (error) {
            console.error(error);
        }
    }
    return new Map([...out].sort(([a], [b]) => a.localeCompare(b)));
}
