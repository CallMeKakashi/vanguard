import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { hours, useProgress } from '../lib/api';
import { go, useRoute } from '../lib/route';
import { readJson, useHidden, useStored } from '../lib/store';
import { track } from '../lib/usage';
import { Game } from '../types';
import { GameCard, grid } from './ui';

const FILTERS = { all: 'All', completed: 'Completed', hidden: 'Hidden' };
const SORTS = { playtime: 'Most played', name: 'Name', recent: 'Recently played', metacritic: 'Metacritic score', release: 'Release date' };
const GROUPS = { none: 'No grouping', status: 'Progress' };
const PROGRESS = ['Completed', 'Over 10 hours', 'Over 1 hour', 'Barely started'];

interface Meta { genres?: { description: string }[]; metacritic?: { score: number }; release_date?: { date?: string } }
const metaOf = (appid: number) => readJson<Meta>(`vanguard-meta-${appid}`, {});
const released = (appid: number) => Date.parse(metaOf(appid).release_date?.date ?? '') || 0;

export default function Library({ games }: { games: Game[] }) {
    const { query } = useRoute();
    const { hidden } = useHidden();
    const { progress } = useProgress(games);
    const [search, setSearch] = useState('');
    const [genres, setGenres] = useState<string[]>([]);
    const known: string[] = JSON.parse(useStored('vanguard-genres') ?? '[]');
    const unread = games.filter(g => !localStorage.getItem(`vanguard-meta-${g.appid}`)).length;

    useEffect(() => { track('library.open'); }, []);

    // Filter, sort and grouping live in the URL so Back from a game returns to the same list.
    const filter = (query.get('filter') ?? 'all') as keyof typeof FILTERS;
    const sort = (query.get('sort') ?? 'playtime') as keyof typeof SORTS;
    const group = (query.get('group') ?? 'none') as keyof typeof GROUPS;
    const set = (key: string, value: string) => {
        const next = new URLSearchParams(query);
        next.set(key, value);
        go(`/library?${next}`);
    };

    const completed = (g: Game) => { const p = progress.get(g.appid); return !!p && p.done === p.total; };
    const status = (g: Game) => completed(g) ? 'Completed' : g.playtime_forever > 600 ? 'Over 10 hours'
        : g.playtime_forever > 60 ? 'Over 1 hour' : 'Barely started';

    const list = useMemo(() => {
        const q = search.trim().toLowerCase();
        return games.filter(g =>
            g.name.toLowerCase().includes(q)
            && (filter === 'hidden') === hidden.includes(g.appid)
            && (filter !== 'completed' || completed(g))
            && genres.every(x => metaOf(g.appid).genres?.some(m => m.description === x)),
        ).sort((a, b) =>
            sort === 'name' ? a.name.localeCompare(b.name)
                : sort === 'recent' ? (b.rtime_last_played ?? 0) - (a.rtime_last_played ?? 0)
                    : sort === 'metacritic' ? (metaOf(b.appid).metacritic?.score ?? 0) - (metaOf(a.appid).metacritic?.score ?? 0)
                        : sort === 'release' ? released(b.appid) - released(a.appid)
                            : b.playtime_forever - a.playtime_forever,
        );
    }, [games, hidden, search, filter, sort, genres, known.length, progress]);

    const groups = new Map<string, Game[]>();
    const sorted = group !== 'status' ? list : [...list].sort((a, b) => PROGRESS.indexOf(status(a)) - PROGRESS.indexOf(status(b)));
    sorted.forEach(g => {
        const key = group === 'status' ? status(g) : '';
        groups.set(key, [...(groups.get(key) ?? []), g]);
    });

    const select = (label: string, key: 'sort' | 'group', value: string, options: Record<string, string>) => (
        <label className="flex items-center gap-2 text-muted">{label}
            <select className="field w-auto" value={value} onChange={e => { track(`library.${key}`); set(key, e.target.value); }}>
                {Object.entries(options).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
        </label>
    );

    return (
        <div className="space-y-5">
            <h1 className="text-[28px]">Library</h1>
            <div className="flex flex-wrap items-center gap-3">
                <label className="min-w-0 flex-1 basis-60">
                    <span className="sr-only">Search your games</span>
                    <input type="search" className="field" placeholder="Hades" value={search}
                        onFocus={() => track('library.search')} onChange={e => setSearch(e.target.value)} />
                </label>
                {select('Sort', 'sort', sort, SORTS)}
                {select('Group', 'group', group, GROUPS)}
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
                {Object.entries(FILTERS).map(([value, label]) => (
                    <button key={value} aria-pressed={filter === value}
                        className={`btn ${filter === value ? 'underline decoration-mark decoration-2 underline-offset-4 font-bold' : ''}`}
                        onClick={() => { track('library.filter'); set('filter', value); }}>{label}</button>
                ))}
            </div>
            <details className="card p-3">
                <summary className="cursor-pointer">Genres{genres.length ? ` (${genres.length})` : ''}</summary>
                <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                    {known.map(x => (
                        <label key={x} className="flex min-h-10 items-center gap-2">
                            <input type="checkbox" checked={genres.includes(x)} onChange={() => {
                                track('library.genre');
                                setGenres(genres.includes(x) ? genres.filter(y => y !== x) : [...genres, x]);
                            }} />{x}
                        </label>
                    ))}
                    {unread > 0 && <p role="status" className="w-full text-muted">Still reading genres: {unread} {unread === 1 ? 'game' : 'games'} left.</p>}
                </div>
            </details>
            <p role="status" className="text-muted tabular-nums">{list.length} {list.length === 1 ? 'game' : 'games'}</p>
            {!list.length && (
                <div className="card p-6">
                    <p>No games match{search ? ` “${search}”` : ''} under {FILTERS[filter]}{genres.length ? ` in ${genres.join(', ')}` : ''}.</p>
                    <button className="btn mt-3" onClick={() => { setSearch(''); setGenres([]); go('/library'); }}>Clear filters</button>
                </div>
            )}
            <Shelves groups={[...groups]} card={g => {
                const p = progress.get(g.appid);
                return <GameCard key={g.appid} game={g}
                    meta={`${g.playtime_forever ? hours(g.playtime_forever) : 'Not played'}${completed(g) ? ', completed' : p ? `, ${p.done} of ${p.total}` : ''}`} />;
            }} />
        </div>
    );
}

// Only the rows near the viewport are in the page, so a library of thousands scrolls like one of sixty.
function Shelves({ groups, card }: { groups: [string, Game[]][]; card: (g: Game) => ReactNode }) {
    const box = useRef<HTMLDivElement>(null);
    const [{ width, top }, setBox] = useState({ width: 0, top: 0 });
    // The body also changes height when something above the list does, such as Genres opening.
    useLayoutEffect(() => {
        const measure = () => {
            const width = box.current!.clientWidth, top = Math.round(box.current!.getBoundingClientRect().top + scrollY);
            setBox(old => old.width === width && old.top === top ? old : { width, top });
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(document.body);
        return () => observer.disconnect();
    }, []);

    // Matches the columns of `grid`: at least 13rem each, 1rem apart.
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const columns = Math.max(1, Math.floor((width + rem) / (14 * rem)));
    const rows = groups.flatMap(([name, games]) => [
        ...(name ? [{ key: name, name, games: null }] : []),
        ...Array.from({ length: Math.ceil(games.length / columns) }, (_, i) => {
            const row = games.slice(i * columns, (i + 1) * columns);
            return { key: `${name}-${row[0].appid}`, name, games: row };
        }),
    ]);
    const virtual = useWindowVirtualizer({
        count: rows.length, scrollMargin: top, overscan: 3,
        estimateSize: i => rows[i].games ? 260 : 44, getItemKey: i => rows[i].key,
    });

    return (
        <div ref={box} className="relative" style={{ height: virtual.getTotalSize() }}>
            {virtual.getVirtualItems().map(({ index, key, start }) => {
                const { name, games } = rows[index];
                return (
                    // `top`, not `transform`: a transform would trap each card menu under the next row.
                    <div key={key} data-index={index} ref={virtual.measureElement}
                        className="absolute inset-x-0" style={{ top: start - top }}>
                        {games
                            ? <ul className={`${grid} pb-4`} aria-label={name || 'Games'}>{games.map(card)}</ul>
                            : <h2 className="pb-3 text-xl">{name}</h2>}
                    </div>
                );
            })}
        </div>
    );
}
