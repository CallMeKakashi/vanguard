// Sample Steam data served by intercepting the browser's requests.
export const STEAM_ID = '00000000000000001';
const names = ['ELDEN RING', 'Hades', 'Stardew Valley', 'Portal 2', 'Celeste', 'Hollow Knight', 'Terraria',
    'A game with a deliberately very long title to check that wrapping works everywhere it appears'];
const playedAt = Math.floor(new Date(new Date().getFullYear(), 0, 3).getTime() / 1000);
export const games = [
    ...names.map((name, i) => ({ appid: 1000 + i, name, playtime_forever: [7200, 2400, 3900, 500, 1800, 45, 0, 0][i], rtime_last_played: i < 6 ? playedAt : 0 })),
    ...Array.from({ length: 70 }, (_, i) => ({ appid: 2000 + i, name: `Filler ${String(i).padStart(2, '0')}`, playtime_forever: i })),
];
const recent = [{ appid: 1001, name: 'Hades', playtime_2weeks: 120, playtime_forever: 2400 }];
const unlockedAt = Math.floor(new Date(new Date().getFullYear(), 0, 2).getTime() / 1000);

function achievements(appid) {
    if (appid === 3000) return many(500);
    if (appid === 1002) return { achievements: { playerstats: { success: false, achievements: [], error: 'Private Profile' } } };
    if (appid >= 1006) return { achievements: { playerstats: { success: false, achievements: [] } }, schema: {}, globalStats: {} };
    const done = appid === 1004 ? 5 : appid === 1001 ? 4 : 2; // Celeste complete, Hades nearly
    const ids = [0, 1, 2, 3, 4];
    return {
        achievements: { playerstats: { success: true, achievements: ids.map(i => ({ apiname: `A${i}`, achieved: i < done ? 1 : 0, unlocktime: i < done ? unlockedAt + i * 40 * 86400 : 0 })) } },
        schema: { game: { availableGameStats: { achievements: ids.map(i => ({ name: `A${i}`, displayName: `Trophy ${i}`, description: i === 4 ? '' : 'Do the thing.', icon: 'https://img.test/i.png', icongray: 'https://img.test/g.png' })) } } },
        globalStats: { achievementpercentages: { achievements: ids.map(i => ({ name: `A${i}`, percent: 80 - i * 10 })) } },
    };
}

const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const json = (route, body, status = 200) => route.fulfill({ status, contentType: 'application/json', headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }, body: JSON.stringify(body) });

/** `state` is mutable so a test can switch failures on mid-run. */
export async function fake(context, state) {
    await context.route(/steamstatic|akamaihd|img\.test/, route => route.fulfill({ contentType: 'image/png', body: pixel }));
    await context.route('http://localhost:3001/api/**', route => {
        if (route.request().method() !== 'GET') return json(route, { success: true });
        const [kind, , appid] = new URL(route.request().url()).pathname.split('/').slice(2);
        if (state.steamStatus) return json(route, { error: 'x' }, state.steamStatus);
        if (kind === 'replay') return json(route, state.replay ?? { response: {} });
        if (kind === 'games') return json(route, { response: { games: state.games ?? games } });
        if (kind === 'recent') return json(route, { response: { games: recent } });
        if (kind === 'profile') return json(route, { response: { players: [] } });
        if (kind === 'achievements') return json(route, achievements(Number(appid)));
        if (kind === 'friends') return state.friends === 'private' ? json(route, {}, 401) : json(route, { friends: state.friends ?? [] });
        return json(route, { genres: [{ description: Number(route.request().url().split('/').pop()) % 2 ? 'Action' : 'RPG' }], metacritic: { score: 80 }, release_date: { date: '1 Jan, 2020' }, header_image: null });
    });
}


/** A game with a great many achievements, for the long lists. */
function many(n) {
    const ids = Array.from({ length: n }, (_, i) => i);
    return {
        achievements: { playerstats: { success: true, achievements: ids.map(i => ({ apiname: `A${i}`, achieved: 0, unlocktime: 0 })) } },
        schema: { game: { availableGameStats: { achievements: ids.map(i => ({ name: `A${i}`, displayName: `Trophy ${i}`, description: 'Do the thing.', icon: 'https://img.test/i.png', icongray: 'https://img.test/g.png' })) } } },
        globalStats: { achievementpercentages: { achievements: ids.map(i => ({ name: `A${i}`, percent: 50 })) } },
    };
}
