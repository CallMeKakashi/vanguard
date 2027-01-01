import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { writeWhenClosed } from '../lib/autosync';
import { parseShortcuts } from '../lib/shortcuts';
import { invoke, useRead } from '../lib/useShortcuts';

export interface Account { id: string; name: string; shortcuts: number[]; collections: string | null }

/** Writes once Steam has been closed by the player. Nothing when they cancel the wait or leave. */
export const writeSteam = (account: string, change: object, say: (message: string) => void, stopped: () => boolean) => writeWhenClosed(
    () => invoke<boolean>('steam_running'),
    () => invoke<number>('steam_write', { account, change }),
    () => say('Waiting for Steam to close. Exit it from its tray icon; Shelf will not close it for you.'),
    stopped,
);

/** In Settings: brings one account's Not Installed collection and library icons up to date. */
export default function SteamFiles() {
    const client = useQueryClient();
    const { data: games } = useRead();
    const { data: accounts } = useQuery({ queryKey: ['steam-accounts'], queryFn: () => invoke<Account[]>('steam_accounts') });
    const [chosen, setChosen] = useState('');
    const [message, setMessage] = useState('');
    const [waiting, setWaiting] = useState(false);
    const stop = useRef(false);
    // A write left waiting would change Steam long after.
    useEffect(() => () => { stop.current = true; }, []);

    if (!accounts || !games) return <p role="status" className="text-muted">Reading Steam's files…</p>;
    const listed = accounts.map(a => ({ ...a, count: parseShortcuts(new Uint8Array(a.shortcuts)).length }));
    const account = listed.find(a => a.id === chosen) ?? [...listed].sort((a, b) => b.count - a.count)[0];
    if (!account) return <p className="text-muted">No Steam account found on this PC.</p>;

    const own = new Set(parseShortcuts(new Uint8Array(account.shortcuts)).map(s => s.appid));
    const mine = games.filter(g => own.has(g.appid));
    // A game Shelf cannot judge stays as it is.
    const missing = mine.filter(g => g.installed === false);
    const installed = mine.filter(g => g.installed === true);

    const apply = async () => {
        setWaiting(true);
        stop.current = false;
        try {
            const change = { fillIcons: true, collections: [{ name: 'Not Installed', add: missing.map(g => g.appid), remove: installed.map(g => g.appid) }] };
            const changed = await writeSteam(account.id, change, setMessage, () => stop.current);
            if (changed === undefined) return setMessage('Nothing was changed.');
            setMessage(changed ? 'Updated. The old files are backed up. Start Steam to see it.' : 'Already up to date.');
            await Promise.all(['shortcuts', 'collections', 'steam-accounts'].map(k => client.invalidateQueries({ queryKey: [k] })));
        } catch (error) {
            setMessage(`Nothing more was changed: ${error}`);
        } finally {
            setWaiting(false);
        }
    };

    return (
        <>
            <label className="block">Steam account
                <select className="field mt-1" value={account.id} disabled={waiting} onChange={e => { setChosen(e.target.value); setMessage(''); }}>
                    {listed.map(a => <option key={a.id} value={a.id}>{a.name || a.id} ({a.count} non-Steam games)</option>)}
                </select>
            </label>
            <p className="break-words">Puts {missing.length} in the Not Installed collection{missing.length > 0 && `: ${missing.map(g => g.name).join(', ')}`}. Takes installed games out of it, and sets icons that are missing.</p>
            <div className="flex flex-wrap gap-2">
                <button className="btn" disabled={waiting} onClick={apply}>Update Steam</button>
                {waiting && <button className="btn" onClick={() => { stop.current = true; }}>Cancel</button>}
            </div>
            <p role="status" className="text-muted">{message}</p>
        </>
    );
}
