import { useSyncExternalStore } from 'react';

// Small reactive wrapper over localStorage, so every screen sees the same settings.
const listeners = new Set<() => void>();
export const emit = () => listeners.forEach(l => l());
const subscribe = (l: () => void) => {
    listeners.add(l);
    window.addEventListener('storage', l);
    return () => { listeners.delete(l); window.removeEventListener('storage', l); };
};

export function readJson<T>(key: string, fallback: T): T {
    try {
        const raw = localStorage.getItem(key);
        return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
        return fallback;
    }
}

export function write(key: string, value: unknown) {
    try {
        localStorage.setItem(key, typeof value === 'string' ? value : JSON.stringify(value));
    } catch (error) {
        console.error(`Couldn't save ${key}`, error); // storage is full; keep running
    }
    emit();
}

export const useStored = (key: string) => useSyncExternalStore(subscribe, () => localStorage.getItem(key));

export function useHidden() {
    const raw = useStored('vanguard-blacklist');
    const hidden: number[] = raw ? JSON.parse(raw) : [];
    const setHidden = (appid: number, value: boolean) => {
        const rest = readJson<number[]>('vanguard-blacklist', []).filter(id => id !== appid);
        write('vanguard-blacklist', value ? [...rest, appid] : rest);
    };
    return { hidden, setHidden };
}
