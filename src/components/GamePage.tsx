import { ArrowLeft, Play, Trophy } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { art, FullAchievement, hours, useAchievements, headerFallback, useTimeToBeat, played } from '../lib/api';
import { Flags, FLAGS, flagsKey, orderByFlag, rarity } from '../lib/goals';
import { go, useRoute } from '../lib/route';
import { emit, readJson, useHidden, useStored, write } from '../lib/store';
import { track } from '../lib/usage';
import { Game } from '../types';
import Compare from './Compare';
import Repack from './Repack';
import { GameOnThisPc } from './ThisPc';
import { AchievementIcon, launch, ListButtons, Notice, Source, VirtualRows } from './ui';

/** `oldKey` is where an earlier version saved the note; it is read until the note is next edited. */
function Notes({ storageKey, oldKey, label, feature }: { storageKey: string; oldKey?: string; label: string; feature: 'notes.game' | 'notes.achievement' }) {
    const current = useStored(storageKey);
    const old = useStored(oldKey ?? storageKey);
    const stored = current ?? old;
    const save = (text: string) => {
        if (oldKey && oldKey !== storageKey) localStorage.removeItem(oldKey);
        if (!text) localStorage.removeItem(storageKey);
        if (text) write(storageKey, text);
        else emit();
    };
    return (
        <label className="block">
            <span className="mb-1 block text-muted">{label}</span>
            <textarea className="field" rows={feature === 'notes.game' ? 12 : 3} value={stored ?? ''}
                onFocus={() => track(feature)}
                onChange={e => save(e.target.value)} />
            <span className="text-[13px] text-muted">Saved on this device as you type.</span>
        </label>
    );
}

