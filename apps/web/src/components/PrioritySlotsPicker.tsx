"use client";

import * as React from "react";
import { AlertTriangle, Ban, Dices, ListMusic, Loader2, Music, Square, Upload } from "lucide-react";
import type { PublicQueueEntry, TrackSummary } from "@platform/types";
import { api } from "../lib/api";
import { TrackUploader } from "./TrackUploader";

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
  /** Slots the buyer hasn't decided on yet (nothing picked, not declined) */
  missing: number;
  /** Every slot is filled or the buyer said to leave it empty */
  confirmedEmpty: boolean;
}

export const NO_SLOTS: SlotPick = { trackIds: [], boostIds: [], random: 0, empty: 0, missing: 0, confirmedEmpty: false };

type Slot =
  | { kind: "unset" }
  | { kind: "own"; trackId: string | null }
  | { kind: "queue"; entryId: string | null }
  | { kind: "random" }
  | { kind: "empty" };

const KINDS: { id: Slot["kind"]; label: string; icon: React.ElementType }[] = [
  { id: "own", label: "Your song", icon: Music },
  { id: "queue", label: "From the queue", icon: ListMusic },
  { id: "random", label: "Random free-line", icon: Dices },
  { id: "empty", label: "No song", icon: Square },
];

/** Plain list of slot numbers: "song 2", "songs 2 and 3", "songs 2, 3 and 4" */
function songList(nums: number[]): string {
  if (nums.length === 1) return `song ${nums[0]}`;
  return `songs ${nums.slice(0, -1).join(", ")} and ${nums[nums.length - 1]}`;
}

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
  onTrackReady,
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
  /** A song uploaded into a slot is ready: add it to the buyer's song list */
  onTrackReady?: (track: TrackSummary) => void;
}) {
  // Nothing is picked until the buyer chooses: paying waits for every slot
  const [slots, setSlots] = React.useState<Slot[]>(() => Array.from({ length: slotCount }, () => ({ kind: "unset" })));
  // The slot showing the uploader, and the slot whose new song is being checked
  const [uploadingSlot, setUploadingSlot] = React.useState<number | null>(null);
  const [checkingSlot, setCheckingSlot] = React.useState<number | null>(null);
  const [uploadError, setUploadError] = React.useState<string | null>(null);
  const [queue, setQueue] = React.useState<PublicQueueEntry[] | null>(null);

  React.useEffect(() => {
    setSlots((s) =>
      s.length === slotCount
        ? s
        : Array.from({ length: slotCount }, (_, i) => s[i] ?? { kind: "unset" as const }),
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
  // A slot is decided once it holds a song, is random, or was set to "No song"
  const undecided = slots.flatMap((s, i) =>
    s.kind === "unset" || (s.kind === "own" && !s.trackId) || (s.kind === "queue" && !s.entryId) ? [i + 2] : [],
  );
  const missing = undecided.length;

  React.useEffect(() => {
    onChange({ trackIds, boostIds, random, empty, missing, confirmedEmpty: missing === 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackIds.join(), boostIds.join(), random, empty, missing]);

  const set = (i: number, slot: Slot) => setSlots((s) => s.map((x, j) => (j === i ? slot : x)));
  const declineRest = () => {
    setUploadingSlot(null);
    setSlots((s) => s.map((x) => (x.kind === "unset" || (x.kind === "own" && !x.trackId) || (x.kind === "queue" && !x.entryId) ? { kind: "empty" } : x)));
  };

  // A new song is checked by the server before it can be used: wait for it
  const uploaded = async (i: number, trackId?: string) => {
    setUploadingSlot(null);
    setUploadError(null);
    if (!trackId) return;
    setCheckingSlot(i);
    const deadline = Date.now() + 90_000;
    try {
      for (;;) {
        const list = await api.tracks.list();
        const mine = list.find((t) => t.id === trackId);
        if (mine?.processingState === "READY") {
          onTrackReady?.(mine);
          set(i, { kind: "own", trackId: mine.id });
          return;
        }
        if (!mine || mine.processingState === "FAILED") {
          setUploadError("That file couldn't be read as a song. Try another file, or export it again as MP3 or WAV.");
          return;
        }
        if (Date.now() > deadline) {
          setUploadError("Your song is still being checked. It will show in the list when it's ready, so pick it then.");
          return;
        }
        await new Promise((r) => setTimeout(r, 2000));
      }
    } catch {
      setUploadError("Couldn't check your new song. It's saved in your library, so pick it from the list in a moment.");
    } finally {
      setCheckingSlot(null);
    }
  };
  const freeWaiting = (queue ?? []).filter((e) => !e.isPriority).length;

  return (
    <div className="space-y-3">
      <div className="rounded-lg border border-violet-500/40 bg-violet-500/10 p-3 text-xs text-violet-100 space-y-1">
        <p className="font-semibold">
          {tierName} covers {slotCount + 1} songs. Pick the other {slotCount === 1 ? "one" : slotCount} before you pay.
        </p>
        <p className="text-violet-200/80">
          For each one, upload a new song or pick one of yours, pick a song already waiting in the queue, or let a random
          free-line song move up. If you only want to send this one song, say so below.
        </p>
      </div>
      {slots.map((slot, i) => {
        const ownUsedElsewhere = trackIds.filter((id) => !(slot.kind === "own" && slot.trackId === id));
        const ownFull = slot.kind !== "own" || !slot.trackId ? ownUsedElsewhere.length >= ownLimit : false;
        const pickedElsewhere = boostIds.filter((id) => !(slot.kind === "queue" && slot.entryId === id));
        const chosen = slot.kind === "queue" && slot.entryId ? queue?.find((e) => e.id === slot.entryId) : null;
        return (
          <fieldset
            key={i}
            className={`rounded-lg border p-3 space-y-2 ${undecided.includes(i + 2) ? "border-amber-500/50 bg-amber-500/5" : "border-zinc-800 bg-zinc-950/40"}`}
          >
            <legend className="px-1 text-[11px] font-bold uppercase tracking-wider text-zinc-400">Song {i + 2}</legend>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5" role="radiogroup" aria-label={`Song ${i + 2}`}>
              {KINDS.map((k) => {
                const active = slot.kind === k.id;
                const disabled = k.id === "own" && !active && ownFull;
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

            {slot.kind === "unset" && (
              <p className="text-[11px] text-amber-300">Choose what song {i + 2} is, or pick &ldquo;No song&rdquo;.</p>
            )}

            {slot.kind === "own" && checkingSlot === i && (
              <p className="flex items-center gap-1.5 text-[11px] text-zinc-300">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking your new song…
              </p>
            )}
            {slot.kind === "own" && uploadingSlot === i && checkingSlot !== i && (
              <div className="rounded-md border border-zinc-800 p-2">
                <TrackUploader onSuccess={(id) => uploaded(i, id)} onCancel={() => setUploadingSlot(null)} />
              </div>
            )}
            {slot.kind === "own" && uploadingSlot !== i && checkingSlot !== i && !(ownFull && !slot.trackId) && (
              <div className="flex gap-2">
              <select
                aria-label={`Your song for song ${i + 2}`}
                value={slot.trackId ?? ""}
                onChange={(e) => set(i, { kind: "own", trackId: e.target.value || null })}
                className="h-9 w-full rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100"
              >
                <option value="">{tracks.length ? "Pick one of your songs…" : "No songs in your library yet: upload one"}</option>
                {tracks.map((t) => (
                  <option key={t.id} value={t.id} disabled={ownUsedElsewhere.includes(t.id)}>
                    {t.songName}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  setUploadError(null);
                  setUploadingSlot(i);
                }}
                className="flex shrink-0 items-center gap-1.5 h-9 rounded-md border border-zinc-700 px-3 text-[11px] font-semibold text-zinc-200 hover:border-violet-500"
              >
                <Upload className="h-3.5 w-3.5" /> Upload new
              </button>
              </div>
            )}
            {slot.kind === "own" && uploadError && checkingSlot === null && uploadingSlot === null && !slot.trackId && (
              <p className="text-[11px] text-red-300">{uploadError}</p>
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
            {slot.kind === "empty" && <p className="text-[11px] text-zinc-500">No song here. This slot won&apos;t be used.</p>}
          </fieldset>
        );
      })}

      {missing > 0 && (
        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 space-y-2">
          <p className="text-xs text-amber-100">
            Pick {songList(undecided)} first, or tell us you don&apos;t want to add {missing === 1 ? "another song" : "other songs"}.
          </p>
          <button
            type="button"
            onClick={declineRest}
            className="flex items-center gap-1.5 h-9 rounded-md border border-amber-500/60 px-3 text-xs font-semibold text-amber-100 hover:bg-amber-500/15"
          >
            <Ban className="h-3.5 w-3.5" /> I don&apos;t want to add {missing === 1 ? "another song" : "other songs"}
          </button>
        </div>
      )}
      {missing === 0 && empty > 0 && (
        <p className="rounded-lg border border-zinc-800 bg-zinc-950/40 p-3 text-xs text-zinc-300">
          {empty === 1 ? "1 slot" : `${empty} slots`} will be left empty. You still pay the full {tierName} price, and empty
          slots can&apos;t be filled later.
        </p>
      )}
    </div>
  );
}
