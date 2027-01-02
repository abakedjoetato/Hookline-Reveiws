"use client";

import * as React from "react";
import { Flag, X } from "lucide-react";
import type { SoundCheckMark } from "@platform/types";
import { formatDuration } from "./useConsoleData";

/**
 * A marker on the song's timeline: one the host placed, or an automatic one
 * from sound check (a Heavy defect, with the reason it's marked).
 */
export interface ReviewMarker {
  at: number;
  /** Placed by sound check, not the host */
  auto?: boolean;
  /** Auto markers: e.g. "Heavy click" */
  label?: string;
  /** Auto markers: why it's marked */
  note?: string;
}

const STORAGE_PREFIX = "thequeue.console.markers.";
/** Auto markers the host removed, so they stay gone for this song */
const DISMISSED_PREFIX = "thequeue.console.markers-dismissed.";
const MAX_MARKERS = 40;
/** Two marks closer than this are treated as the same spot */
const SAME_SPOT_SECONDS = 0.75;

function readMarkers(key: string | null, prefix = STORAGE_PREFIX): number[] {
  if (!key) return [];
  try {
    const raw = window.sessionStorage.getItem(prefix + key);
    const list = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list)
      ? list.filter((n): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0)
      : [];
  } catch {
    return [];
  }
}

function writeMarkers(key: string | null, list: number[], prefix = STORAGE_PREFIX) {
  if (!key) return;
  try {
    if (list.length) window.sessionStorage.setItem(prefix + key, JSON.stringify(list));
    else window.sessionStorage.removeItem(prefix + key);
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
      if (k && k.startsWith(DISMISSED_PREFIX) && k !== DISMISSED_PREFIX + keep) window.sessionStorage.removeItem(k);
    }
  } catch {
    /* ignore */
  }
}

/**
 * The host's review markers for the loaded song, plus sound check's automatic
 * ones (Heavy defects, each with a note saying why). The host's own markers
 * are kept for this tab only (a refresh keeps them) and cleared as soon as a
 * different song loads; an automatic marker the host removes stays removed for
 * that song.
 */
export function useReviewMarkers(songKey: string | null, autoMarks?: SoundCheckMark[] | null) {
  const [manual, setManual] = React.useState<number[]>([]);
  const [dismissed, setDismissed] = React.useState<number[]>([]);

  React.useEffect(() => {
    // Nothing loaded yet (the page just opened): the saved markers may be this song's
    if (songKey) dropOtherSongs(songKey);
    setManual(readMarkers(songKey).sort((a, b) => a - b));
    setDismissed(readMarkers(songKey, DISMISSED_PREFIX));
  }, [songKey]);

  const update = React.useCallback(
    (next: (list: number[]) => number[]) =>
      setManual((list) => {
        const out = next(list).sort((a, b) => a - b);
        writeMarkers(songKey, out);
        return out;
      }),
    [songKey],
  );

  const markers = React.useMemo<ReviewMarker[]>(() => {
    const auto: ReviewMarker[] = songKey
      ? (autoMarks ?? [])
          .filter((m) => Number.isFinite(m.at) && m.at >= 0 && !dismissed.includes(m.at))
          .map((m) => ({ at: m.at, auto: true, label: m.label, note: m.note }))
      : [];
    return [...manual.map((at) => ({ at })), ...auto].sort((a, b) => a.at - b.at);
  }, [manual, dismissed, autoMarks, songKey]);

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
  const remove = React.useCallback(
    (m: ReviewMarker) => {
      if (!m.auto) {
        update((list) => list.filter((x) => x !== m.at));
        return;
      }
      setDismissed((list) => {
        const out = list.includes(m.at) ? list : [...list, m.at];
        writeMarkers(songKey, out, DISMISSED_PREFIX);
        return out;
      });
    },
    [update, songKey],
  );
  const clear = React.useCallback(() => {
    update(() => []);
    const all = (autoMarks ?? []).map((m) => m.at);
    setDismissed(all);
    writeMarkers(songKey, all, DISMISSED_PREFIX);
  }, [update, autoMarks, songKey]);
  /** Brings back automatic markers the host removed */
  const restoreAuto = React.useCallback(() => {
    setDismissed([]);
    writeMarkers(songKey, [], DISMISSED_PREFIX);
  }, [songKey]);

  return {
    markers,
    add,
    remove,
    clear,
    restoreAuto,
    hiddenAuto: (autoMarks ?? []).filter((m) => dismissed.includes(m.at)).length,
    full: manual.length >= MAX_MARKERS,
  };
}

