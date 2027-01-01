import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef } from 'react';
import { Game } from '../types';
import { autoSync, unseen } from './autosync';
import { desktop } from './desktop';
import { EpicInstall, localFolder, mergeRules, parseEpicInstalls, parseSaveRules, playtime, PlaytimeFile, rulesFor, SaveRule } from './device';
import { canTell, parseCollections, parseShortcuts, runningShortcuts, Shortcut, sourceOf } from './shortcuts';
import { readJson, useStored, write } from './store';

/** Per shortcut, when Shelf last saw it running. Its minutes are from before playtime had its own files. */
export const TIME_KEY = 'vanguard-shortcut-time';
type Times = Record<string, { minutes: number; last: number }>;

export const invoke = async <T,>(command: string, args?: Record<string, unknown>) =>
    (await import('@tauri-apps/api/core')).invoke<T>(command, args);

/** A see-through pixel, so a game without art is not looked up in the store. */
const NO_ART = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

type Found = Shortcut & { art: string; store: string; installed?: boolean; launcher?: { folder: string; id: number } };

interface Device { steamUsers: string[]; sync: string | null; saveBatch: string | null }

const usePlaytime = () => useQuery({ queryKey: ['playtime'], queryFn: () => invoke<PlaytimeFile[]>('playtime_files'), enabled: desktop, refetchInterval: 10 * 60_000 }).data;

/** JSON written by Windows tools, which may start with a byte order mark. */
function json<T>(text: string | null | undefined): T | undefined {
    try { return text ? JSON.parse(text.replace(/^\uFEFF/, '')) as T : undefined; } catch { return undefined; }
}

const exists = async (paths: string[]) => invoke<boolean[]>('files_exist', { paths });
const folderOf = (path: string) => path.replace(/[\\/][^\\/]*$/, '');

/**
 * Finds each game's real program, so it can be timed and marked as installed or not.
 * A store or repack launcher is not the game: it stays open without one, so it is never timed.
 */
async function resolve(s: Shortcut, epic: EpicInstall[] | undefined): Promise<Omit<Found, 'art'>> {
    const { store, epicApp, launcher } = sourceOf(s);
    const untimed = { ...s, store, exe: '', options: '', startDir: '' };
    if (store === 'Epic') {
        const found = epic?.find(m => m.artifactId === epicApp);
        const there = !!found && (await exists([found.dir]))[0];
        return { ...untimed, startDir: there ? found.dir : '', ownFolder: there, installed: epic && epicApp ? there : undefined };
    }
    if (launcher) {
        const [games, state] = await invoke<[string | null, string | null]>('launcher_files', { folder: launcher.folder, appid: launcher.id });
        const exe = json<{ appid: number; exe?: string }[]>(games)?.find(g => g.appid === launcher.id)?.exe
            || json<{ exe?: string }>(state)?.exe;
        const installed = games === null ? undefined : !!exe && (await exists([exe]))[0];
        return installed ? { ...s, store, exe: exe!, options: '', startDir: folderOf(exe!), installed, launcher } : { ...untimed, installed, launcher };
    }
    // Only a full path to a program of its own says whether the game is there.
    const own = /^([a-z]:\\|\/)/i.test(s.exe) && !/^[a-z]:\\windows\\/i.test(s.exe);
    return { ...s, store, installed: own ? (await exists([s.exe]))[0] : undefined };
}

/** Kept between reads, so a list that has not changed stays the same list. */
const artOf = new Map<number, string>();

async function art(appid: number) {
    if (!artOf.has(appid)) {
        const bytes = await invoke<ArrayBuffer>('steam_art', { appid }).catch(() => undefined);
        if (!bytes?.byteLength) return NO_ART;
        artOf.set(appid, URL.createObjectURL(new Blob([bytes])));
    }
    return artOf.get(appid)!;
}

async function read(): Promise<Found[]> {
    const files = await invoke<number[][]>('steam_shortcuts');
    const all = files.flatMap(f => {
        try { return parseShortcuts(new Uint8Array(f)); } catch (error) { console.error(error); return []; }
    });
    const installs = await invoke<string | null>('epic_installs');
    const epic = installs === null ? undefined : parseEpicInstalls(installs);
    return Promise.all([...new Map(all.map(s => [s.appid, s])).values()].map(async s => ({ ...await resolve(s, epic), art: await art(s.appid) })));
}

