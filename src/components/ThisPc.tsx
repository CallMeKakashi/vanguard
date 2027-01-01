import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { folderName, gameFolders, portable, portablePath, rulesFor, SaveRule } from '../lib/device';
import { invoke, isRunning, Save, SyncReport, syncSave, TIME_KEY, useDevice, useSaves } from '../lib/useShortcuts';
import { useStored } from '../lib/store';

const when = (seconds: number | null | undefined) => seconds ? new Date(seconds * 1000).toLocaleString() : 'nothing there';

const summary = (r: SyncReport) => {
    const parts = ([[r.push.length, 'to the synced copy'], [r.pull.length, 'to this PC'], [r.remove_synced.length, 'removed from the synced copy'], [r.remove_local.length, 'removed here']] as const)
        .filter(p => p[0]).map(([n, what]) => `${n} ${what}`);
    return parts.length ? `Files: ${parts.join(', ')}.` : r.conflicts.length ? '' : 'Both sides match.';
};

/** One save folder: compare first, then sync. A conflict is settled by picking a side. */
function SaveFolder({ save, here, synced, blocked }: { save: Save; here?: number | null; synced?: number | null; blocked: () => Promise<boolean> }) {
    const client = useQueryClient();
    const [report, setReport] = useState<SyncReport>();
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const args = { name: save.name, folder: save.local };
    const backups = useQuery({ queryKey: ['backups', save.name, save.local], queryFn: () => invoke<number[]>('save_backups', args) }).data;

    const run = async (work: () => Promise<void>) => {
        setBusy(true);
        setMessage('');
        try {
            if (await blocked()) setMessage('Close the game first.');
            else await work();
        } catch (error) {
            setMessage(`Couldn't do that: ${error}`);
        }
        await Promise.all(['saves', 'backups', 'save-rules'].map(k => client.invalidateQueries({ queryKey: [k] })));
        setBusy(false);
    };
    const sync = (apply: boolean, keep?: 'local' | 'synced') => run(async () => {
        const next = await syncSave(save, apply, keep);
        setReport(next.applied ? undefined : next);
        if (next.applied) setMessage('Synced.');
        // The first sync here also tells the other PCs about this folder.
        if (next.applied) await invoke('save_rules_write', { text: JSON.stringify(await sharedWith(save), null, 2) });
    });

    return (
        <div className="space-y-2 border-t border-line pt-2">
            <p className="break-words">Saves in {save.local}: {when(here)}. Synced copy: {when(synced)}.</p>
            <div className="flex flex-wrap gap-2">
                <button className="btn" disabled={busy} onClick={() => sync(false)}>Compare</button>
                {report && !report.conflicts.length && <button className="btn" disabled={busy} onClick={() => sync(true)}>Sync</button>}
                {!!report?.conflicts.length && <>
                    <button className="btn" disabled={busy} onClick={() => sync(true, 'local')}>Keep this PC's</button>
                    <button className="btn" disabled={busy} onClick={() => sync(true, 'synced')}>Keep the synced copy</button>
                </>}
            </div>
            <div role="status">
                {report && <p>{summary(report)}{report.conflicts.length > 0 && ` Different on both sides: ${report.conflicts.length} (${report.conflicts.slice(0, 5).join(', ')}${report.conflicts.length > 5 ? ', …' : ''}). The side you don't keep is backed up.`}</p>}
                {report?.first && <p>First sync on this PC. Your saves here are backed up before anything changes.</p>}
                {message && <p>{message}</p>}
            </div>
            {!!backups?.length && (
                <label className="block">Restore a backup
                    <select className="field mt-1" value="" disabled={busy} onChange={async e => {
                        const time = Number(e.target.value);
                        if (await window.confirm(`Put the files backed up on ${when(time)} back into this PC's save folder? What they replace is backed up.`)) {
                            run(async () => { await invoke('save_restore', { ...args, time }); setMessage('Restored.'); });
                        }
                    }}>
                        <option value="">Choose…</option>
                        {backups.map(time => <option key={time} value={time}>{when(time)}</option>)}
                    </select>
                </label>
            )}
        </div>
    );
}

/** The shared rules with this one in place. Reads the file again so another PC's additions stay. */
async function sharedWith({ name, game, folder }: Save): Promise<SaveRule[]> {
    // Only these go in the file, not what this PC or this screen knows about them.
    const rule: SaveRule = { name, game, folder };
    const text = await invoke<string | null>('save_rules');
    const rules = text ? JSON.parse(text) as SaveRule[] : [];
    return [...rules.filter(r => r.name !== rule.name), rule];
}

interface Found { folder: string; changed: number }

