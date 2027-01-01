import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { parseEpicInstalls } from '../lib/device';
import { buildProfile, planSetup, ProfileGame, programs, Setup, setupChange } from '../lib/profile';
import { parseCollections, parseShortcuts } from '../lib/shortcuts';
import { invoke, useRead } from '../lib/useShortcuts';
import { Account, writeSteam } from './SteamFiles';

const readProfile = async () => {
    const found = await invoke<{ text: string; art: string[] } | null>('profile_read');
    return found && { games: JSON.parse(found.text) as ProfileGame[], art: found.art };
};
const shortcutsOf = (account: Account, hidden = false) => parseShortcuts(new Uint8Array(account.shortcuts), hidden);

/** In Settings: saves this PC's library for the others, or sets this PC up from it. */
export default function SetUpPc() {
    const client = useQueryClient();
    const { data: games } = useRead();
    const { data: accounts } = useQuery({ queryKey: ['steam-accounts'], queryFn: () => invoke<Account[]>('steam_accounts') });
    const [chosen, setChosen] = useState('');
    const [preview, setPreview] = useState<{ setup: Setup; art: string[] }>();
    const [picked, setPicked] = useState(new Map<string, string>());
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const stop = useRef(false);
    useEffect(() => () => { stop.current = true; }, []);

    if (!accounts || !games) return <p role="status" className="text-muted">Reading Steam's files…</p>;
    const account = accounts.find(a => a.id === chosen) ?? [...accounts].sort((a, b) => b.shortcuts.length - a.shortcuts.length)[0];
    if (!account) return <p className="text-muted">No Steam account found on this PC. Sign in to Steam once.</p>;

    const run = async (work: () => Promise<void>) => {
        setBusy(true);
        setMessage('');
        stop.current = false;
        try { await work(); } catch (error) { setMessage(`Couldn't do that: ${error}`); }
        setBusy(false);
    };

    const save = () => run(async () => {
        const mine = shortcutsOf(account);
        const real = new Map(games.filter(g => g.launcher && g.installed).map(g => [g.appid, g]));
        const collections = parseCollections(account.collections ? [account.collections] : []);
        const profile = buildProfile((await readProfile())?.games ?? [], mine, collections, real);
        await invoke('profile_write', { account: account.id, text: JSON.stringify(profile, null, 2), appids: mine.map(s => s.appid) });
        setMessage(`Saved ${profile.length} games to the sync folder.`);
    });

    const look = async (chosenByHand: Map<string, string>) => {
        const profile = await readProfile();
        if (!profile) return setMessage('No library saved yet. Save it on your other PC first.');
        const paths = programs(profile.games);
        const found = await invoke<(string | null)[]>('locate', { paths });
        const located = new Map([...paths.flatMap((p, i) => found[i] ? [[p, found[i]!] as const] : []), ...chosenByHand]);
        const installs = parseEpicInstalls(await invoke<string | null>('epic_installs') ?? '');
        const there = await invoke<boolean[]>('files_exist', { paths: installs.map(i => i.dir) });
        setPreview({ setup: planSetup(profile.games, shortcutsOf(account, true), located, installs.filter((_, i) => there[i])), art: profile.art });
    };

    const pick = (exe: string) => run(async () => {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const file = await open({ filters: [{ name: 'Programs', extensions: ['exe'] }] });
        if (!file) return;
        const next = new Map(picked).set(exe, file);
        setPicked(next);
        await look(next);
    });

    const apply = () => run(async () => {
        const changed = await writeSteam(account.id, setupChange(preview!.setup, preview!.art), setMessage, () => stop.current);
        if (changed === undefined) return setMessage('Nothing was changed.');
        setPreview(undefined);
        setMessage(changed ? 'Done. The old files are backed up. Start Steam to see it.' : 'Already up to date.');
        await Promise.all(['shortcuts', 'collections', 'steam-accounts'].map(k => client.invalidateQueries({ queryKey: [k] })));
    });

    const setup = preview?.setup;
    return (
        <>
            <label className="block">Steam account
                <select className="field mt-1" value={account.id} disabled={busy} onChange={e => { setChosen(e.target.value); setPreview(undefined); setMessage(''); }}>
                    {accounts.map(a => <option key={a.id} value={a.id}>{a.name || a.id} ({shortcutsOf(a).length} non-Steam games)</option>)}
                </select>
            </label>
            <div className="flex flex-wrap gap-2">
                <button className="btn" disabled={busy} onClick={save}>Save this PC's library</button>
                <button className="btn" disabled={busy} onClick={() => run(() => look(picked))}>Set up this PC</button>
            </div>
            {setup && <>
                <p className="break-words">Adds {setup.add.length}{setup.add.length > 0 && `: ${setup.add.map(g => g.name).join(', ')}`}. {setup.here.length} already here stay as they are and join their collections.</p>
                {setup.missing.length > 0 && <>
                    <p>Can't be set up:</p>
                    <ul className="space-y-1">
                        {setup.missing.map(({ game, why }) => (
                            <li key={game.appid} className="flex flex-wrap items-center gap-2">
                                <span className="min-w-0 break-words">{game.name}. {why}.</span>
                                {why.startsWith('Not found') && <button className="btn" disabled={busy} aria-label={`Find ${game.name}`} onClick={() => pick(game.exe)}>Find it</button>}
                            </li>
                        ))}
                    </ul>
                </>}
                <button className="btn" disabled={busy || !(setup.add.length + setup.here.length)} onClick={apply}>Add to Steam</button>
            </>}
            {busy && <button className="btn" onClick={() => { stop.current = true; }}>Cancel</button>}
            <p role="status" className="text-muted">{message}</p>
        </>
    );
}
