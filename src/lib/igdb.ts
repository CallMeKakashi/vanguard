// Time to beat from IGDB, the games database Twitch runs. Needs the user's own free client id and secret.
export interface TimeToBeat { hastily?: number; normally?: number; completely?: number }

let token: { id: string; value: string; until: number } | undefined;

/** Seconds per play style, or null when IGDB has no figure. `appid` is the Steam one. */
export async function timeToBeat(appid: number, id: string, secret: string, get: typeof fetch = fetch): Promise<TimeToBeat | null> {
    if (token?.id !== id || Date.now() > token.until) {
        const res = await get(`https://id.twitch.tv/oauth2/token?${new URLSearchParams({ client_id: id, client_secret: secret, grant_type: 'client_credentials' })}`, { method: 'POST' });
        if (!res.ok) throw new Error(`Twitch sign-in failed (${res.status})`);
        const body = await res.json();
        token = { id, value: body.access_token, until: Date.now() + (body.expires_in - 60) * 1000 };
    }
    const ask = async (path: string, query: string) => {
        const res = await get(`https://api.igdb.com/v4/${path}`, { method: 'POST', headers: { 'Client-ID': id, Authorization: `Bearer ${token!.value}` }, body: query });
        if (!res.ok) throw new Error(`IGDB request failed (${res.status})`);
        return res.json();
    };
    const [match] = await ask('external_games', `fields game; where uid = "${Math.trunc(appid)}" & external_game_source = 1; limit 1;`);
    if (!match?.game) return null;
    const [times] = await ask('game_time_to_beats', `fields hastily,normally,completely; where game_id = ${match.game}; limit 1;`);
    return times ?? null;
}