/** Looks for a game's save folders; the player says which of them are right. */
function FindSaves({ name, gameFolder, played, known, add }: { name: string; gameFolder: string; played: number; known: string[]; add: (folder: string) => Promise<void> }) {
    const [found, setFound] = useState<Found[]>();
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const find = async () => {
        setBusy(true);
        setMessage('Looking…');
        const folders = await invoke<string[]>('find_saves', { name, game: gameFolder, played });
        const changed = await invoke<(number | null)[]>('folders_changed', { folders });
        const have = known.map(k => portablePath(k).toLowerCase());
        const there = folders.flatMap((folder, i) => changed[i] && !have.includes(portablePath(folder).toLowerCase()) ? [{ folder, changed: changed[i]! }] : [])
            .sort((a, b) => b.changed - a.changed);
        setFound(there);
        setMessage((there.length ? 'Newest first. Add only folders that hold this game\'s saves.' : 'No new save folder found. Add one by hand.'));
        setBusy(false);
    };
    return (
        <div className="space-y-2">
            <button className="btn" disabled={busy} onClick={() => find().catch(e => { setMessage(`Couldn't search: ${e}`); setBusy(false); })}>Find save folders</button>
            <p role="status">{message}</p>
            {found?.map(f => (
                <div key={f.folder} className="flex flex-wrap items-center gap-2">
                    <span className="min-w-0 break-words">{f.folder} (changed {when(f.changed)})</span>
                    <button className="btn" aria-label={`Add ${f.folder}`} onClick={() => add(f.folder).then(() => setFound(list => list?.filter(x => x !== f)))}>Add</button>
                </div>
            ))}
        </div>
    );
}

/** On a non-Steam game's page: where its saves are, and syncing them. */
export function GameOnThisPc({ appid }: { appid: number }) {
    const client = useQueryClient();
    const { device, game, saves, checked } = useSaves(appid);
    const [message, setMessage] = useState('');
    const times = useStored(TIME_KEY);
    if (!device || !game) return null;
    const played = Math.max(game.lastPlayed, (times ? JSON.parse(times)[appid]?.last : 0) ?? 0);
    const add = async (folder: string) => {
        setMessage('');
        try {
            // A name no rule has yet, reading the file again: one may have been added a moment ago.
            const text = await invoke<string | null>('save_rules');
            const taken = new Set([...device.rules, ...(text ? JSON.parse(text) as SaveRule[] : [])].map(r => r.name.toLowerCase()));
            let name = folderName(game.name);
            for (let n = 2; taken.has(name.toLowerCase()); n++) name = `${folderName(game.name)} ${n}`;
            const rule = { name, game: game.name, folder: portablePath(portable(folder, game.startDir)), local: folder };
            await invoke('save_rules_write', { text: JSON.stringify(await sharedWith(rule), null, 2) });
            await client.invalidateQueries({ queryKey: ['save-rules'] });
        } catch (error) {
            setMessage(`Couldn't add that folder: ${error}`);
        }
    };
    const choose = async () => {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const folder = await open({ directory: true, defaultPath: game.startDir || undefined });
        if (folder) await add(folder);
    };
    return (
        <div className="space-y-2 text-muted">
            {!saves.length && <p>No save folder is known for this game.</p>}
            {checked && saves.map((s, i) => <SaveFolder key={s.local} save={saves[i]} here={s.here} synced={s.synced} blocked={async () => await isRunning(appid) ?? !(await window.confirm(`Shelf can't tell whether ${game.name} is running. Is it closed?`))} />)}
            {device.sync && <>
                <FindSaves name={game.name} gameFolder={game.startDir} played={played} known={saves.map(s => s.local)} add={add} />
                <button className="btn" onClick={choose}>Add a save folder by hand</button>
            </>}
            <p role="status">{message}</p>
        </div>
    );
}

function Background() {
    const [on, setOn] = useState<boolean>();
    const [failed, setFailed] = useState(false);
    useEffect(() => { invoke<boolean>('background').then(setOn); }, []);
    return (
        <>
            <label className="flex min-h-10 items-center justify-between gap-3">Count playtime in the background
                <input type="checkbox" checked={!!on} disabled={on === undefined} onChange={e => {
                    const next = e.target.checked;
                    setFailed(false);
                    invoke('set_background', { on: next }).then(() => setOn(next), () => setFailed(true));
                }} />
            </label>
            <p className="text-muted">Shelf starts with Windows and closing its window leaves it in the tray. Use Quit there to stop it.</p>
            {failed && <p role="alert">Couldn't change that. Try again.</p>}
        </>
    );
}

/** In Settings: what was detected on this computer. */
export function ThisPc() {
    const device = useDevice();
    if (!device) return <p role="status" className="text-muted">Looking at this PC…</p>;
    const folders = gameFolders(device.shortcuts.filter(s => s.installed).map(s => s.startDir));
    const unsaved = device.shortcuts.filter(s => s.installed && !rulesFor(device.rules, s.name, s.startDir).length).map(s => s.name);
    return (
        <>
        <Background />
        <dl className="space-y-2 break-words">
            <div><dt className="text-muted">Steam accounts</dt><dd>{device.steamUsers.join(', ') || 'None found'}</dd></div>
            <div><dt className="text-muted">Game folders</dt><dd>{folders.join(', ') || 'None found'}</dd></div>
            <div><dt className="text-muted">Sync folder</dt><dd>{device.sync ?? 'iCloud Drive not found'}</dd></div>
            <div><dt className="text-muted">Save folders listed</dt><dd>{device.rules.length || 'None yet'}</dd></div>
            {unsaved.length > 0 && <div><dt className="text-muted">Installed games with no known save folder</dt><dd>{unsaved.join(', ')}</dd></div>}
        </dl>
        </>
    );
}
