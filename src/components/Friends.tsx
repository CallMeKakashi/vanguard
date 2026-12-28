import { useFriends } from '../lib/api';
import { openExternal } from '../lib/desktop';
import { Dialog } from './ui';

export default function Friends({ onClose }: { onClose: () => void }) {
    const friends = useFriends(30000);
    const online = (friends.data ?? []).filter(f => f.personastate > 0)
        .sort((a, b) => Number(!!b.gameextrainfo) - Number(!!a.gameextrainfo));

    return (
        <Dialog title="Friends" onClose={onClose}>
            {friends.isLoading && <p className="text-muted">Loading…</p>}
            {friends.isError && <><p role="alert">Couldn't load friends. Your Steam friends list may be private.</p><button className="btn mt-3" onClick={() => friends.refetch()}>Try again</button></>}
            {friends.isSuccess && !online.length && <p className="text-muted">No friends are online.</p>}
            <ul className="space-y-1">
                {online.map(f => (
                    <li key={f.steamid}>
                        <a className="btn btn-quiet w-full justify-start py-2 text-left [content-visibility:auto] [contain-intrinsic-size:auto_3.5rem]" href={`steam://url/SteamIDPage/${f.steamid}`}
                            onClick={e => { e.preventDefault(); openExternal(`steam://url/SteamIDPage/${f.steamid}`); }}>
                            <img src={f.avatarmedium} alt="" className="size-8 shrink-0 rounded-lg" />
                            <span className="min-w-0">
                                <span className="block truncate" title={f.personaname}>{f.personaname}</span>
                                <span className="block text-[13px] text-muted">{f.gameextrainfo ? `Playing ${f.gameextrainfo}` : 'Online'}</span>
                            </span>
                        </a>
                    </li>
                ))}
            </ul>
        </Dialog>
    );
}
