"use client";

import * as React from "react";
import { Mic, MicOff } from "lucide-react";

/**
 * Host console header, while streaming on TheQueue: a big mic switch (green
 * when listeners can hear the mic, red when muted) with a meter that moves when
 * sound comes in. The choice belongs to the stream, not the song, so it stays
 * as the player loads new songs.
 */
export function MicControl({
  muted,
  level,
  onToggle,
  shortcut,
}: {
  /** The host's mute key, shown on the button */
  shortcut?: string;
  muted: boolean;
  /** 0..1, how loud the mic is right now (measured before muting, so it shows even when muted) */
  level: number;
  onToggle: () => void;
}) {
  const bars = 10;
  const lit = Math.round(Math.min(1, level * 1.6) * bars);
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={muted}
        aria-label={muted ? "Mic muted. Unmute your mic" : "Mic live. Mute your mic"}
        title={
          (muted ? "Mic muted: listeners can't hear you (click to unmute)" : "Mic live: listeners hear you (click to mute)") +
          (shortcut ? `. Shortcut: ${shortcut}` : "")
        }
        className={`inline-flex items-center gap-2 h-11 px-4 rounded-xl text-sm font-black uppercase tracking-wide shadow-lg transition-colors ${
          muted
            ? "bg-red-600 text-white shadow-red-600/30 hover:bg-red-500"
            : "bg-emerald-500 text-zinc-950 shadow-emerald-500/30 hover:bg-emerald-400"
        }`}
      >
        {muted ? <MicOff className="h-5 w-5" /> : <Mic className="h-5 w-5" />}
        {muted ? "Muted" : "Mic on"}
        {shortcut && (
          <kbd className={`ml-1 rounded border px-1 text-[11px] font-mono ${muted ? "border-white/40" : "border-zinc-950/30"}`}>
            {shortcut}
          </kbd>
        )}
      </button>
      <div className="flex h-8 items-end gap-0.5" aria-hidden="true" title="Mic level">
        {Array.from({ length: bars }, (_, i) => (
          <span
            key={i}
            className={`w-1.5 rounded-sm transition-colors duration-75 ${
              i < lit
                ? muted
                  ? "bg-red-400/70"
                  : i >= bars - 2
                    ? "bg-amber-400"
                    : "bg-emerald-400"
                : "bg-zinc-700"
            }`}
            style={{ height: `${30 + (i / (bars - 1)) * 70}%` }}
          />
        ))}
      </div>
    </div>
  );
}
