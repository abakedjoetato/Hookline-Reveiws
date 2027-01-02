"use client";

import * as React from "react";

/**
 * The host's streaming choices, remembered on this computer: the inputs they
 * picked (so Go live can start the stream by itself) and their mute shortcut.
 */
export interface OnAirPrefs {
  micId: string;
  micCleanup: boolean;
  extraId: string;
  includeSongs: boolean;
  /** Key that mutes/unmutes the mic, as the console's shortcuts name keys ("v", "F2", "`") */
  muteKey: string;
  /** The mic was muted (kept through a refresh, so it never comes back on by surprise) */
  micMuted: boolean;
}

const KEY = "thequeue.console.onAir";
const EVENT = "thequeue:onair-prefs";
export const DEFAULT_MUTE_KEY = "v";
/** Keys the console already uses, which can't be the mute shortcut */
export const TAKEN_KEYS = new Set(["Space", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "n", "s", "d", "b", "f", "m", "k", "l", ..."0123456789", "?", "Escape", "Enter", "Tab"]);

export function readOnAirPrefs(defaults: { includeSongs: boolean }): OnAirPrefs {
  const base: OnAirPrefs = {
    micId: "",
    micCleanup: true,
    extraId: "",
    includeSongs: defaults.includeSongs,
    muteKey: DEFAULT_MUTE_KEY,
    micMuted: false,
  };
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? { ...base, ...(JSON.parse(raw) as Partial<OnAirPrefs>) } : base;
  } catch {
    return base;
  }
}

export function saveOnAirPrefs(patch: Partial<OnAirPrefs>) {
  try {
    const current = readOnAirPrefs({ includeSongs: true });
    localStorage.setItem(KEY, JSON.stringify({ ...current, ...patch }));
  } catch {
    // Private browsing: choices just aren't remembered
  }
  window.dispatchEvent(new CustomEvent(EVENT));
}

/** The mute shortcut, kept up to date when the host changes it */
export function useMuteKey() {
  const [key, setKey] = React.useState(DEFAULT_MUTE_KEY);
  React.useEffect(() => {
    const load = () => setKey(readOnAirPrefs({ includeSongs: true }).muteKey || DEFAULT_MUTE_KEY);
    load();
    window.addEventListener(EVENT, load);
    return () => window.removeEventListener(EVENT, load);
  }, []);
  return key;
}

/** How a key reads to people: "V", "F2", "`" */
export function keyLabel(key: string) {
  return key.length === 1 ? key.toUpperCase() : key;
}

/** The same key name the console's shortcuts use for a key press */
export function keyFromEvent(e: KeyboardEvent | React.KeyboardEvent) {
  return e.key === " " ? "Space" : e.key.length === 1 ? e.key.toLowerCase() : e.key;
}
