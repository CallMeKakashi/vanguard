import { readJson, write } from './store';

// Local-only feature usage. Nothing is sent anywhere, and no typed text or game names are stored.
export const FEATURES = {
    'home.open': 'Home', 'home.suggest': 'Suggest another', 'library.open': 'Library',
    'stats.open': 'Stats', 'recap.open': 'Yearly recap', 'game.open': 'Game page',
    'game.launch': 'Play', 'game.hide': 'Hide a game', 'library.search': 'Library search',
    'library.sort': 'Sort', 'library.filter': 'Filter', 'library.group': 'Grouping',
    'library.genre': 'Genre filter', 'notes.game': 'Game notes',
    'notes.achievement': 'Achievement notes', 'guide.video': 'Video guide',
    'friends.open': 'Friends', 'search.open': 'Search (Ctrl+K)',
    'settings.theme': 'Theme', 'goals.open': 'Goals', 'game.pin': 'Pin a game',
    'queue.add': 'Play Next', 'recap.image': 'Recap image', 'compare.open': 'Compare with a friend',
} as const;

export type Feature = keyof typeof FEATURES;
export interface UsageData { since: string; features: Partial<Record<Feature, { months: Record<string, number>; last: string }>> }

const KEY = 'vanguard-usage';
export const readUsage = () => readJson<UsageData>(KEY, { since: new Date().toISOString().slice(0, 10), features: {} });

export function track(feature: Feature) {
    const data = readUsage();
    const today = new Date().toISOString().slice(0, 10);
    const entry = data.features[feature] ?? { months: {}, last: today };
    const month = today.slice(0, 7);
    entry.months[month] = (entry.months[month] ?? 0) + 1;
    entry.last = today;
    data.features[feature] = entry;
    write(KEY, data);
}

export const resetUsage = () => { localStorage.removeItem(KEY); };
