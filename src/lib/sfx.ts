// Short game-style sounds made on the fly, so there are no audio files to ship.
export type Sound = 'click' | 'play' | 'reroll' | 'levelup' | 'unlock' | 'hover';

export const SOUND_KEY = 'vanguard-sound';

/** Notes as [frequency in Hz, start in seconds, length in seconds]. */
const TUNES: Record<Sound, [number, number, number][]> = {
    click: [[660, 0, 0.05]],
    play: [[392, 0, 0.09], [587, 0.07, 0.09], [784, 0.14, 0.2]],
    reroll: [[523, 0, 0.05], [440, 0.05, 0.05], [698, 0.1, 0.09]],
    unlock: [[880, 0, 0.1], [1175, 0.09, 0.1], [1760, 0.18, 0.35]],
    hover: [[1400, 0, 0.025]],
    levelup: [[523, 0, 0.12], [659, 0.11, 0.12], [784, 0.22, 0.12], [1047, 0.33, 0.45]],
};

let audio: AudioContext | undefined;

export function sfx(name: Sound) {
    if (localStorage.getItem(SOUND_KEY) === 'off' || !window.AudioContext) return;
    audio ??= new AudioContext();
    void audio.resume();
    for (const [frequency, start, length] of TUNES[name]) {
        const from = audio.currentTime + start;
        const osc = audio.createOscillator(), gain = audio.createGain();
        const soft = name === 'click' || name === 'hover';
        osc.type = soft ? 'triangle' : 'square';
        osc.frequency.value = frequency;
        gain.gain.setValueAtTime(name === 'hover' ? 0.015 : soft ? 0.06 : 0.04, from);
        gain.gain.exponentialRampToValueAtTime(0.001, from + length);
        osc.connect(gain).connect(audio.destination);
        osc.start(from);
        osc.stop(from + length);
    }
}

/** Every button and link clicks; `data-sound` picks a different sound. */
export function listenForClicks() {
    const onClick = (e: MouseEvent) => {
        const el = (e.target as Element).closest?.('button, a, summary, select, input[type="checkbox"]');
        if (el) sfx((el.getAttribute('data-sound') as Sound | null) ?? 'click');
    };
    // A tick when the mouse arrives on a control or card. Never for touch, and once per control.
    let last: Element | null = null;
    const onOver = (e: PointerEvent) => {
        const el = (e.target as Element).closest?.('button, a, .lift') ?? null;
        const at = el?.closest('.lift') ?? el;
        if (at && at !== last && e.pointerType === 'mouse' && navigator.userActivation?.hasBeenActive !== false) sfx('hover');
        last = at;
    };
    document.addEventListener('click', onClick, true);
    document.addEventListener('pointerover', onOver);
    return () => {
        document.removeEventListener('click', onClick, true);
        document.removeEventListener('pointerover', onOver);
    };
}
