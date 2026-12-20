"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, Rocket, X } from "lucide-react";
import type { BoostOptions, PublicQueueEntry } from "@platform/types";
import { api } from "../lib/api";
import { useAuth } from "../providers/AuthProvider";
import { tierHex } from "../lib/overlay-styles";
import { goToCheckout } from "@/lib/checkout";

const money = (c: number) => `$${(c / 100).toFixed(2)}`;

/**
 * Pay to move someone else's waiting song up a tier. Your own songs can't be
 * boosted here (the server checks): move those up from My Submissions.
 * The host sees who boosted it.
 */
export function BoostDialog({
  entry,
  onClose,
  others = [],
}: {
  entry: PublicQueueEntry | null;
  onClose: () => void;
  /** Other waiting songs (not yours) that a multi-song tier's extra slots can lift */
  others?: PublicQueueEntry[];
}) {
  const router = useRouter();
  const { user } = useAuth();
  const [data, setData] = React.useState<BoostOptions | null>(null);
  const [pick, setPick] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  // Multi-song tiers: each extra slot is "" (empty), "random" (a random free-line song) or a queue entry id
  const [slots, setSlots] = React.useState<string[]>([]);
  const [confirmEmpty, setConfirmEmpty] = React.useState(false);
  const idem = React.useRef<string>("");

  React.useEffect(() => {
    if (!entry) return;
    setData(null);
    setPick(null);
    setError(null);
    idem.current = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
    if (!user) return;
    api.liveSessions
      .getBoostOptions(entry.liveSessionId, entry.id)
      .then((d) => {
        setData(d);
        setPick(d.options.find((o) => o.available)?.tierSnapshotId ?? null);
      })
      .catch((e: any) => setError(e?.message || "Couldn't load boost options"));
  }, [entry, user]);

  const chosen = data?.options.find((o) => o.tierSnapshotId === pick) ?? null;
  const extraCount = Math.max(0, (chosen?.trackCount ?? 1) - 1);
  React.useEffect(() => {
    setSlots(Array.from({ length: extraCount }, () => ""));
    setConfirmEmpty(false);
  }, [pick, extraCount]);

  if (!entry) return null;

  const emptySlots = slots.filter((s) => !s).length;
  // Songs a slot can lift: below the chosen tier, not already picked in another slot
  const candidates = (slot: number) =>
    others.filter(
      (o) => o.priorityRank < (chosen?.priorityRank ?? 0) && !slots.some((s, i) => i !== slot && s === o.id),
    );

  const pay = async () => {
    if (!pick) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.liveSessions.boostEntry(
        entry.liveSessionId,
        entry.id,
        pick,
        idem.current,
        extraCount
          ? {
              boostQueueEntryIds: slots.filter((s) => s && s !== "random"),
              randomFreeLineCount: slots.filter((s) => s === "random").length,
              confirmEmptySlots: confirmEmpty,
            }
          : undefined,
      );
      if (r.checkoutUrl) goToCheckout(r.checkoutUrl);
      else onClose();
    } catch (e: any) {
      setError(e?.message || "Couldn't start checkout");
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/70 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="boost-title"
        onClick={(e) => e.stopPropagation()}
        className="qt-sheet w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-950 p-5 space-y-4 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="boost-title" className="flex items-center gap-2 text-lg font-bold text-zinc-50">
              <Rocket className="h-5 w-5 text-fuchsia-400" /> Boost this song
            </h2>
            <p className="text-sm text-zinc-300 mt-0.5">
              <b>{entry.songName}</b> <span className="text-zinc-500">by {entry.artistName}</span>
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1 text-zinc-500 hover:text-zinc-200">
            <X className="h-5 w-5" />
          </button>
        </div>

        {!user ? (
          <div className="space-y-3">
            <p className="text-sm text-zinc-400">Log in to boost someone&apos;s song.</p>
            <button
              type="button"
              onClick={() => router.push(`/login?redirect=${encodeURIComponent(window.location.pathname)}`)}
              className="h-10 w-full rounded-lg bg-violet-600 text-sm font-bold text-white"
            >
              Log in
            </button>
          </div>
        ) : error && !data ? (
          <p className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-100">{error}</p>
        ) : !data ? (
          <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
        ) : (
          <>
            <p className="text-xs text-zinc-400 leading-relaxed">
              You&apos;re paying to move someone else&apos;s song up. It isn&apos;t yours, so the host will see that you
              boosted it.
              {data.currentTier ? ` It's in ${data.currentTier.name} now, so you only pay the difference.` : ""}
            </p>
            {data.options.length === 0 ? (
              <p className="text-sm text-zinc-400">This song is already in the top tier.</p>
            ) : (
              <div className="space-y-2" role="radiogroup" aria-label="Boost to">
                {data.options.map((o) => (
                  <button
                    key={o.tierSnapshotId}
                    type="button"
                    role="radio"
                    aria-checked={pick === o.tierSnapshotId}
                    disabled={!o.available}
                    onClick={() => setPick(o.tierSnapshotId)}
                    className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left disabled:opacity-40 ${
                      pick === o.tierSnapshotId ? "border-fuchsia-500 bg-fuchsia-500/10" : "border-zinc-800 hover:bg-zinc-900"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <span className="h-3 w-3 rounded-full" style={{ background: tierHex(o.colorSlot) }} />
                      <span className="text-sm font-semibold text-zinc-100">{o.name}</span>
                      {(o.trackCount ?? 1) > 1 && (
                        <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-[10px] font-bold uppercase text-zinc-300">
                          {o.trackCount} songs
                        </span>
                      )}
                    </span>
                    <span className="text-sm font-bold text-zinc-100 tabular-nums">
                      {o.available ? money(o.costCents) : o.reason === "LINE_FULL" ? "Full" : "Closed"}
                    </span>
                  </button>
                ))}
              </div>
            )}
            {extraCount > 0 && (
              <div className="space-y-2 rounded-lg border border-zinc-800 p-3">
                <p className="text-xs text-zinc-300">
                  {chosen?.name} covers {extraCount + 1} songs. This one is the first; pick what the other{" "}
                  {extraCount === 1 ? "slot lifts" : `${extraCount} slots lift`}.
                </p>
                {slots.map((value, i) => (
                  <label key={i} className="block space-y-1">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">Song {i + 2}</span>
                    <select
                      value={value}
                      onChange={(e) => {
                        const next = [...slots];
                        next[i] = e.target.value;
                        setSlots(next);
                      }}
                      className="h-10 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2 text-sm text-zinc-100"
                    >
                      <option value="">Leave empty</option>
                      <option value="random">A random free-line song</option>
                      {candidates(i).map((o) => (
                        <option key={o.id} value={o.id}>
                          {o.songName} · {o.artistName}
                          {o.tierName ? ` (${o.tierName})` : ""}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
                {emptySlots > 0 && (
                  <label className="flex items-start gap-2 text-xs text-amber-200">
                    <input
                      type="checkbox"
                      checked={confirmEmpty}
                      onChange={(e) => setConfirmEmpty(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-fuchsia-500"
                    />
                    <span>
                      Leave {emptySlots === 1 ? "1 slot" : `${emptySlots} slots`} empty. You still pay the full tier price.
                    </span>
                  </label>
                )}
              </div>
            )}
            {error && <p className="text-sm text-rose-400">{error}</p>}
            <button
              type="button"
              onClick={pay}
              disabled={!pick || busy || (emptySlots > 0 && !confirmEmpty)}
              className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-fuchsia-600 text-sm font-bold text-white hover:bg-fuchsia-500 disabled:opacity-50"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {pick ? `Boost for ${money(data.options.find((o) => o.tierSnapshotId === pick)?.costCents ?? 0)}` : "Pick a tier"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
