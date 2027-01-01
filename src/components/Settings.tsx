import type { Update } from '@tauri-apps/plugin-updater';
import { ReactNode, useState } from 'react';
import { version } from '../../package.json';
import { useCredentials } from '../lib/api';
import { cacheClear } from '../lib/cache';
import { desktop, openExternal, saveFile } from '../lib/desktop';
import { go } from '../lib/route';
import { SOUND_KEY } from '../lib/sfx';
import { useStored, write } from '../lib/store';
import { FEATURES, Feature, readUsage, resetUsage, track } from '../lib/usage';
import Credentials from './Auth';
import SetUpPc from './SetUpPc';
import SteamFiles from './SteamFiles';
import { ThisPc } from './ThisPc';

function Usage() {
    const [data, setData] = useState(readUsage);
    const rows = (Object.keys(FEATURES) as Feature[]).map(f => ({
        f, count: Object.values(data.features[f]?.months ?? {}).reduce((a, b) => a + b, 0), last: data.features[f]?.last,
    })).sort((a, b) => b.count - a.count);
    const unused = rows.filter(r => !r.count);

    const exportData = () => {
        const all = Object.fromEntries(Object.keys(localStorage)
            .filter(isOwn)
            .map(k => [k, localStorage.getItem(k)]));
        saveFile('shelf-data.json', new Blob([JSON.stringify(all, null, 2)], { type: 'application/json' })).catch(e => console.error(e));
    };

    return (
        <div className="space-y-3">
            <p className="text-muted">Counted on this device since {data.since}. Nothing is sent anywhere.</p>
            <table className="w-full tabular-nums">
                <thead><tr className="text-left text-muted"><th>Feature</th><th>Uses</th><th>Last used</th></tr></thead>
                <tbody>{rows.filter(r => r.count).map(r => <tr key={r.f} className="border-t border-line"><td>{FEATURES[r.f]}</td><td>{r.count}</td><td>{r.last}</td></tr>)}</tbody>
            </table>
            {unused.length > 0 && <p><strong>Never used:</strong> {unused.map(r => FEATURES[r.f]).join(', ')}</p>}
            <div className="flex flex-wrap gap-2">
                <button className="btn" onClick={exportData}>Export my data</button>
                <button className="btn" onClick={() => { resetUsage(); setData(readUsage()); }}>Reset usage counts</button>
            </div>
        </div>
    );
}

const RELEASES = 'https://github.com/CallMeKakashi/vanguard/releases';

/** Checks the latest release and installs it; the app only takes a download signed with its own key. */
function Updates() {
    const [update, setUpdate] = useState<Update>();
    const [message, setMessage] = useState('');
    const [busy, setBusy] = useState(false);
    if (!desktop) return null;
    const run = async (work: () => Promise<void>, failed: string) => {
        setBusy(true);
        try { await work(); } catch (error) { console.error(error); setMessage(failed); }
        setBusy(false);
    };
    const check = () => run(async () => {
        setMessage('');
        const { check } = await import('@tauri-apps/plugin-updater');
        const found = await check();
        setUpdate(found ?? undefined);
        if (!found) setMessage('You are up to date.');
    }, "Couldn't check. Try again.");
    const install = () => run(async () => {
        let size = 0, got = 0;
        await update!.downloadAndInstall(event => {
            if (event.event === 'Started') size = event.data.contentLength ?? 0;
            if (event.event === 'Progress') got += event.data.chunkLength;
            setMessage(size ? `Downloading… ${Math.round(got / size * 100)}%` : 'Downloading…');
        });
        // Windows closes Shelf to install and opens it again; elsewhere Shelf restarts itself.
        const { relaunch } = await import('@tauri-apps/plugin-process');
        await relaunch();
    }, "Couldn't install. Download it from the releases page instead.");
    return (
        <div className="flex flex-wrap items-center gap-2">
            {update
                ? <button className="btn" disabled={busy} onClick={install}>Install {update.version}</button>
                : <button className="btn" disabled={busy} onClick={check}>Check for updates</button>}
            {message.startsWith("Couldn't install") && <button className="btn" onClick={() => openExternal(RELEASES)}>Open releases</button>}
            <span role="status" className="text-muted">{message}</span>
        </div>
    );
}

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
    <section aria-label={title} className="grid gap-3 border-t border-line py-6 md:grid-cols-[12rem_1fr]">
        <h2 className="text-xl">{title}</h2>
        <div className="min-w-0 space-y-3">{children}</div>
    </section>
);

/** The keys that hold the user's own data. Sign-in details are never among them. */
const isOwn = (k: string) => k === 'vanguard-usage' || k === 'vanguard-spend' || k === 'vanguard-shortcut-time' || k === 'vanguard-playtime-moved' || k === 'vanguard-shortcut-folders' || k.startsWith('vanguard-snapshots-') || k.startsWith('vanguard-played-')
    || k.startsWith('vanguard-notes-') || k.startsWith('vanguard-flags-') || ['vanguard-blacklist', 'vanguard-pins', 'vanguard-queue'].includes(k);

/** A value of the wrong shape would break every screen that reads it. Notes are plain text. */
function checkShape(key: string, raw: string) {
    if (key.startsWith('vanguard-notes-') || key === 'vanguard-playtime-moved') return;
    const value = JSON.parse(raw);
    const list = key.startsWith('vanguard-snapshots-') || ['vanguard-blacklist', 'vanguard-pins', 'vanguard-queue'].includes(key);
    const ok = list ? Array.isArray(value) : !!value && typeof value === 'object' && !Array.isArray(value)
        && (key !== 'vanguard-usage' || typeof value.features === 'object');
    if (!ok) throw new Error(key);
}