// Read again each minute, also while in the tray: a game installed or added meanwhile must be seen running.
export const useRead = () => useQuery({ queryKey: ['shortcuts'], queryFn: read, enabled: desktop, staleTime: Infinity, refetchInterval: 60_000, refetchIntervalInBackground: true });

/** What this computer has for the non-Steam games, and their real folders. */
export function useDevice() {
    const { data: shortcuts } = useRead();
    const { data: device } = useQuery({ queryKey: ['device'], queryFn: () => invoke<Device>('device_info'), enabled: desktop });
    const { data: shared } = useQuery({ queryKey: ['save-rules'], queryFn: sharedRules, enabled: desktop });
    return useMemo(() => device && shortcuts && shared && {
        ...device, shortcuts, rules: mergeRules(shared, parseSaveRules(device.saveBatch ?? ''), shortcuts),
    }, [device, shortcuts, shared]);
}

/** Fails, rather than reading as none, when the file is there but cannot be read: it must not be replaced. */
const sharedRules = async () => {
    const text = await invoke<string | null>('save_rules');
    return text ? JSON.parse(text) as SaveRule[] : [];
};

export interface SyncReport {
    push: string[]; pull: string[]; remove_synced: string[]; remove_local: string[]; conflicts: string[];
    first: boolean; applied: boolean;
}

/** One rule with its folder on this PC. */
export interface Save extends SaveRule { local: string }

const savesOf = (rules: SaveRule[], games: Shortcut[], game: Shortcut): Save[] =>
    rulesFor(rules, game.name, game.startDir).flatMap(r => {
        const local = localFolder(r, games);
        return local ? [{ ...r, local }] : [];
    });

export const syncSave = (save: Save, apply: boolean, keep?: 'local' | 'synced') =>
    invoke<SyncReport>('save_sync', { name: save.name, folder: save.local, keep: keep ?? null, apply });

const runningNow = async (all: Shortcut[]) => runningShortcuts(all, await invoke<[string, string][]>('running_programs'));

/** Whether a game is running; nothing when Shelf has no way to see it. */
export async function isRunning(appid: number): Promise<boolean | undefined> {
    const all = await read();
    const game = all.find(s => s.appid === appid);
    if (!game) return;
    return (await runningNow(all)).includes(appid) || (canTell(game, all) ? false : undefined);
}

/** One pass at a time, so a game about to start never meets a pass already writing its saves. */
let queue: Promise<unknown> = Promise.resolve();
/** Games just started from Shelf, whose programs may not show yet. */
const launched = new Map<number, number>();

function syncSaves(games: Shortcut[], all: Shortcut[], leftAlone?: (game: Shortcut) => boolean): Promise<number[]> {
    const pass = queue.then(async () => {
        const rules = mergeRules(await sharedRules(), parseSaveRules((await invoke<Device>('device_info')).saveBatch ?? ''), all);
        return autoSync(games, all, {
            running: () => runningNow(all),
            saves: game => savesOf(rules, all, game),
            sync: syncSave,
        }, leftAlone);
    });
    queue = pass.catch(() => {});
    return pass;
}

let syncOne: ((appid: number) => Promise<number[]>) | undefined;

/** Syncs before a game starts. False when the player would rather not start it. */
export async function beforeLaunch(appid: number): Promise<boolean> {
    launched.set(appid, Date.now());
    const conflicts = await syncOne?.(appid).catch(error => (console.error(error), [appid]));
    return !conflicts?.length || await window.confirm("This game's saves couldn't be synced. See its page in Shelf. Play anyway?");
}

/** Each save folder of one game, with when it and its synced copy last changed. */
export function useSaves(appid: number) {
    const device = useDevice();
    const game = device?.shortcuts.find(s => s.appid === appid);
    const rules = device && game ? savesOf(device.rules, device.shortcuts, game) : [];
    const synced = rules.map(r => `${device!.sync}\\GameSaves\\${r.name}`);
    const { data } = useQuery({
        queryKey: ['saves', appid, rules],
        queryFn: () => invoke<(number | null)[]>('folders_changed', { folders: [...rules.map(r => r.local), ...synced] }),
        enabled: rules.length > 0,
    });
    return {
        device, game,
        saves: rules.map((r, i) => ({ ...r, here: data?.[i], synced: data?.[rules.length + i] })),
        checked: !!data,
    };
}

const NONE = new Map<string, Set<number>>();

/** The collections made in the Steam app, read only; none in the browser. */
export function useCollections() {
    return useQuery({ queryKey: ['collections'], queryFn: async () => parseCollections(await invoke<string[]>('steam_collections')), enabled: desktop, staleTime: Infinity }).data ?? NONE;
}

