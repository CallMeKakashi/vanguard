export interface Achievement {
    apiname: string;
    achieved: number;
    unlocktime: number;
    name?: string;
    description?: string;
}

export interface Game {
    appid: number;
    display_appid?: number;
    custom_header?: string;
    name: string;
    playtime_forever: number;
    playtime_2weeks?: number;
    rtime_last_played?: number;
    /** A non-Steam game added to Steam by hand: no store page or achievements, and hours counted by Shelf. */
    shortcut?: boolean;
    /** Where it comes from; Steam games leave this out. */
    store?: string;
    /** Left out when it cannot be told. */
    installed?: boolean;
}

export interface Profile {
    avatarfull: string;
    personaname: string;
    personastate: number;
    profileurl: string;
}
