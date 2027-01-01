import { useWindowVirtualizer } from '@tanstack/react-virtual';
import { MoreHorizontal, X } from 'lucide-react';
import { ReactNode, useEffect, useRef, useState, useLayoutEffect } from 'react';
import { art, headerFallback } from '../lib/api';
import { openExternal } from '../lib/desktop';
import { go } from '../lib/route';
import { useList } from '../lib/lists';
import { shortcutUrl } from '../lib/shortcuts';
import { beforeLaunch } from '../lib/useShortcuts';
import { XpBar } from './Player';
import { useHidden } from '../lib/store';
import { track } from '../lib/usage';
import { Game } from '../types';

export function Dialog({ title, onClose, children, fade = true }: { title: string; onClose: () => void; children: ReactNode; fade?: boolean }) {
    const ref = useRef<HTMLDialogElement>(null);
    useEffect(() => {
        if (!ref.current?.open) ref.current?.showModal();
        // showModal focuses the first control (Close); move to the marked field instead.
        ref.current?.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    }, []);
    // The dialog stays mounted while it fades out. Without a fade it goes at once.
    const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
    useEffect(() => () => clearTimeout(timer.current), []);
    const closed = () => { if (fade) timer.current = setTimeout(onClose, 150); else onClose(); };
    return (
        <dialog ref={ref} className={`sheet ${fade ? 'fade' : ''}`} aria-label={title} onClose={closed}
            onClick={e => { if (e.target === ref.current) ref.current?.close(); }}>
            <div className="mb-4 flex items-center justify-between gap-4">
                <h2 className="text-xl">{title}</h2>
                <button className="btn btn-quiet" aria-label="Close" onClick={() => ref.current?.close()}><X size={18} aria-hidden /></button>
            </div>
            {children}
        </dialog>
    );
}

export function launch(game: Game) {
    track('game.launch');
    if (!game.shortcut) return openExternal(`steam://run/${game.appid}`);
    beforeLaunch(game.appid).then(go => { if (go) openExternal(shortcutUrl(game.appid)); });
}

/** The pin and Play Next buttons, shared by card menus and the game page. */
export function ListButtons({ game, className }: { game: Game; className: string }) {
    const pins = useList('vanguard-pins');
    const queue = useList('vanguard-queue');
    const pinned = pins.ids.includes(game.appid);
    const queued = queue.ids.includes(game.appid);
    return (
        <>
            <button className={className} onClick={() => { if (!pinned) track('game.pin'); pins.toggle(game.appid); }}>{pinned ? 'Unpin' : 'Pin'}</button>
            <button className={className} onClick={() => { if (!queued) track('queue.add'); queue.toggle(game.appid); }}>{queued ? 'Remove from Play Next' : 'Add to Play Next'}</button>
        </>
    );
}

export function CardMenu({ game }: { game: Game }) {
    const [open, setOpen] = useState(false);
    const ref = useRef<HTMLDivElement>(null);
    const { hidden, setHidden } = useHidden();
    const isHidden = hidden.includes(game.appid);
    useEffect(() => {
        if (!open) return;
        const close = (e: Event) => {
            if (e instanceof KeyboardEvent) {
                if (e.key !== 'Escape') return;
                ref.current?.querySelector('button')?.focus();
            } else if (ref.current?.contains(e.target as Node)) return;
            setOpen(false);
        };
        document.addEventListener('pointerdown', close);
        document.addEventListener('keydown', close);
        return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); };
    }, [open]);

    return (
        <div ref={ref} className="relative" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false); }}>
            <button className="btn btn-quiet" aria-expanded={open} aria-label={`More actions for ${game.name}`} onClick={() => setOpen(!open)}>
                <MoreHorizontal size={18} aria-hidden />
            </button>
            {(
                <div data-closed={!open || undefined} className="menu card absolute right-0 bottom-full z-10 mb-1 flex w-56 flex-col p-1 shadow-xl">
                    <button className="btn btn-quiet justify-start" onClick={() => go(`/game/${game.appid}`)}>View details</button>
                    <ListButtons game={game} className="btn btn-quiet justify-start text-left" />
                    <button className="btn btn-quiet justify-start" onClick={() => {
                        setOpen(false);
                        setHidden(game.appid, !isHidden);
                        if (!isHidden) { track('game.hide'); window.dispatchEvent(new CustomEvent('vanguard:hidden', { detail: game })); }
                    }}>{isHidden ? 'Unhide' : 'Hide'}</button>
                </div>
            )}
        </div>
    );
}

