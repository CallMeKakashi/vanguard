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
}

export interface Profile {
    avatarfull: string;
    personaname: string;
    personastate: number;
    profileurl: string;
}
