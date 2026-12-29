import { useQueryClient } from '@tanstack/react-query';
import { BarChart3, Home as HomeIcon, Target, Library as LibraryIcon, RefreshCw, Search as SearchIcon, Settings as SettingsIcon, Users, Volume2, VolumeX } from 'lucide-react';
import { useEffect, useState } from 'react';
import Credentials from './components/Auth';
import Friends from './components/Friends';
import GamePage from './components/GamePage';
import Goals from './components/Goals';
import Home from './components/Home';
import Library from './components/Library';
import { LevelBadge } from './components/Player';
import Recap from './components/Recap';
import Search from './components/Search';
import Settings from './components/Settings';
import Stats from './components/Stats';
import { Notice } from './components/ui';
import { useCredentials, useLibrary, useProgress, useStoreSync } from './lib/api';
import { go, useRoute } from './lib/route';
import { listenForClicks, SOUND_KEY } from './lib/sfx';
import { useHidden, useStored, write } from './lib/store';
import { useShortcutClock } from './lib/useShortcuts';
import { track } from './lib/usage';
import { Game } from './types';

function useTheme() {
    const theme = useStored('vanguard-theme');
    useEffect(() => {
        const system = window.matchMedia('(prefers-color-scheme: light)');
        const apply = () => document.documentElement.classList.toggle(
            'light', theme === 'light' || (theme !== 'dark' && system.matches));
        apply();
        system.addEventListener('change', apply);
        return () => system.removeEventListener('change', apply);
    }, [theme]);
}

const PLACES = [
    { page: 'home', href: '#/', label: 'Home', icon: HomeIcon },
    { page: 'library', href: '#/library', label: 'Library', icon: LibraryIcon },
    { page: 'goals', href: '#/goals', label: 'Goals', icon: Target },
    { page: 'stats', href: '#/stats', label: 'Stats', icon: BarChart3 },
];

function Places({ page, className }: { page: string; className: string }) {
    return (
        <nav aria-label="Main" className={className}>
            {PLACES.map(p => (
                <a key={p.page} href={p.href} aria-current={page === p.page ? 'page' : undefined}
                    className={`btn btn-quiet sm:max-md:px-2 ${page === p.page ? 'font-bold underline decoration-mark decoration-2 underline-offset-8' : ''}`}>
                    <p.icon size={18} aria-hidden className="sm:max-md:hidden" />{p.label}
                </a>
            ))}
        </nav>
    );
}

function HiddenUndo() {
    const { setHidden } = useHidden();
    const [game, setGame] = useState<Game>();
    const [open, setOpen] = useState(false);
    useEffect(() => {
        const show = (e: Event) => { setGame((e as CustomEvent<Game>).detail); setOpen(true); };
        window.addEventListener('vanguard:hidden', show);
        return () => window.removeEventListener('vanguard:hidden', show);
    }, []);
    return (
        <div role="status" className="fixed inset-x-4 bottom-20 z-30 flex justify-center sm:bottom-6">
            {game && (
                <div key={game.appid} data-closed={!open || undefined} className="toast card flex items-center gap-3 p-2 pl-4 shadow-xl">
                    <span className="min-w-0 break-words">{game.name} hidden.</span>
                    <button className="btn" onClick={() => { setHidden(game.appid, false); setOpen(false); }}>Undo</button>
                    <button className="btn btn-quiet" onClick={() => setOpen(false)}>Dismiss</button>
                </div>
            )}
        </div>
    );
}

/** Shown once, while achievements are read for the first time. Later launches use the saved copy. */
function FirstRead({ games }: { games: Game[] }) {
    const { steamId } = useCredentials();
    const { pending, total } = useProgress(games);
    useEffect(() => { if (!pending) write(`vanguard-synced-${steamId}`, 'true'); }, [pending, steamId]);
    return (
        <div className="mx-auto max-w-md space-y-3 py-16">
            <h1 className="text-[28px]">Reading your library</h1>
            <p className="text-muted">This happens once. Shelf keeps what it reads on this device.</p>
            <progress className="meter" value={total - pending} max={total || 1} aria-label="Games read" />
            <p role="status" className="tabular-nums">{total - pending} of {total} games</p>
        </div>
    );
}

