import { useSyncExternalStore } from 'react';

// Hash routes work in the browser and from file:// in the packaged app.
const subscribe = (l: () => void) => {
    window.addEventListener('hashchange', l);
    return () => window.removeEventListener('hashchange', l);
};

export function useRoute() {
    const hash = useSyncExternalStore(subscribe, () => window.location.hash);
    const [path, query = ''] = hash.replace(/^#\/?/, '').split('?');
    const [page, id] = path.split('/');
    return { page: page || 'home', id: Number(id) || 0, query: new URLSearchParams(query) };
}

export const go = (to: string) => { window.location.hash = to; };
