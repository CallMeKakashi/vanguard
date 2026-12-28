import { useState } from 'react';
import { write } from '../lib/store';

export default function Credentials({ steamId = '', steamKey = '', onSaved }: { steamId?: string; steamKey?: string; onSaved?: () => void }) {
    const [id, setId] = useState(steamId);
    const [key, setKey] = useState(steamKey);
    const [error, setError] = useState('');
    return (
        <form className="space-y-4" noValidate onSubmit={e => {
            e.preventDefault();
            if (!/^\d{17}$/.test(id.trim())) return setError('Enter your SteamID64: 17 digits.');
            if (!key.trim()) return setError('Enter your Steam Web API key.');
            write('vanguard-steam-id', id.trim());
            write('vanguard-steam-key', key.trim());
            onSaved?.();
        }}>
            <label className="block">SteamID64
                <input className="field mt-1" name="steamid" inputMode="numeric" value={id} onChange={e => setId(e.target.value)} placeholder="76561198000000000" />
            </label>
            <label className="block">Steam Web API key
                <input className="field mt-1" name="apikey" type="password" value={key} onChange={e => setKey(e.target.value)} />
            </label>
            <p className="text-[13px] text-muted">
                <a className="underline" href="https://steamcommunity.com/dev/apikey" target="_blank" rel="noreferrer">Get an API key from Steam</a>. Both are stored only on this device.
            </p>
            {error && <p role="alert">{error}</p>}
            <button className="btn btn-play">Save and continue</button>
        </form>
    );
}
