import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { displayId, fetchAchievements, FullAchievement, useAchievements, useFriends } from '../lib/api';
import { track } from '../lib/usage';
import { Game } from '../types';
import { AchievementIcon, VirtualRows } from './ui';

export default function Compare({ game }: { game: Game }) {
    const friends = useFriends();
    const mine = useAchievements(game);
    const [friend, setFriend] = useState('');
    const theirs = useQuery({
        queryKey: ['achievements', friend, displayId(game)],
        enabled: !!friend,
        queryFn: () => fetchAchievements(friend, displayId(game)),
    });
    useEffect(() => { track('compare.open'); }, []);

    if (friends.isLoading) return <p role="status" className="text-muted">Loading friends…</p>;
    if (friends.isError) return <p role="alert">Couldn't load friends. Your Steam friends list may be private.</p>;
    if (!friends.data?.length) return <p className="text-muted">Your Steam friends list is empty.</p>;

    if (mine.isLoading) return <p role="status" className="text-muted">Loading your achievements…</p>;
    if (mine.isError || mine.data?.private) return <p role="alert">Your achievements for this game couldn't be read, so there is nothing to compare.</p>;
    if (!mine.data?.list.length) return <p className="text-muted">This game has no achievements to compare.</p>;

    const name = friends.data.find(f => f.steamid === friend)?.personaname;
    const have = new Set(theirs.data?.list.filter(a => a.achieved).map(a => a.apiname));
    const all = mine.data.list;
    const column = (title: string, list: FullAchievement[]) => (
        <section className="min-w-0">
            <h2 className="mb-2 text-xl break-words">{title} ({list.length})</h2>
            <VirtualRows list rows={() => list.map(a => ({
                key: a.apiname, size: 72,
                node: (
                    <div className="pb-2">
                        <div className="card flex items-center gap-3 p-2">
                            <AchievementIcon src={a.icon} /><span className="min-w-0 break-words">{a.name}</span>
                        </div>
                    </div>
                ),
            }))} />
        </section>
    );

    return (
        <div className="space-y-4">
            <label className="flex flex-wrap items-center gap-2 text-muted">Friend
                <select className="field w-auto max-w-full" value={friend} onChange={e => setFriend(e.target.value)}>
                    <option value="">Choose a friend</option>
                    {friends.data.map(f => <option key={f.steamid} value={f.steamid}>{f.personaname}</option>)}
                </select>
            </label>
            {friend && theirs.isLoading && <p role="status" className="text-muted">Loading their achievements…</p>}
            {(theirs.isError || theirs.data?.private || (theirs.data && !theirs.data.list.length)) && (
                <p role="alert">{name}'s achievements for this game aren't visible. Their profile may be private, or they don't own it.</p>
            )}
            {!!theirs.data?.list.length && (
                <>
                    <p className="tabular-nums">You {all.filter(a => a.achieved).length}, {name} {have.size}, of {all.length}</p>
                    <div className="grid gap-6 md:grid-cols-2">
                        {column('Only you', all.filter(a => a.achieved && !have.has(a.apiname)))}
                        {column(`Only ${name}`, all.filter(a => !a.achieved && have.has(a.apiname)))}
                    </div>
                </>
            )}
        </div>
    );
}