function Achievement({ game, a, flags, open, toggle }: { game: Game; a: FullAchievement; flags: Flags; open: boolean; toggle: () => void }) {
    const video = `https://www.youtube.com/results?search_query=${encodeURIComponent(`${game.name} ${a.name} achievement guide`)}`;
    const name = a.name ?? a.apiname;
    const flag = flags[a.apiname];
    const setFlag = (value: string) => {
        const next = { ...readJson<Flags>(flagsKey(game.appid), {}) };
        if (value) next[a.apiname] = value as Flags[string];
        else delete next[a.apiname];
        write(flagsKey(game.appid), next);
    };

    return (
        <div className="card p-3" data-rarity={rarity(a.percent) || undefined}>
            <div className="flex items-start gap-3">
                <AchievementIcon src={a.achieved ? a.icon : a.icongray} />
                <div className="min-w-0 flex-1">
                    <h3 className="break-words">{name}</h3>
                    <p className="text-muted">{a.description || 'Hidden achievement'}</p>
                    <p className="text-[13px] text-muted tabular-nums">
                        {a.achieved ? <><Trophy size={13} className="mr-1 inline" aria-hidden />Unlocked</> : 'Locked'} · {a.percent.toFixed(1)}% of players{a.percent > 0 && <> · <span className="rar">{rarity(a.percent)}</span></>}
                        {flag && <> · <strong>{FLAGS[flag]}</strong></>}
                    </p>
                </div>
                <button className="btn" aria-expanded={open} aria-label={`Guide and note for ${name}`} onClick={toggle}>Guide</button>
            </div>
            {open && (
                <div className="mt-3 space-y-3">
                    <label className="block">
                        <span className="mb-1 block text-muted">Flag</span>
                        <select className="field" value={flag ?? ''} onChange={e => setFlag(e.target.value)}>
                            <option value="">None</option>
                            {Object.entries(FLAGS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                    </label>
                    <a className="btn" href={video} target="_blank" rel="noreferrer" onClick={() => track('guide.video')}>Find video guide</a>
                    <Notes storageKey={`vanguard-notes-${game.appid}-${a.apiname}`} oldKey={`vanguard-notes-${game.appid}-${name}`} label="Achievement note" feature="notes.achievement" />
                </div>
            )}
        </div>
    );
}

const SHOW = { all: 'All', locked: 'Locked', unlocked: 'Unlocked' };

function Achievements({ game }: { game: Game }) {
    const { data, isLoading, isError, refetch } = useAchievements(game);
    // Held here because a row scrolled far away is taken out of the page.
    const [open, setOpen] = useState<string[]>([]);
    const [show, setShow] = useState<keyof typeof SHOW>('all');
    const rawFlags = useStored(flagsKey(game.appid));
    const flags: Flags = rawFlags ? readJson<Flags>(flagsKey(game.appid), {}) : {};
    if (isLoading) return <p role="status" className="text-muted">Loading achievements…</p>;
    if (isError) return <Notice title="Couldn't load achievements"><button className="btn" onClick={() => refetch()}>Try again</button></Notice>;
    if (data?.private) return (
        <Notice title="Your achievements are private">
            <p>In Steam privacy settings, set “Game details” to Public, then try again.</p>
            <button className="btn" onClick={() => refetch()}>Try again</button>
        </Notice>
    );
    if (!data?.list.length) return <p className="text-muted">This game has no achievements.</p>;
    const done = data.list.filter(a => a.achieved).length;
    const rows = orderByFlag(data.list, flags).filter(a => show === 'all' || !!a.achieved === (show === 'unlocked'));
    return (
        <div className="space-y-4">
            <p className="tabular-nums">{done} of {data.list.length} unlocked</p>
            <progress className="meter" value={done} max={data.list.length} aria-label="Achievement progress" />
            <div role="group" aria-label="Show achievements" className="flex flex-wrap gap-2">
                {Object.entries(SHOW).map(([key, label]) => (
                    <button key={key} className={`btn btn-quiet ${show === key ? 'font-bold underline decoration-mark decoration-2 underline-offset-8' : ''}`}
                        aria-pressed={show === key} onClick={() => setShow(key as keyof typeof SHOW)}>{label}</button>
                ))}
            </div>
            {!rows.length && <p className="text-muted">No {show} achievements.</p>}
            <VirtualRows list rows={() => rows.map(a => ({
                key: a.apiname, size: 112,
                node: <div className="pb-3"><Achievement game={game} a={a} flags={flags} open={open.includes(a.apiname)}
                    toggle={() => setOpen(o => o.includes(a.apiname) ? o.filter(x => x !== a.apiname) : [...o, a.apiname])} /></div>,
            }))} />
        </div>
    );
}

const TABS = { achievements: 'Achievements', notes: 'Game notes', compare: 'Compare' };

function Beat({ game }: { game: Game }) {
    const { data, isError } = useTimeToBeat(game.display_appid || game.appid);
    if (isError) return <p className="text-muted">Couldn't get time to beat. Check the IGDB details in Settings.</p>;
    const parts = ([['Main story', data?.hastily], ['With extras', data?.normally], ['Everything', data?.completely]] as const)
        .filter(p => p[1]).map(([label, seconds]) => `${label} ${hours(seconds! / 60)}`);
    return parts.length ? <p className="text-muted tabular-nums">Time to beat: {parts.join(' · ')} (IGDB)</p> : null;
}

export default function GamePage({ game }: { game: Game }) {
    const { query } = useRoute();
    const tab = (query.get('tab') ?? 'achievements') as keyof typeof TABS;
    const { hidden, setHidden } = useHidden();
    const isHidden = hidden.includes(game.appid);
    const heading = useRef<HTMLHeadingElement>(null);

    useEffect(() => {
        track('game.open');
        document.title = `${game.name} · Shelf`;
        heading.current?.focus();
        window.scrollTo(0, 0);
        return () => { document.title = 'Shelf'; };
    }, [game.appid, game.name]);

    return (
        <div className="space-y-5">
            <button className="btn btn-quiet" onClick={() => (history.length > 1 ? history.back() : go('/library'))}><ArrowLeft size={16} aria-hidden />Back</button>
            <div className="card grid overflow-hidden md:grid-cols-[2fr_3fr]">
                <img src={art(game)} alt="" className="art aspect-[460/215] h-full"
                    onError={e => headerFallback(e.currentTarget, game.display_appid || game.appid)} />
                <div className="flex flex-col justify-center gap-3 p-5">
                    <h1 ref={heading} tabIndex={-1} className="text-[28px] break-words">{game.name}</h1>
                    <p className="text-muted tabular-nums">{game.playtime_forever ? `${hours(game.playtime_forever)} played` : played(game)}</p>
                    {game.shortcut && <p className="text-muted">A non-Steam game. Shelf counts its hours while it runs; Settings can keep it running in the tray.</p>}
                    {game.shortcut && <Repack appid={game.appid} />}
                    {game.shortcut && <GameOnThisPc appid={game.appid} />}
                    <Source game={game} />
                    <Beat game={game} />
                    <div className="flex flex-wrap gap-2">
                        <button className="btn btn-play" data-sound="play" onClick={() => launch(game)}><Play size={18} aria-hidden />Play</button>
                        <button className="btn" onClick={() => {
                            setHidden(game.appid, !isHidden);
                            if (!isHidden) { track('game.hide'); window.dispatchEvent(new CustomEvent('vanguard:hidden', { detail: game })); }
                        }}>{isHidden ? 'Unhide' : 'Hide'}</button>
                        <ListButtons game={game} className="btn" />
                    </div>
                </div>
            </div>
            <nav aria-label="Game sections" className="flex flex-wrap gap-2">
                {Object.entries(TABS).map(([key, label]) => (
                    <a key={key} href={`#/game/${game.appid}?tab=${key}`} aria-current={tab === key ? 'page' : undefined}
                        onClick={e => { e.preventDefault(); location.replace(`#/game/${game.appid}?tab=${key}`); }}
                        className={`btn btn-quiet ${tab === key ? 'font-bold underline decoration-mark decoration-2 underline-offset-8' : ''}`}>{label}</a>
                ))}
            </nav>
            {tab === 'notes' ? <Notes storageKey={`vanguard-notes-${game.appid}`} label="Game notes" feature="notes.game" />
                : tab === 'compare' ? <Compare game={game} />
                : <Achievements game={game} />}
        </div>
    );
}
