"use client";

import * as React from "react";
import { AlertTriangle, Dices, ListMusic, Music, Square } from "lucide-react";
import type { PublicQueueEntry, TrackSummary } from "@platform/types";
import { api } from "../lib/api";

/** What the extra slots in a multi-song purchase are used for */
export interface SlotPick {
  /** Your own songs */
  trackIds: string[];
  /** Songs already waiting in this host's queue */
  boostIds: string[];
  /** Random free-line songs, picked when payment completes */
  random: number;
  /** Slots left unused */
  empty: number;
  /** The buyer confirmed the unused slots */
  confirmedEmpty: boolean;
}

export const NO_SLOTS: SlotPick = { trackIds: [], boostIds: [], random: 0, empty: 0, confirmedEmpty: false };

type Slot =
  | { kind: "own"; trackId: string | null }
  | { kind: "queue"; entryId: string | null }
  | { kind: "random" }
  | { kind: "empty" };

const KINDS: { id: Slot["kind"]; label: string; icon: React.ElementType }[] = [
  { id: "own", label: "Your song", icon: Music },
  { id: "queue", label: "From the queue", icon: ListMusic },
  { id: "random", label: "Random free-line", icon: Dices },
  { id: "empty", label: "Leave empty", icon: Square },
];

/**
 * The extra slots of a multi-song priority tier (the first slot is the song
 * picked at the start). Each can be one of your songs, a song already waiting
 * in this host's queue, a random free-line song, or left empty.
 */
