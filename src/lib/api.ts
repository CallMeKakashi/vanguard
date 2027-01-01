import { useQueries, useQuery } from '@tanstack/react-query';
import { useEffect, useMemo } from 'react';
import eldenRingCoop from '@/assets/elden-ring-coop.jpg';
import { Achievement, Game, Profile } from '../types';
import { cacheGet, cacheSet } from './cache';
import { foldCoop, foldCoopReplay } from './coop';
import { desktop } from './desktop';
import { addPlayed, addSnapshot, parseReplay, Played, Replay, Snapshot } from './recap';
import { steam, SteamError } from './steam';
import { TimeToBeat, timeToBeat } from './igdb';
import { readJson, useStored, write } from './store';
import { isShortcutId } from './shortcuts';
import { useShortcutGames, useSteamInstalled } from './useShortcuts';

const API = 'http://localhost:3001/api';

/** A request to server.ts, which only the web version uses. */
async function server(path: string, body?: unknown): Promise<any> {
    const res = await fetch(`${API}/${path}`, body === undefined ? undefined
        : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    if (!res.ok) throw new SteamError(res.status);
    return res.json();
}

/** The desktop app asks Steam directly; the web version goes through server.ts. */
export async function steamGet(path: string): Promise<any> {
    const key = localStorage.getItem('vanguard-steam-key') ?? '';
    if (desktop) {
        const { fetch } = await import('@tauri-apps/plugin-http');
        return steam(path, key, fetch);
    }
    return server(path).catch(async error => {
        if (error?.response?.status !== 401) throw error;
        await server('config', { apiKey: key }); // a restarted server has forgotten the key
        return server(path);
    });
}

export const useCredentials = () => ({
    steamId: useStored('vanguard-steam-id') || '',
    steamKey: useStored('vanguard-steam-key') || '',
});

/** Spacewar (480) is what co-op mods run under, so show it as Elden Ring co-op. TOXIKK's time is added to it. */
const dress = (g: Game): Game =>
    g.appid === 480 ? { ...g, name: 'ELDEN RING COOP', display_appid: 1245620, custom_header: eldenRingCoop } : g;

// Lookups by Elden Ring's id keep the last match, so the co-op entry goes first and the real game wins.
const coopFirst = (list: Game[]) => [...list].sort((a, b) => Number(b.appid === 480) - Number(a.appid === 480));

function saveMeta(appid: number, data: { genres?: { description: string }[] }) {
    write(`vanguard-meta-${appid}`, data);
    const known = new Set(readJson<string[]>('vanguard-genres', []));
    (data.genres ?? []).forEach(x => known.add(x.description));
    write('vanguard-genres', [...known].sort());
}

/** Newer games keep their header image at an address only the store knows. */
export function headerFallback(img: HTMLImageElement, appid: number) {
    if (img.dataset.retried || isShortcutId(appid)) return;
    img.dataset.retried = 'true';
    const show = (data: { header_image?: string }) => { if (data.header_image) img.src = data.header_image; };
    const saved = readJson<{ header_image?: string } | null>(`vanguard-meta-${appid}`, null);
    if (saved) show(saved);
    else steamGet(`store/${appid}`).then(data => { saveMeta(appid, data); show(data); }, () => {});
}

export const art = (g: Game, kind: 'header' | 'library_hero' = 'header') =>
    g.custom_header || `https://cdn.akamai.steamstatic.com/steam/apps/${g.display_appid || g.appid}/${kind}.jpg`;

export function useLibrary() {
    const { steamId, steamKey } = useCredentials();
    // The server needs the key before any other request, so everything waits for this.
    const config = useQuery({
        queryKey: ['config', steamKey],
        queryFn: async () => (desktop ? true : server('config', { apiKey: steamKey })),
        enabled: !!steamKey,
    });
    const ready = config.isSuccess && !!steamId;
    const libraryKey = `vanguard-library-${steamId}`;
    const games = useQuery({
        queryKey: ['games', steamId],
        enabled: ready,
        // The last library shows at once; the fresh one replaces it when Steam answers.
        placeholderData: () => readJson<Game[] | undefined>(libraryKey, undefined),
        queryFn: async () => {
            const [owned, recent] = await Promise.all([
                steamGet(`games/${steamId}`),
                steamGet(`recent/${steamId}`),
            ]);
            const list: Game[] = owned.response?.games || [];
            const lately = new Map<number, Game>((recent.response?.games || []).map((g: Game) => [g.appid, g]));
            if (!list.some(g => g.appid === 480)) list.push({ appid: 480, name: 'Spacewar', playtime_forever: 0 });
            const merged = coopFirst(list).map(g => {
                const r = lately.get(g.appid);
                return {
                    ...g,
                    playtime_forever: Math.max(g.playtime_forever, r?.playtime_forever ?? 0),
                    playtime_2weeks: r?.playtime_2weeks ?? g.playtime_2weeks,
                };
            });
            return foldCoop(merged, [...lately.values()]).map(dress);
        },
    });
    const profile = useQuery({
        queryKey: ['profile', steamId],
        enabled: ready,
        queryFn: async () => (await steamGet(`profile/${steamId}`)).response?.players?.[0] as Profile | undefined ?? null,
    });

    useEffect(() => {
        // Only the co-op entry means Steam sent nothing: keep what was saved.
        if (!games.data?.some(g => g.appid !== 480) || games.isPlaceholderData) return;
        write(libraryKey, games.data);
        const key = `vanguard-snapshots-${steamId}`;
        const list = readJson<Snapshot[]>(key, []);
        const next = addSnapshot(list, {
            date: new Date().toLocaleDateString('sv'), // local YYYY-MM-DD
            minutes: Object.fromEntries(games.data.map(g => [g.appid, g.playtime_forever])),
        });
        if (next !== list) write(key, next);
        const playedKey = `vanguard-played-${steamId}`;
        const played = readJson<Played>(playedKey, {});
        const seen = addPlayed(played, games.data);
        if (seen !== played) write(playedKey, seen);
    }, [games.data, games.isPlaceholderData, libraryKey, steamId]);

    const shortcuts = useShortcutGames();
    // The placeholder is dropped when a fetch fails, so the saved copy is read again.
    const fromSteam = games.data;
    const installed = useSteamInstalled();
    const all = useMemo(() => {
        const own = fromSteam ?? (games.isError ? readJson<Game[]>(libraryKey, []) : []);
        // Added after saving and snapshots, which are about Steam's own figures.
        if (!own.length) return own;
        // An empty answer means no Steam was found here, not that nothing is installed.
        const marked = installed?.size ? own.map(g => ({ ...g, installed: installed.has(g.appid) })) : own;
        return [...marked, ...shortcuts];
    }, [fromSteam, games.isError, libraryKey, shortcuts, installed]);

    return {
        games: all,
        profile: profile.data,
        loading: config.isLoading || games.isLoading,
        error: config.error || games.error,
        retry: () => { config.refetch(); games.refetch(); },
    };
}

export interface FullAchievement extends Achievement { icon?: string; icongray?: string; percent: number }
export interface GameAchievements { list: FullAchievement[]; private: boolean; partial?: boolean }

export async function fetchAchievements(steamId: string, appid: number): Promise<GameAchievements> {
    const data = await steamGet(`achievements/${steamId}/${appid}`);
    const stats = data.achievements?.playerstats;
    if (stats?.error === 'Private Profile') return { list: [], private: true };
    const schema = new Map<string, any>((data.schema?.game?.availableGameStats?.achievements || []).map((a: any) => [a.name, a]));
    const global = new Map<string, number>((data.globalStats?.achievementpercentages?.achievements || []).map((a: any) => [a.name, Number(a.percent)]));
    const list: FullAchievement[] = (stats?.achievements || []).map((a: any) => ({
        ...a,
        name: schema.get(a.apiname)?.displayName || a.apiname,
        description: schema.get(a.apiname)?.description,
        icon: schema.get(a.apiname)?.icon,
        icongray: schema.get(a.apiname)?.icongray,
        percent: global.get(a.apiname) ?? 0,
    }));
    // Locked first, easiest to hardest; unlocked at the bottom.
    list.sort((a, b) => a.achieved - b.achieved || b.percent - a.percent);
    return { list, private: false, partial: data.partial };
}

/** At most six games are asked about at once, so a first read does not flood Steam. */
let running = 0;
const waiting: (() => void)[] = [];
async function queued<T>(task: () => Promise<T>): Promise<T> {
    if (running >= 6) await new Promise<void>(resolve => waiting.push(resolve));
    else running++;
    try {
        return await task();
    } finally {
        const next = waiting.shift();
        if (next) next();
        else running--;
    }
}

const MONTH = 1000 * 60 * 60 * 24 * 30;

/**
 * Achievements only unlock while playing, so a saved copy is kept until the playtime changes.
 * The share of players who have each one, and any added by an update, are picked up then too.
 */
const achievementQuery = (steamId: string, game: Game) => {
    const appid = displayId(game);
    const played = game.playtime_forever;
    return {
        queryKey: ['achievements', steamId, appid, played],
        queryFn: async () => {
            const key = `achievements:${steamId}:${game.appid}`;
            const saved = await cacheGet<{ played: number; data: GameAchievements }>(key);
            if (saved && saved.played === played) return saved.data;
            const data = await queued(() => fetchAchievements(steamId, appid));
            // Names or percentages that failed to load are asked for again next time.
            if (!data.private && !(data.partial && data.list.length)) await cacheSet(key, { played, data });
            return data;
        },
        staleTime: Infinity,
    };
};

export function useAchievements(game: Game) {
    const { steamId } = useCredentials();
    return useQuery({ ...achievementQuery(steamId, game), enabled: !!steamId && !game.shortcut });
}

export function useManyAchievements(games: Game[]) {
    const { steamId } = useCredentials();
    const unique = [...new Map(games.filter(g => !g.shortcut).map(g => [displayId(g), g])).values()];
    const results = useQueries({ queries: unique.map(g => achievementQuery(steamId, g)) });
    const byId = new Map<number, FullAchievement[]>();
    results.forEach((r, i) => { if (r.data?.list.length) byId.set(displayId(unique[i]), r.data.list); });
    return {
        byId,
        total: unique.length,
        pending: results.filter(r => r.isLoading).length,
        failed: results.filter(r => r.isError).length,
        retry: () => results.forEach(r => { if (r.isError) r.refetch(); }),
    };
}

/** A finished year never changes; the running one is read again after a day. */
export function useReplay(year: number) {
    const { steamId } = useCredentials();
    return useQuery({
        queryKey: ['replay', steamId, year],
        staleTime: Infinity,
        retry: false,
        queryFn: async () => {
            const key = `replay:${steamId}:${year}`;
            const saved = await cacheGet<{ at: number; data: Replay }>(key);
            if (saved && (year < new Date(saved.at).getFullYear() || Date.now() - saved.at < MONTH / 30)) return foldCoopReplay(saved.data);
            const data = parseReplay(await steamGet(`replay/${steamId}/${year}`));
            await cacheSet(key, { at: Date.now(), data }); // "no review" is remembered too
            return foldCoopReplay(data);
        },
    });
}

export interface Friend { steamid: string; personaname: string; avatarmedium: string; personastate: number; gameextrainfo?: string }

export function useFriends(refetchInterval?: number) {
    const { steamId } = useCredentials();
    return useQuery({
        queryKey: ['friends', steamId],
        queryFn: async () => ((await steamGet(`friends/${steamId}`)).friends || []) as Friend[],
        refetchInterval,
    });
}

/** Only asked once the user has added IGDB details in Settings. Kept for a month. */
export function useTimeToBeat(appid: number) {
    const id = useStored('vanguard-igdb-id') || '';
    const secret = useStored('vanguard-igdb-secret') || '';
    return useQuery({
        queryKey: ['ttb', appid, id, secret],
        enabled: !!id && !!secret && !isShortcutId(appid),
        staleTime: Infinity,
        retry: false,
        queryFn: async () => {
            const key = `ttb:${appid}`;
            const saved = await cacheGet<{ at: number; data: TimeToBeat }>(key);
            if (saved && Date.now() - saved.at < MONTH) return saved.data;
            const data = desktop
                ? await timeToBeat(appid, id, secret, (await import('@tauri-apps/plugin-http')).fetch)
                : await server('ttb', { appid, id, secret }) as TimeToBeat | null;
            await cacheSet(key, { at: Date.now(), data }); // so is "IGDB has no figure"
            return data;
        },
    });
}

export const displayId = (g: Game) => g.display_appid || g.appid;

/** Achievement progress for every game that has been played. */
export function useProgress(games: Game[]) {
    const played = games.filter(g => g.playtime_forever > 0);
    const { byId, pending, total } = useManyAchievements(played);
    const progress = new Map<number, { done: number; total: number }>();
    played.forEach(g => {
        const list = byId.get(displayId(g));
        if (list) progress.set(g.appid, { done: list.filter(a => a.achieved).length, total: list.length });
    });
    return { progress, pending, total };
}

/** Genres, score and release date come from the store, which allows about one request every 1.5 seconds. */
export function useStoreSync(games: Game[]) {
    useEffect(() => {
        let stopped = false;
        const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
        (async () => {
            for (let i = 0; i < games.length; i++) {
                const g = games[i];
                if (stopped) return;
                const key = `vanguard-meta-${g.appid}`;
                if (g.shortcut || localStorage.getItem(key)) continue;
                try {
                    const data = await steamGet(`store/${displayId(g)}`);
                    if (stopped) return;
                    saveMeta(g.appid, data);
                    await wait(1500);
                } catch {
                    await wait(60_000); // rate limited or offline
                    i--; // ask for the same game again
                }
            }
        })();
        return () => { stopped = true; };
    }, [games.length]);
}

/** Hours, or why there are none: Steam keeps a last-played date for non-Steam games but no time. */
export const played = (g: Game) => g.playtime_forever ? hours(g.playtime_forever)
    : g.shortcut && g.rtime_last_played ? 'No time counted' : 'Not played';

export const neverPlayed = (g: Game) => !g.playtime_forever && !(g.shortcut && g.rtime_last_played);

export const hours = (minutes: number) =>
    minutes < 60 ? `${Math.round(minutes)} min` : `${(minutes / 60).toLocaleString(undefined, { maximumFractionDigits: 1 })} h`;
