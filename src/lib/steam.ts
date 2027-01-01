// Steam calls shared by the web server (server.ts) and the desktop app, which calls Steam directly.
type Fetcher = typeof fetch;

export class SteamError extends Error {
    response: { status: number };
    constructor(status: number) {
        super(`Steam request failed (${status})`);
        this.response = { status };
    }
}

const WEB = 'https://api.steampowered.com';

/** `path` is what follows /api/, for example "games/<steamid>". */
export async function steam(path: string, key: string, get: Fetcher = fetch): Promise<any> {
    const [kind, id, appid] = path.split('/').map(encodeURIComponent);
    const json = async (url: string) => {
        const res = await get(url);
        if (!res.ok) throw new SteamError(res.status);
        return res.json();
    };

    switch (kind) {
        case 'profile':
            return json(`${WEB}/ISteamUser/GetPlayerSummaries/v0002/?key=${key}&steamids=${id}`);
        case 'games':
            return json(`${WEB}/IPlayerService/GetOwnedGames/v0001/?key=${key}&steamid=${id}&include_appinfo=true&include_played_free_games=true`);
        case 'recent':
            return json(`${WEB}/IPlayerService/GetRecentlyPlayedGames/v0001/?key=${key}&steamid=${id}`);
        case 'friends': {
            const list = await json(`${WEB}/ISteamUser/GetFriendList/v0001/?key=${key}&steamid=${id}&relationship=friend`);
            const ids = (list.friendslist?.friends ?? []).slice(0, 100).map((f: { steamid: string }) => f.steamid);
            if (!ids.length) return { friends: [] };
            const summaries = await json(`${WEB}/ISteamUser/GetPlayerSummaries/v0002/?key=${key}&steamids=${ids.join(',')}`);
            return { friends: summaries.response?.players ?? [] };
        }
        case 'store': {
            // No key needed, but rate limited. A refusal is an error, so an empty answer is never cached for it.
            const data = await json(`https://store.steampowered.com/api/appdetails?appids=${id}`);
            const game = data?.[id]?.success ? data[id].data : {};
            return { header_image: game.header_image ?? null, genres: game.genres ?? [], categories: game.categories ?? [], metacritic: game.metacritic ?? null, release_date: game.release_date ?? null };
        }
        case 'prices':
            // `id` is a list of appids; only this filter accepts more than one.
            return json(`https://store.steampowered.com/api/appdetails?appids=${id}&filters=price_overview`);
        case 'replay':
            // Steam's year in review. Undocumented, so callers treat a failure or an empty answer as "none".
            return json(`https://api.steampowered.com/ISaleFeatureService/GetUserYearInReview/v1/?key=${key}&steamid=${id}&year=${appid}`);
        case 'achievements': {
            const player = async () => {
                const res = await get(`${WEB}/ISteamUserStats/GetPlayerAchievements/v0001/?key=${key}&steamid=${id}&appid=${appid}`);
                const body = await res.json().catch(() => null);
                if (res.ok) return body;
                // Steam answers 400/403 for private profiles and for games without achievements.
                // Anything else (rate limit, bad key, outage) must not be read as "no achievements".
                const reason = body?.playerstats?.error;
                const privacy = reason === 'Profile is not public';
                if (!privacy && reason !== 'Requested app has no stats') throw new SteamError(res.status);
                return { playerstats: { success: false, achievements: [], ...(privacy && { error: 'Private Profile' }) } };
            };
            let partial = false;
            const extra = (url: string) => json(url).catch(() => { partial = true; return {}; });
            const [achievements, schema, globalStats] = await Promise.all([
                player(),
                extra(`${WEB}/ISteamUserStats/GetSchemaForGame/v2/?key=${key}&appid=${appid}`),
                extra(`${WEB}/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v0002/?gameid=${appid}`),
            ]);
            return { achievements, schema, globalStats, partial };
        }
        default:
            throw new SteamError(404);
    }
}