/** Steam games installed on this computer, or nothing when that cannot be told. */
export function useSteamInstalled() {
    return useQuery({ queryKey: ['installed'], queryFn: async () => new Set(await invoke<number[]>('steam_installed')), enabled: desktop, staleTime: Infinity }).data;
}

/** Where each game was last seen installed, to find the older script's hours after it is removed. */
const FOLDERS_KEY = 'vanguard-shortcut-folders';

export function useShortcutGames(): Game[] {
    const { data } = useRead();
    const files = usePlaytime();
    const raw = useStored(TIME_KEY);
    return useMemo(() => {
        const times: Times = raw ? readJson<Times>(TIME_KEY, {}) : {};
        const folders = readJson<Record<number, string>>(FOLDERS_KEY, {});
        return (data ?? []).map(s => {
            const counted = playtime(files ?? [], s.name, s.startDir || folders[s.appid] || '');
            return {
                appid: s.appid, name: s.name, custom_header: s.art, shortcut: true, store: s.store, installed: s.installed,
                playtime_forever: counted.minutes,
                rtime_last_played: Math.max(s.lastPlayed, times[s.appid]?.last ?? 0, Date.parse(counted.last) / 1000 || 0),
            };
        });
    }, [data, files, raw]);
}

const MOVED_KEY = 'vanguard-playtime-moved';
const today = () => new Date().toLocaleDateString('sv'); // yyyy-mm-dd, local time

/** Every minute, adds a minute to each non-Steam game that is running, in this PC's playtime file. */
export function useShortcutClock() {
    const { data } = useRead();
    const client = useQueryClient();
    const games = useRef<Found[]>([]);
    const ready = !!data?.length;
    useEffect(() => {
        games.current = data ?? [];
        if (!data?.length) return;
        const folders = { ...readJson<Record<number, string>>(FOLDERS_KEY, {}) };
        for (const s of data) if (s.startDir) folders[s.appid] = s.startDir;
        write(FOLDERS_KEY, folders);
    }, [data]);
    useEffect(() => {
        if (!desktop || !ready) return;
        syncOne = appid => syncSaves(games.current.filter(s => s.appid === appid), games.current);
        const syncAll = (some: Shortcut[]) => {
            const unknown = unseen(games.current);
            const justStarted = (s: Shortcut) => Date.now() - (launched.get(s.appid) ?? 0) < 3 * 60_000;
            return syncSaves(some, games.current, s => unknown(s) || justStarted(s))
                .then(() => client.invalidateQueries({ queryKey: ['saves'] })).catch(e => console.error(e));
        };
        // Brings in what other PCs saved, also for games started from Steam.
        syncAll(games.current);
        const pulls = setInterval(() => syncAll(games.current), 10 * 60_000);
        let wasRunning: number[] = [];
        const save = async (rows: [string, string, number][]) => {
            await invoke('playtime_add', { rows });
            await client.invalidateQueries({ queryKey: ['playtime'] });
        };
        // Hours counted before playtime had files are moved over once, under a date nothing else uses.
        if (!localStorage.getItem(MOVED_KEY)) {
            const times = readJson<Times>(TIME_KEY, {});
            const rows = games.current.flatMap(s => times[s.appid]?.minutes ? [[`0000-${today()}`, s.name, times[s.appid].minutes] as [string, string, number]] : []);
            write(MOVED_KEY, 'yes');
            if (rows.length) save(rows).catch(e => { localStorage.removeItem(MOVED_KEY); console.error(e); });
        }
        const tick = async () => {
            const data = games.current;
            const running = await runningNow(data);
            const closed = data.filter(s => wasRunning.includes(s.appid) && !running.includes(s.appid));
            wasRunning = running;
            if (closed.length) syncAll(closed);
            if (!running.length) return;
            const times = readJson<Times>(TIME_KEY, {});
            for (const id of running) times[id] = { minutes: times[id]?.minutes ?? 0, last: Math.floor(Date.now() / 1000) };
            write(TIME_KEY, times);
            await save(data.filter(s => running.includes(s.appid)).map(s => [today(), s.name, 1]));
        };
        const stop = import('@tauri-apps/api/event').then(({ listen }) => listen('minute', () => { tick().catch(e => console.error(e)); }));
        return () => { clearInterval(pulls); syncOne = undefined; stop.then(unlisten => unlisten()); };
    }, [ready, client]);
}
