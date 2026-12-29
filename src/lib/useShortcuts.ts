import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import { Game } from '../types';
import { desktop } from './desktop';
import { parseCollections, parseShortcuts, runningShortcuts, Shortcut, sourceOf } from './shortcuts';
import { readJson, useStored, write } from './store';

/** Minutes played and last seen running, per shortcut, as counted by Shelf. */
export const TIME_KEY = 'vanguard-shortcut-time';
type Times = Record<string, { minutes: number; last: number }>;

const invoke = async <T,>(command: string, args?: Record<string, unknown>) =>
    (await import('@tauri-apps/api/core')).invoke<T>(command, args);

/** A see-through pixel, so a game without art is not looked up in the store. */
const NO_ART = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

type Found = Shortcut & { art: string; store: string; installed?: boolean };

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
async function resolve(s: Shortcut, epic: { AppName: string; InstallLocation: string }[] | undefined): Promise<Omit<Found, 'art'>> {
    const { store, epicApp, launcher } = sourceOf(s);
    const untimed = { ...s, store, exe: '', options: '', startDir: '' };
    if (store === 'Epic') {
        const found = epic?.find(m => m.AppName === epicApp);
        return { ...untimed, startDir: found?.InstallLocation ?? '', installed: epic && epicApp ? !!found : undefined };
    }
    if (launcher) {
        const [games, state] = await invoke<[string | null, string | null]>('launcher_files', { folder: launcher.folder, appid: launcher.id });
        const exe = json<{ appid: number; exe?: string }[]>(games)?.find(g => g.appid === launcher.id)?.exe
            || json<{ exe?: string }>(state)?.exe;
        const installed = games === null ? undefined : !!exe && (await exists([exe]))[0];
        return installed ? { ...s, store, exe: exe!, options: '', startDir: folderOf(exe!), installed } : { ...untimed, installed };
    }
    // Only a full path to a program of its own says whether the game is there.
    const own = /^([a-z]:\\|\/)/i.test(s.exe) && !/^[a-z]:\\windows\\/i.test(s.exe);
    return { ...s, store, installed: own ? (await exists([s.exe]))[0] : undefined };
}

async function read(): Promise<Found[]> {
    const files = await invoke<number[][]>('steam_shortcuts');
    const all = files.flatMap(f => {
        try { return parseShortcuts(new Uint8Array(f)); } catch (error) { console.error(error); return []; }
    });
    const epic = (await invoke<string[] | null>('epic_manifests'))
        ?.flatMap(text => json<{ AppName: string; InstallLocation: string }>(text) ?? []);
    return Promise.all([...new Map(all.map(s => [s.appid, s])).values()].map(async s => {
        const art = await invoke<ArrayBuffer>('steam_art', { appid: s.appid }).catch(() => undefined);
        return { ...await resolve(s, epic), art: art?.byteLength ? URL.createObjectURL(new Blob([art])) : NO_ART };
    }));
}

const useRead = () => useQuery({ queryKey: ['shortcuts'], queryFn: read, enabled: desktop, staleTime: Infinity });

const NONE = new Map<string, Set<number>>();

/** The collections made in the Steam app, read only; none in the browser. */
export function useCollections() {
    return useQuery({ queryKey: ['collections'], queryFn: async () => parseCollections(await invoke<string[]>('steam_collections')), enabled: desktop, staleTime: Infinity }).data ?? NONE;
}

/** Steam games installed on this computer, or nothing when that cannot be told. */
export function useSteamInstalled() {
    return useQuery({ queryKey: ['installed'], queryFn: async () => new Set(await invoke<number[]>('steam_installed')), enabled: desktop, staleTime: Infinity }).data;
}

export function useShortcutGames(): Game[] {
    const { data } = useRead();
    const raw = useStored(TIME_KEY);
    return useMemo(() => {
        const times: Times = raw ? readJson<Times>(TIME_KEY, {}) : {};
        return (data ?? []).map(s => ({
            appid: s.appid, name: s.name, custom_header: s.art, shortcut: true, store: s.store, installed: s.installed,
            playtime_forever: times[s.appid]?.minutes ?? 0,
            rtime_last_played: Math.max(s.lastPlayed, times[s.appid]?.last ?? 0),
        }));
    }, [data, raw]);
}

/** Once a minute, adds a minute to each non-Steam game that is running. Only while Shelf is open. */
export function useShortcutClock() {
    const { data } = useRead();
    useEffect(() => {
        if (!data?.length) return;
        const timer = setInterval(async () => {
            const running = runningShortcuts(data, await invoke<[string, string][]>('running_programs'));
            if (!running.length) return;
            const times = readJson<Times>(TIME_KEY, {});
            for (const id of running) times[id] = { minutes: (times[id]?.minutes ?? 0) + 1, last: Math.floor(Date.now() / 1000) };
            write(TIME_KEY, times);
        }, 60_000);
        return () => clearInterval(timer);
    }, [data]);
}
