import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { invoke, useRead } from '../lib/useShortcuts';

interface Status { setup: string; setupThere: boolean; downloaded: boolean; exe: string | null; fixed: boolean; log: string[] }

/** On a repack's page: what is installed, what Windows blocked, and moving, uninstalling or removing it. */
export default function Repack({ appid }: { appid: number }) {
    const { data: games } = useRead();
    const launcher = games?.find(g => g.appid === appid)?.launcher;
    const client = useQueryClient();
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    const args = { folder: launcher?.folder, appid: launcher?.id };
    const enabled = !!launcher;
    const { data: status, error } = useQuery({ queryKey: ['repack', appid], queryFn: () => invoke<Status>('repack_status', args), enabled });
    // Asking Defender is slow, so it is done only for a game that is not installed.
    const detections = useQuery({ queryKey: ['detections', appid], queryFn: () => invoke<string[]>('repack_detections', args), enabled: !!status && !status.exe }).data;
    if (!launcher) return null;
    if (error) return <p className="text-muted">Couldn't read the repack launcher: {String(error)}</p>;
    if (!status) return null;

    const run = async (work: () => Promise<string>) => {
        setBusy(true);
        setMessage('');
        try {
            setMessage(await work());
        } catch (failure) {
            setMessage(`Couldn't do that: ${failure}`);
        }
        await Promise.all(['repack', 'shortcuts', 'steam-accounts', 'collections'].map(k => client.invalidateQueries({ queryKey: [k] })));
        setBusy(false);
    };
    const locate = async () => {
        const { open } = await import('@tauri-apps/plugin-dialog');
        const exe = await open({ filters: [{ name: 'Program', extensions: ['exe'] }] });
        if (exe) await run(async () => { await invoke('repack_locate', { ...args, exe }); return 'Saved. Desktop shortcuts and Windows\' uninstall entry still point to the old place.'; });
    };
    const remove = () => run(async () => {
        if (await invoke<boolean>('steam_running')) return 'Exit Steam from its tray icon first, then try again.';
        const accounts = await invoke<{ id: string }[]>('steam_accounts');
        // An account without this shortcut is left as it is.
        for (const { id } of accounts) {
            await invoke('steam_write', { account: id, change: { remove: [appid] } });
        }
        await invoke('repack_forget', args);
        return 'Removed from Steam and from the launcher list. Both were backed up. The installer files are still there.';
    });

    return (
        <div className="space-y-2 text-muted">
            <p className="break-words">{status.exe ? `Installed: ${status.exe}` : status.setupThere ? 'Not installed. Press Play to run the installer.' : `Installer not found: ${status.setup}. Is the drive connected?`}</p>
            {!status.exe && status.downloaded && <p>Windows marked this installer as downloaded from the internet, so SmartScreen may block it. Shelf never removes that mark; if you trust the file, decide that in Windows.</p>}
            {!status.exe && !!detections?.length && (
                <div role="alert">
                    <p><strong>Microsoft Defender reported this installer's folder.</strong> Shelf never overrides Defender. See Windows Security, Protection history.</p>
                    {detections.map(d => <p key={d} className="break-words">{d}</p>)}
                </div>
            )}
            {!status.exe && status.log.map(line => <p key={line} className="break-words">{line}</p>)}
            <div className="flex flex-wrap gap-2">
                {!status.fixed && <button className="btn" disabled={busy} onClick={locate}>{status.exe ? 'I moved it' : 'Find the installed game'}</button>}
                {status.exe && <button className="btn" disabled={busy} onClick={() => run(async () => { await invoke('repack_uninstall', args); return 'The uninstaller is open.'; })}>Uninstall</button>}
                {!status.exe && <button className="btn" disabled={busy} onClick={async () => { if (await window.confirm('Remove this game from Steam and from the repack launcher?')) remove(); }}>Remove from Steam</button>}
            </div>
            <p role="status">{message}</p>
        </div>
    );
}