/** The store a game comes from, and whether it still needs installing. */
export function Source({ game, className = '' }: { game: Game; className?: string }) {
    return (
        <span className={`flex flex-wrap items-center gap-1 text-[13px] ${className}`}>
            <span className="chip" data-store={game.store ?? 'Steam'}>{game.store ?? 'Steam'}</span>
            {game.installed === false && <span className="chip chip-missing">Not installed</span>}
        </span>
    );
}

export function GameCard({ game, meta, progress }: { game: Game; meta: string; progress?: { done: number; total: number } }) {
    return (
        <li className="card lift relative flex min-w-0 flex-col">
            {progress && progress.total > 0 && progress.done === progress.total && <span className="stamp" aria-hidden>100%</span>}
            <a href={`#/game/${game.appid}`} className="press block rounded-t-[6px]" aria-label={`${game.name}, ${game.store ?? 'Steam'}${game.installed === false ? ', not installed' : ''}, ${meta}${progress && !meta.includes(' of ') ? `, ${progress.done} of ${progress.total} achievements` : ''}`}>
                <img src={art(game)} alt="" loading="lazy" className="art aspect-[460/215] rounded-t-[6px]"
                    onError={e => headerFallback(e.currentTarget, game.display_appid || game.appid)} />
                <span className="card-name line-clamp-2 px-3 pt-2 font-bold break-words">{game.name}</span>
                <Source game={game} className="px-3 pt-1" />
                <span className="block px-3 text-[13px] text-muted tabular-nums">{meta}</span>
                {progress && <XpBar value={progress.done} max={progress.total} className="mx-3 mt-1" />}
            </a>
            <div className="mt-auto flex items-center gap-2 p-2">
                <button className="btn flex-1" data-sound="play" onClick={() => launch(game)} aria-label={`Play ${game.name}`}>Play</button>
                <CardMenu game={game} />
            </div>
        </li>
    );
}

export const grid = 'grid grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),1fr))] gap-4';

export function Notice({ title, children }: { title: string; children?: ReactNode }) {
    return (
        <div className="card mx-auto flex max-w-xl flex-col items-start gap-3 p-6">
            <h2 className="text-xl">{title}</h2>
            {children}
        </div>
    );
}

export function AchievementIcon({ src }: { src?: string }) {
    return (
        <img src={src} alt="" loading="lazy" className="size-12 shrink-0 rounded-lg bg-line"
            // Steam moved newer icons to another address.
            onError={e => {
                const next = e.currentTarget.src.replace(/^.*\/images\/apps\//, 'https://shared.akamai.steamstatic.com/community_assets/images/apps/');
                if (next !== e.currentTarget.src) e.currentTarget.src = next;
            }} />
    );
}

export interface Row { key: string; size: number; node: ReactNode }

/**
 * A page-scrolled list that only puts the rows near the viewport in the page.
 * `rows` is given the list's width, so a grid can work out its columns.
 */
export function VirtualRows({ rows, list = false }: { rows: (width: number) => Row[]; list?: boolean }) {
    const box = useRef<HTMLElement | null>(null);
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

    const all = width ? rows(width) : [];
    const virtual = useWindowVirtualizer({
        count: all.length, scrollMargin: top, overscan: 3,
        estimateSize: i => all[i].size, getItemKey: i => all[i].key,
    });
    const Box = list ? 'ul' : 'div', Item = list ? 'li' : 'div';

    return (
        <Box ref={(el: HTMLElement | null) => { box.current = el; }} className="relative" style={{ height: virtual.getTotalSize() }}>
            {virtual.getVirtualItems().map(({ index, key, start }) => (
                // `top`, not `transform`: a transform would trap each card menu under the next row.
                <Item key={key} data-index={index} ref={virtual.measureElement} className="absolute inset-x-0" style={{ top: start - top }}>
                    {all[index].node}
                </Item>
            ))}
        </Box>
    );
}