/** Tooltip / screen reader text for a marker */
function markerTitle(m: ReviewMarker, i: number) {
  return m.auto
    ? `${m.label ?? "Sound check"} at ${formatDuration(m.at)}: ${m.note ?? ""}`
    : `Jump to marker ${i + 1} (${formatDuration(m.at)})`;
}

/**
 * Numbered pins above the timeline. Each pin is a big enough target for a
 * thumb; tapping one jumps there.
 */
export function MarkerPins({
  markers,
  duration,
  onJump,
}: {
  markers: ReviewMarker[];
  duration: number;
  onJump: (seconds: number) => void;
}) {
  if (!markers.length || !duration) return null;
  const pct = (m: number) => `${Math.min(100, Math.max(0, (m / duration) * 100))}%`;
  return (
    <div className="relative h-5 w-full">
      {markers.map((m, i) => (
        <button
          key={`${m.auto ? "a" : "m"}${m.at}`}
          type="button"
          onClick={() => onJump(m.at)}
          title={markerTitle(m, i)}
          aria-label={
            m.auto ? `${markerTitle(m, i)}. Jump there.` : `Jump to marker ${i + 1} at ${formatDuration(m.at)}`
          }
          style={{ left: pct(m.at) }}
          className="group absolute top-0 -translate-x-1/2 h-5 w-6 flex items-start justify-center"
        >
          <span
            className={`mt-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[11px] font-black leading-none text-zinc-950 ring-1 ring-white/30 group-hover:scale-110 group-active:scale-95 transition-transform ${
              m.auto
                ? "bg-rose-400 shadow-[0_0_10px_var(--color-rose-500)]"
                : "bg-violet-400 shadow-[0_0_10px_var(--color-violet-500)]"
            }`}
          >
            {i + 1}
          </span>
        </button>
      ))}
    </div>
  );
}

/** Thin lines over the timeline itself. They don't catch taps, so dragging still works. */
export function MarkerLines({ markers, duration }: { markers: ReviewMarker[]; duration: number }) {
  if (!markers.length || !duration) return null;
  return (
    <div className="pointer-events-none absolute inset-0 z-10" aria-hidden="true">
      {markers.map((m) => (
        <span
          key={`${m.auto ? "a" : "m"}${m.at}`}
          style={{
            left: `${Math.min(100, Math.max(0, (m.at / duration) * 100))}%`,
          }}
          className={`absolute inset-y-0 w-0.5 -translate-x-1/2 rounded-full ${
            m.auto
              ? "bg-rose-300/90 shadow-[0_0_6px_var(--color-rose-400)]"
              : "bg-violet-200/90 shadow-[0_0_6px_var(--color-violet-400)]"
          }`}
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
  markers: ReviewMarker[];
  position: number;
  full: boolean;
  onAdd: () => void;
  onJump: (seconds: number) => void;
  onRemove: (marker: ReviewMarker) => void;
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
        <kbd className="ml-1 hidden rounded border border-violet-300/30 px-1 text-[11px] font-mono text-violet-200/80 sm:inline">
          M
        </kbd>
      </button>
      {markers.map((m, i) => (
        <span
          key={`${m.auto ? "a" : "m"}${m.at}`}
          title={m.auto ? markerTitle(m, i) : undefined}
          className={`inline-flex h-9 items-center rounded-lg border text-xs text-zinc-200 ${
            m.auto ? "border-rose-500/40 bg-rose-500/[0.08]" : "border-zinc-700/70 bg-zinc-900/70"
          }`}
        >
          <button
            type="button"
            onClick={() => onJump(m.at)}
            aria-label={
              m.auto ? `${markerTitle(m, i)}. Jump there.` : `Jump to marker ${i + 1} at ${formatDuration(m.at)}`
            }
            className="flex h-full items-center gap-1.5 pl-2.5 pr-1.5 font-mono tabular-nums hover:text-white"
          >
            <span
              className={`flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[11px] font-black text-zinc-950 ${
                m.auto ? "bg-rose-400" : "bg-violet-400"
              }`}
            >
              {i + 1}
            </span>
            {formatDuration(m.at)}
            {m.auto && m.label && <span className="font-sans font-semibold text-rose-200">{m.label}</span>}
          </button>
          <button
            type="button"
            onClick={() => onRemove(m)}
            aria-label={m.auto ? `Remove the automatic marker ${i + 1}` : `Remove marker ${i + 1}`}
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