function Import() {
    const [message, setMessage] = useState('');
    return (
        <>
            <label className="block">Import a saved file
                <input type="file" accept="application/json,.json" className="field mt-1" onChange={async e => {
                    const input = e.currentTarget;
                    try {
                        const data = JSON.parse(await input.files![0].text());
                        const entries = Object.entries(data).filter((x): x is [string, string] => isOwn(x[0]) && typeof x[1] === 'string');
                        entries.forEach(([k, v]) => checkShape(k, v));
                        if (!entries.length) throw new Error('empty');
                        entries.forEach(([k, v]) => write(k, v));
                        setMessage(`Imported ${entries.length} ${entries.length === 1 ? 'item' : 'items'}.`);
                    } catch {
                        setMessage("That file isn't a Shelf export. Nothing was changed.");
                    }
                    input.value = '';
                }} />
            </label>
            <p role="status" className="text-muted">{message}</p>
        </>
    );
}

function Igdb() {
    const [id, setId] = useState(() => localStorage.getItem('vanguard-igdb-id') ?? '');
    const [secret, setSecret] = useState(() => localStorage.getItem('vanguard-igdb-secret') ?? '');
    const [saved, setSaved] = useState(false);
    return (
        <form className="space-y-3" onSubmit={e => {
            e.preventDefault();
            write('vanguard-igdb-id', id.trim());
            write('vanguard-igdb-secret', secret.trim());
            setSaved(true);
        }}>
            <p className="text-muted">Optional. Steam doesn't say how long a game takes, so Shelf asks IGDB. Register a free application with Twitch and paste its details here.</p>
            <a className="block underline" href="https://dev.twitch.tv/console/apps" target="_blank" rel="noreferrer">Open the Twitch developer console</a>
            <label className="block">Client ID<input className="field mt-1" value={id} autoComplete="off" onChange={e => { setId(e.target.value); setSaved(false); }} /></label>
            <label className="block">Client secret<input className="field mt-1" type="password" value={secret} autoComplete="off" onChange={e => { setSecret(e.target.value); setSaved(false); }} /></label>
            <button className="btn">Save</button>
            <span role="status" className="ml-3 text-muted">{saved ? 'Saved.' : ''}</span>
        </form>
    );
}

export default function Settings() {
    const { steamId, steamKey } = useCredentials();
    const theme = useStored('vanguard-theme');
    const sound = useStored(SOUND_KEY) !== 'off';
    const [confirmReset, setConfirmReset] = useState(false);

    return (
        <div className="mx-auto max-w-3xl">
            <h1 className="mb-6 text-[28px]">Settings</h1>
            <Section title="Appearance">
                <label className="flex items-center justify-between gap-3">Theme
                    <select className="field w-auto" value={theme === 'light' || theme === 'dark' ? theme : 'system'}
                        onChange={e => { track('settings.theme'); write('vanguard-theme', e.target.value); }}>
                        <option value="system">Match system</option><option value="dark">Dark</option><option value="light">Light</option>
                    </select>
                </label>
                <label className="flex min-h-10 items-center justify-between gap-3">Sound effects
                    <input type="checkbox" checked={sound} onChange={e => write(SOUND_KEY, e.target.checked ? 'on' : 'off')} />
                </label>
            </Section>
            <Section title="Steam account">
                <Credentials steamId={steamId} steamKey={steamKey} onSaved={() => go('/')} />
                <button className="btn" onClick={() => {
                    ['vanguard-steam-key', 'vanguard-igdb-id', 'vanguard-igdb-secret'].forEach(k => localStorage.removeItem(k));
                    write('vanguard-steam-id', '');
                }}>Sign out</button>
            </Section>
            {desktop && <Section title="This PC"><ThisPc /></Section>}
            {desktop && <Section title="Steam library files"><SteamFiles /></Section>}
            {desktop && <Section title="Set up a new PC"><SetUpPc /></Section>}
            <Section title="Time to beat"><Igdb /></Section>
            <Section title="Feature usage"><Usage /></Section>
            <Section title="Your data">
                <Import />
                <div className="flex flex-wrap gap-2">
                    <button className="btn" onClick={() => {
                        Object.keys(localStorage).filter(k => k.startsWith('vanguard-meta-') || k.startsWith('vanguard-library-') || k.startsWith('vanguard-synced-') || k === 'vanguard-genres').forEach(k => localStorage.removeItem(k));
                        cacheClear().then(() => window.location.reload());
                    }}>Read everything again</button>
                    <button className="btn border-red-500" onClick={() => setConfirmReset(true)}>Erase all data</button>
                </div>
                {confirmReset && (
                    <div role="alert">
                        <p className="mb-2">This erases notes, pins, snapshots, usage counts and sign-in details on this device. It can't be undone.</p>
                        <div className="flex gap-2">
                            <button className="btn" onClick={() => setConfirmReset(false)}>Cancel</button>
                            <button className="btn border-red-500 font-bold" onClick={() => { localStorage.clear(); cacheClear().then(() => window.location.reload()); }}>Erase all data</button>
                        </div>
                    </div>
                )}
            </Section>
            <Section title="About">
                <p className="text-muted">Shelf {version}</p>
                <Updates />
            </Section>
        </div>
    );
}