function Signed() {
    const { page, id } = useRoute();
    const { games, profile, loading, error, retry } = useLibrary();
    const client = useQueryClient();
    const { steamId } = useCredentials();
    const synced = useStored(`vanguard-synced-${steamId}`);
    useStoreSync(games);
    useShortcutClock();
    const muted = useStored(SOUND_KEY) === 'off';
    useEffect(listenForClicks, []);
    const [dialog, setDialog] = useState<'friends' | 'search'>();

    const open = (name: 'friends' | 'search') => {
        track(`${name}.open`);
        setDialog(name);
    };

    useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'k') { e.preventDefault(); open('search'); }
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, []);

    const game = games.find(g => g.appid === id);
    const status = (error as { response?: { status?: number } } | null)?.response?.status;

    let content;
    if (page === 'settings') content = <Settings />;
    else if (loading) content = (
        <div role="status" className="space-y-4">
            <span className="sr-only">Loading your library</span>
            <div className="card h-64" />
            <div className="grid gap-4 sm:grid-cols-4">{[1, 2, 3, 4].map(i => <div key={i} className="card h-40" />)}</div>
        </div>
    );
    else if (error && !games.length) content = status && [400, 401, 403].includes(status) ? (
        <Notice title="Steam rejected the sign-in details"><button className="btn" onClick={() => go('/settings')}>Edit details</button></Notice>
    ) : (
        <Notice title="Can't reach Steam"><p>Check your connection and that the Shelf server is running.</p><button className="btn" onClick={retry}>Try again</button></Notice>
    );
    else if (!games.some(g => g.appid !== 480)) content = (
        <Notice title="Steam returned no games"><p>In Steam privacy settings, set “Game details” to Public.</p><button className="btn" onClick={retry}>Try again</button></Notice>
    );
    else if (!synced) content = <FirstRead games={games} />;
    else if (page === 'goals') content = <Goals games={games} />;
    else if (page === 'library') content = <Library games={games} />;
    else if (page === 'stats') content = <Stats games={games} />;
    else if (page === 'recap') content = <Recap games={games} year={id || new Date().getFullYear()} />;
    else if (page === 'game') content = game ? <GamePage key={game.appid} game={game} /> : <Notice title="Game not found"><a className="btn" href="#/library">Open library</a></Notice>;
    else content = <Home games={games} />;

    return (
        <>
            <a href="#main" className="btn sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:bg-panel"
                onClick={e => { e.preventDefault(); document.getElementById('main')?.focus(); }}>Skip to content</a>
            <header className="sticky top-0 z-20 border-b border-line bg-panel">
                <div className="mx-auto flex max-w-6xl items-center gap-2 px-2 py-2 sm:px-4">
                    <a href="#/" className="mr-2 font-display text-xl font-bold text-mark">Shelf</a>
                    <Places page={page === 'recap' ? 'stats' : page} className="hidden gap-1 sm:flex" />
                    <div className="ml-auto flex items-center gap-1">
                        {synced && games.length > 0 && <LevelBadge games={games} />}
                        <button className="btn btn-quiet max-md:hidden" aria-label="Sound effects" aria-pressed={!muted} title={muted ? 'Sound effects off' : 'Sound effects on'}
                            onClick={() => write(SOUND_KEY, muted ? 'on' : 'off')}>{muted ? <VolumeX size={18} aria-hidden /> : <Volume2 size={18} aria-hidden />}</button>
                        <button className="btn btn-quiet" aria-label="Search (Ctrl+K)" title="Search (Ctrl+K)" onClick={() => open('search')}><SearchIcon size={18} aria-hidden /></button>
                        <button className="btn btn-quiet" aria-label="Refresh data" title="Refresh data" onClick={() => client.invalidateQueries()}><RefreshCw size={18} aria-hidden /></button>
                        <button className="btn btn-quiet" aria-label="Friends" title="Friends" onClick={() => open('friends')}><Users size={18} aria-hidden /></button>
                        <a className="btn btn-quiet" href="#/settings" aria-label="Settings" title="Settings" aria-current={page === 'settings' ? 'page' : undefined}>
                            {profile ? <img src={profile.avatarfull} alt="" className="size-6 rounded" /> : <SettingsIcon size={18} aria-hidden />}
                        </a>
                    </div>
                </div>
            </header>
            <main id="main" tabIndex={-1} className="mx-auto max-w-6xl px-4 pt-6 pb-28 outline-none sm:pb-10">
                {error && games.length > 0 && <p role="alert" className="card mb-4 p-3">Can't reach Steam. Showing the last loaded data.</p>}
                <div key={`${page}-${id}`} className="enter">{content}</div>
            </main>
            <Places page={page === 'recap' ? 'stats' : page} className="fixed inset-x-0 bottom-0 z-20 flex justify-around border-t border-line bg-panel p-2 sm:hidden" />
            <HiddenUndo />
            {dialog === 'friends' && <Friends onClose={() => setDialog(undefined)} />}
            {dialog === 'search' && <Search games={games} onClose={() => setDialog(undefined)} />}
        </>
    );
}

export default function App() {
    useTheme();
    const { steamId, steamKey } = useCredentials();
    if (steamId && steamKey) return <Signed />;
    return (
        <main className="mx-auto max-w-md px-4 py-16">
            <h1 className="mb-2 text-[28px]">Shelf</h1>
            <p className="mb-6 text-muted">Connect your Steam account to see your library.</p>
            <Credentials />
        </main>
    );
}
