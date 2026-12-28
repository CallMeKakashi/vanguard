import { isTauri } from '@tauri-apps/api/core';
import { openUrl } from '@tauri-apps/plugin-opener';

export const desktop = isTauri();

/** steam:// links need the OS handler; in the browser the page can just navigate. */
export function openExternal(url: string) {
    if (desktop) openUrl(url).catch(e => console.error(e));
    else window.location.href = url;
}
