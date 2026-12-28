import { isTauri } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';

export const desktop = isTauri();

/** steam:// links need the OS handler; in the browser the page can just navigate. */
export function openExternal(url: string) {
    if (desktop) openUrl(url).catch(e => console.error(e));
    else window.location.href = url;
}

/** The browser downloads; the desktop app asks where to save, since macOS ignores download links. */
export async function saveFile(name: string, blob: Blob) {
    if (desktop) {
        const { save } = await import('@tauri-apps/plugin-dialog');
        const path = await save({ defaultPath: name });
        if (!path) return;
        const { writeFile } = await import('@tauri-apps/plugin-fs');
        return writeFile(path, new Uint8Array(await blob.arrayBuffer()));
    }
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    URL.revokeObjectURL(link.href);
}
