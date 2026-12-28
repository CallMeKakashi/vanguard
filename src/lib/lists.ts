import { readJson, useStored, write } from './store';

/** An ordered list of game ids kept on this device: pins and the Play Next queue. */
export function useList(key: 'vanguard-pins' | 'vanguard-queue') {
    const raw = useStored(key);
    const ids: number[] = raw ? JSON.parse(raw) : [];
    const now = () => readJson<number[]>(key, []);
    return {
        ids,
        toggle: (id: number) => write(key, now().includes(id) ? now().filter(x => x !== id) : [...now(), id]),
        move: (id: number, by: -1 | 1) => {
            const list = now();
            const from = list.indexOf(id), to = from + by;
            if (from < 0 || to < 0 || to >= list.length) return;
            [list[from], list[to]] = [list[to], list[from]];
            write(key, list);
        },
    };
}
