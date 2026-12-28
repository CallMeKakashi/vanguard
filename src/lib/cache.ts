// IndexedDB, because every game's achievements are too big for localStorage.
// A cache that cannot be read or written is just a miss.
let db: Promise<IDBDatabase> | undefined;

function request<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest): Promise<T> {
    db ??= new Promise((resolve, reject) => {
        const open = indexedDB.open('vanguard', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('cache');
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
    });
    return db.then(d => new Promise<T>((resolve, reject) => {
        const r = run(d.transaction('cache', mode).objectStore('cache'));
        r.onsuccess = () => resolve(r.result as T);
        r.onerror = () => reject(r.error);
    }));
}

export const cacheGet = <T>(key: string) => request<T | undefined>('readonly', s => s.get(key)).catch(() => undefined);
export const cacheSet = (key: string, value: unknown) => request('readwrite', s => s.put(value, key)).catch(() => undefined);
export const cacheClear = () => request('readwrite', s => s.clear()).catch(() => undefined);
