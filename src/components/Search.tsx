import { useQueryClient } from '@tanstack/react-query';
import { Command } from 'cmdk';
import { go } from '../lib/route';
import { Game } from '../types';
import { Dialog } from './ui';

const item = 'flex min-h-10 cursor-pointer items-center rounded-lg px-3 aria-selected:bg-line aria-selected:font-bold [content-visibility:auto] [contain-intrinsic-size:auto_2.5rem]';

export default function Search({ games, onClose }: { games: Game[]; onClose: () => void }) {
    const client = useQueryClient();
    const run = (action: () => void) => () => { onClose(); action(); };
    return (
        // No fade: this is opened from the keyboard many times a day.
        <Dialog title="Search" onClose={onClose} fade={false}>
            <Command label="Search games and actions">
                <Command.Input data-autofocus className="field mb-2" placeholder="Hades" />
                <Command.List className="max-h-80 overflow-y-auto overscroll-contain">
                    <Command.Empty className="p-3 text-muted">No match. Try part of a game's name.</Command.Empty>
                    <Command.Group heading="Go to">
                        <Command.Item className={item} onSelect={run(() => go('/'))}>Home</Command.Item>
                        <Command.Item className={item} onSelect={run(() => go('/library'))}>Library</Command.Item>
                        <Command.Item className={item} onSelect={run(() => go('/library?filter=hidden'))}>Hidden games</Command.Item>
                        <Command.Item className={item} onSelect={run(() => go('/stats'))}>Stats</Command.Item>
                        <Command.Item className={item} onSelect={run(() => client.invalidateQueries())}>Refresh data</Command.Item>
                    </Command.Group>
                    <Command.Group heading="Games">
                        {games.map(g => (
                            <Command.Item key={g.appid} value={`${g.name} ${g.appid}`} className={item} onSelect={run(() => go(`/game/${g.appid}`))}>{g.name}</Command.Item>
                        ))}
                    </Command.Group>
                </Command.List>
            </Command>
        </Dialog>
    );
}
