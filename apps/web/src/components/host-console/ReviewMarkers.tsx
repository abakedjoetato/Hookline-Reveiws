"use client";

import * as React from "react";
import { Flag, X } from "lucide-react";
import { formatDuration } from "./useConsoleData";

const STORAGE_PREFIX = "thequeue.console.markers.";
const MAX_MARKERS = 40;
/** Two marks closer than this are treated as the same spot */
const SAME_SPOT_SECONDS = 0.75;

function readMarkers(key: string | null): number[] {
  if (!key) return [];
  try {
    const raw = window.sessionStorage.getItem(STORAGE_PREFIX + key);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((n): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0) : [];
  } catch {
    return [];
  }
}

function writeMarkers(key: string | null, list: number[]) {
  if (!key) return;
  try {
    if (list.length) window.sessionStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(list));
    else window.sessionStorage.removeItem(STORAGE_PREFIX + key);
  } catch {
    /* storage unavailable: markers stay in memory */
  }
}

/** Forget markers saved for songs that are no longer loaded */
function dropOtherSongs(keep: string | null) {
  try {
    for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
      const k = window.sessionStorage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX) && k !== STORAGE_PREFIX + keep) window.sessionStorage.removeItem(k);
    }
  } catch {
    /* ignore */
  }
}

/**
 * The host's review markers for the loaded song. They're kept for this tab
 * only (a refresh keeps them) and cleared as soon as a different song loads.
 */
export function useReviewMarkers(songKey: string | null) {
  const [markers, setMarkers] = React.useState<number[]>([]);

  React.useEffect(() => {
    dropOtherSongs(songKey);
    setMarkers(readMarkers(songKey).sort((a, b) => a - b));
  }, [songKey]);

  const update = React.useCallback(
    (next: (list: number[]) => number[]) =>
      setMarkers((list) => {
        const out = next(list).sort((a, b) => a - b);
        writeMarkers(songKey, out);
        return out;
      }),
    [songKey],
  );

  const add = React.useCallback(
    (seconds: number) =>
      update((list) => {
        if (!Number.isFinite(seconds) || seconds < 0) return list;
        if (list.some((m) => Math.abs(m - seconds) < SAME_SPOT_SECONDS)) return list;
        if (list.length >= MAX_MARKERS) return list;
        return [...list, Math.round(seconds * 10) / 10];
      }),
    [update],
  );
  const remove = React.useCallback((seconds: number) => update((list) => list.filter((m) => m !== seconds)), [update]);
  const clear = React.useCallback(() => update(() => []), [update]);

  return { markers, add, remove, clear, full: markers.length >= MAX_MARKERS };
}

/**
 * Numbered pins above the seek bar. Each pin is a big enough target for a
 * thumb; tapping one jumps there.
 */
export function MarkerPins({
  markers,
  duration,
  onJump,
}: {
  markers: number[];
  duration: number;
  onJump: (seconds: number) => void;
}) {
  if (!markers.length || !duration) return null;
  const pct = (m: number) => `${Math.min(100, Math.max(0, (m / duration) * 100))}%`;
  return (
    <div className="relative h-5 w-full">
        {markers.map((m, i) => (
          <button
            key={m}
            type="button"
            onClick={() => onJump(m)}
            title={`Jump to marker ${i + 1} (${formatDuration(m)})`}
            aria-label={`Jump to marker ${i + 1} at ${formatDuration(m)}`}
            style={{ left: pct(m) }}
            className="group absolute top-0 -translate-x-1/2 h-5 w-6 flex items-start justify-center"
          >
            <span className="mt-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-violet-400 px-1 text-[11px] font-black leading-none text-zinc-950 shadow-[0_0_10px_var(--color-violet-500)] ring-1 ring-white/30 group-hover:scale-110 group-active:scale-95 transition-transform">
              {i + 1}
            </span>
          </button>
        ))}
    </div>
  );
}

/** Thin lines over the seek bar itself. They don't catch taps, so dragging still works. */
export function MarkerLines({ markers, duration }: { markers: number[]; duration: number }) {
  if (!markers.length || !duration) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-10" aria-hidden="true">
      {markers.map((m) => (
        <span
          key={m}
          style={{ left: `${Math.min(100, Math.max(0, (m / duration) * 100))}%` }}
          className="absolute top-1/2 h-3.5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet-200/90 shadow-[0_0_6px_var(--color-violet-400)]"
        />
      ))}
    </div>
  );
}

/** "Add marker" plus a chip for each marker: tap to jump, × to remove */
export function MarkerControls({
  markers,
  position,
  full,
  onAdd,
  onJump,
  onRemove,
  onClear,
}: {
  markers: number[];
  position: number;
  full: boolean;
  onAdd: () => void;
  onJump: (seconds: number) => void;
  onRemove: (seconds: number) => void;
  onClear: () => void;
}) {
  return (
    <div className="w-full flex flex-wrap items-center gap-1.5 pt-1">
      <button
        type="button"
        onClick={onAdd}
        disabled={full}
        title="Mark this spot (shortcut: M)"
        className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-violet-400/40 bg-violet-500/10 px-3 text-xs font-bold text-violet-100 hover:bg-violet-500/20 active:scale-95 disabled:opacity-40 transition"
      >
        <Flag className="h-3.5 w-3.5" />
        Mark {formatDuration(position)}
        <kbd className="ml-1 hidden rounded border border-violet-300/30 px-1 text-[11px] font-mono text-violet-200/80 sm:inline">M</kbd>
      </button>
      {markers.map((m, i) => (
        <span
          key={m}
          className="inline-flex h-9 items-center rounded-lg border border-zinc-700/70 bg-zinc-900/70 text-xs text-zinc-200"
        >
          <button
            type="button"
            onClick={() => onJump(m)}
            aria-label={`Jump to marker ${i + 1} at ${formatDuration(m)}`}
            className="flex h-full items-center gap-1.5 pl-2.5 pr-1.5 font-mono tabular-nums hover:text-white"
          >
            <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-violet-400 px-1 text-[11px] font-black text-zinc-950">
              {i + 1}
            </span>
            {formatDuration(m)}
          </button>
          <button
            type="button"
            onClick={() => onRemove(m)}
            aria-label={`Remove marker ${i + 1}`}
            className="flex h-full items-center pl-1 pr-2 text-zinc-400 hover:text-rose-300"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </span>
      ))}
      {markers.length > 1 && (
        <button
          type="button"
          onClick={onClear}
          className="h-9 rounded-lg px-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 hover:text-zinc-200"
        >
          Clear all
        </button>
      )}
    </div>
  );
}