export function PrioritySlotsPicker({
  sessionId,
  slotCount,
  ownLimit,
  tracks,
  tierName,
  tierRank,
  onChange,
}: {
  sessionId: string;
  /** Extra slots in the tier (tier songs minus the first) */
  slotCount: number;
  /** How many more of your own songs the host allows right now */
  ownLimit: number;
  /** Your songs, not counting the first one */
  tracks: TrackSummary[];
  tierName: string;
  tierRank: number;
  onChange: (pick: SlotPick) => void;
}) {
  const [slots, setSlots] = React.useState<Slot[]>(() => Array.from({ length: slotCount }, () => ({ kind: "own", trackId: null })));
  const [queue, setQueue] = React.useState<PublicQueueEntry[] | null>(null);
  const [confirmed, setConfirmed] = React.useState(false);

  React.useEffect(() => {
    setSlots((s) =>
      s.length === slotCount
        ? s
        : Array.from({ length: slotCount }, (_, i) => s[i] ?? { kind: "own" as const, trackId: null }),
    );
  }, [slotCount]);

  React.useEffect(() => {
    // Your own waiting songs can't be boosted with a slot: add them as "Your song"
    Promise.all([api.liveSessions.getPublicQueue(sessionId), api.liveSessions.getMyPositions(sessionId).catch(() => [])])
      .then(([q, mine]) => {
        const own = new Set(mine.map((m) => m.queueEntryId));
        setQueue((q || []).filter((e) => (e.status === "QUEUED" || e.status === "NEXT") && !own.has(e.id)));
      })
      .catch(() => setQueue([]));
  }, [sessionId]);

  const trackIds = slots.flatMap((s) => (s.kind === "own" && s.trackId ? [s.trackId] : []));
  const boostIds = slots.flatMap((s) => (s.kind === "queue" && s.entryId ? [s.entryId] : []));
  const random = slots.filter((s) => s.kind === "random").length;
  const empty = slotCount - trackIds.length - boostIds.length - random;

  React.useEffect(() => {
    if (empty === 0 && confirmed) setConfirmed(false);
    onChange({ trackIds, boostIds, random, empty, confirmedEmpty: empty === 0 || confirmed });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackIds.join(), boostIds.join(), random, empty, confirmed]);

  const set = (i: number, slot: Slot) => setSlots((s) => s.map((x, j) => (j === i ? slot : x)));
  const freeWaiting = (queue ?? []).filter((e) => !e.isPriority).length;

  return (
    <div className="space-y-3">
      {slots.map((slot, i) => {
        const ownUsedElsewhere = trackIds.filter((id) => !(slot.kind === "own" && slot.trackId === id));
        const ownFull = slot.kind !== "own" || !slot.trackId ? ownUsedElsewhere.length >= ownLimit : false;
        const pickedElsewhere = boostIds.filter((id) => !(slot.kind === "queue" && slot.entryId === id));
        const chosen = slot.kind === "queue" && slot.entryId ? queue?.find((e) => e.id === slot.entryId) : null;
        return (
          <fieldset key={i} className="rounded-lg border border-zinc-800 bg-zinc-950/40 p-3 space-y-2">
            <legend className="px-1 text-[11px] font-bold uppercase tracking-wider text-zinc-400">Song {i + 2}</legend>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5" role="radiogroup" aria-label={`Song ${i + 2}`}>
              {KINDS.map((k) => {
                const active = slot.kind === k.id;
                const disabled = k.id === "own" && !active && (tracks.length === 0 || ownFull);
                return (
                  <button
                    key={k.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={disabled}
                    onClick={() =>
                      set(
                        i,
                        k.id === "own"
                          ? { kind: "own", trackId: null }
                          : k.id === "queue"
                            ? { kind: "queue", entryId: null }
                            : k.id === "random"
                              ? { kind: "random" }
                              : { kind: "empty" },
                      )
                    }
                    className={`flex items-center justify-center gap-1.5 h-9 rounded-md border px-2 text-[11px] font-semibold transition-colors disabled:opacity-40 ${
                      active ? "border-violet-500 bg-violet-500/15 text-violet-100" : "border-zinc-800 text-zinc-400 hover:text-zinc-200"
                    }`}
                  >
                    <k.icon className="h-3.5 w-3.5 shrink-0" /> {k.label}
                  </button>
                );
              })}
            </div>

            {slot.kind === "own" && (
              <select
                aria-label={`Your song for song ${i + 2}`}
                value={slot.trackId ?? ""}
                onChange={(e) => set(i, { kind: "own", trackId: e.target.value || null })}
                className="h-9 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100"
              >
                <option value="">Pick one of your songs…</option>
                {tracks.map((t) => (
                  <option key={t.id} value={t.id} disabled={ownUsedElsewhere.includes(t.id)}>
                    {t.songName}
                  </option>
                ))}
              </select>
            )}
            {slot.kind === "own" && ownFull && !slot.trackId && (
              <p className="text-[11px] text-amber-300">This host doesn&apos;t let you add more of your own songs right now.</p>
            )}

            {slot.kind === "queue" &&
              (queue === null ? (
                <p className="text-[11px] text-zinc-500">Loading the queue…</p>
              ) : queue.length === 0 ? (
                <p className="text-[11px] text-zinc-400">No one else&apos;s songs are waiting in this host&apos;s queue right now (or they keep it private).</p>
              ) : (
                <>
                  <select
                    aria-label={`Song from the queue for song ${i + 2}`}
                    value={slot.entryId ?? ""}
                    onChange={(e) => set(i, { kind: "queue", entryId: e.target.value || null })}
                    className="h-9 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100"
                  >
                    <option value="">Pick a song waiting in the queue…</option>
                    {queue.map((e) => (
                      <option key={e.id} value={e.id} disabled={pickedElsewhere.includes(e.id)}>
                        {e.songName} · {e.artistName}
                        {e.isPriority ? ` (${e.tierName ?? "Priority"})` : " (free line)"}
                      </option>
                    ))}
                  </select>
                  {chosen && chosen.priorityRank >= tierRank && (
                    <p className="flex items-start gap-1.5 text-[11px] text-amber-300">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-px" />
                      This song is already in {chosen.tierName ?? "a priority tier"}, the same as or higher than {tierName}, so it
                      won&apos;t move up.
                    </p>
                  )}
                  {chosen && chosen.priorityRank < tierRank && (
                    <p className="text-[11px] text-zinc-400">This song moves up to {tierName} once you&apos;ve paid.</p>
                  )}
                </>
              ))}

            {slot.kind === "random" && (
              <p className="text-[11px] text-zinc-400">
                When you pay, a random song waiting in the free line moves up to {tierName}
                {queue ? ` (${freeWaiting} waiting now)` : ""}. If the free line is empty by then, this slot goes unused.
              </p>
            )}
            {slot.kind === "empty" && <p className="text-[11px] text-zinc-500">This slot won&apos;t be used.</p>}
          </fieldset>
        );
      })}

      {empty > 0 && (
        <label className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-100 cursor-pointer">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
            className="mt-0.5 h-4 w-4 rounded border-amber-500 bg-zinc-950 accent-amber-500"
          />
          <span>
            I understand {empty === 1 ? "1 slot" : `${empty} slots`} will be left empty. You pay the full {tierName} price and
            empty slots can&apos;t be filled later.
          </span>
        </label>
      )}
    </div>
  );
}
