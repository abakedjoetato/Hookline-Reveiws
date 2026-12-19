"use client";

import * as React from "react";
import { ArrowRightLeft, Loader2, Radio, X } from "lucide-react";
import type { QueuePassState, QueuePassTarget } from "@platform/types";
import { api } from "@/lib/api";
import { useConfirm } from "@/providers/ConfirmProvider";

const POLL_MS = 15_000;

/** Pass-the-queue state, checked every 15 seconds while the console is open */
export function usePassState() {
  const [state, setState] = React.useState<QueuePassState | null>(null);
  const load = React.useCallback(() => {
    api.host.passState().then(setState).catch(() => {});
  }, []);
  React.useEffect(() => {
    load();
    const t = setInterval(() => document.visibilityState === "visible" && load(), POLL_MS);
    return () => clearInterval(t);
  }, [load]);
  return { state, reload: load };
}

/** Offers from other hosts to pass you their waiting free-line songs */
export function IncomingPasses({
  state,
  isLive,
  onChanged,
}: {
  state: QueuePassState | null;
  isLive: boolean;
  onChanged: (message: string) => void;
}) {
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const offers = (state?.incoming ?? []).filter((p) => p.status === "PENDING");
  if (!offers.length) return null;

  const act = async (id: string, kind: "accept" | "decline", from: string) => {
    setBusy(`${id}:${kind}`);
    setError(null);
    try {
      if (kind === "accept") {
        const res = await api.host.acceptPass(id);
        onChanged(
          res.movedCount
            ? `${res.movedCount} song${res.movedCount === 1 ? "" : "s"} from ${from} joined the end of your free line.`
            : `None of ${from}'s songs could move (they were already here or from people you blocked).`,
        );
      } else {
        await api.host.declinePass(id);
        onChanged(`You turned down ${from}'s songs.`);
      }
    } catch (err: any) {
      setError(err?.message || "That didn't work. Try again.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mx-3 mt-3 space-y-2">
      {offers.map((p) => (
        <div
          key={p.id}
          role="alert"
          className="flex flex-wrap items-center gap-3 rounded-xl border border-sky-500/40 bg-sky-500/10 px-4 py-3"
        >
          <ArrowRightLeft className="h-4 w-4 shrink-0 text-sky-300" />
          <p className="min-w-0 flex-1 text-sm text-zinc-100">
            <span className="font-bold">{p.fromName}</span> wants to pass you {p.songCount} free-line song
            {p.songCount === 1 ? "" : "s"}. They'd join the end of your free line.
            {!isLive && <span className="block text-xs text-zinc-400">Go live to accept.</span>}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={!isLive || busy !== null}
              onClick={() => act(p.id, "accept", p.fromName)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-sky-500 hover:bg-sky-400 text-xs font-bold text-zinc-950 disabled:opacity-50"
            >
              {busy === `${p.id}:accept` && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Take the songs
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => act(p.id, "decline", p.fromName)}
              className="h-8 px-3 rounded-lg border border-zinc-700 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
            >
              No thanks
            </button>
          </div>
        </div>
      ))}
      {error && <p className="px-1 text-xs text-rose-400">{error}</p>}
    </div>
  );
}

/** Offer your waiting free-line songs to a host who is live now */
export function PassQueueDialog({
  state,
  onClose,
  onChanged,
}: {
  state: QueuePassState | null;
  onClose: () => void;
  onChanged: () => void;
}) {
  const [targets, setTargets] = React.useState<QueuePassTarget[] | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const ask = useConfirm();

  React.useEffect(() => {
    api.host.passTargets().then(setTargets).catch(() => setTargets([]));
  }, []);

  const free = state?.freeWaiting ?? 0;
  const out = state?.outgoing;

  const offer = async (t: QueuePassTarget) => {
    const ok = await ask({
      title: `Offer your free-line songs to ${t.hostName}?`,
      body: `${free} waiting song${free === 1 ? "" : "s"} move to their free line if they accept. Paid songs stay with you.`,
      confirmLabel: `Offer to ${t.hostName}`,
    });
    if (!ok) return;
    setBusy(t.stationId);
    setError(null);
    try {
      await api.host.offerPass(t.stationId);
      onChanged();
    } catch (err: any) {
      setError(err?.message || "Couldn't send the offer");
    } finally {
      setBusy(null);
    }
  };

  const cancel = async () => {
    if (!out) return;
    setBusy("cancel");
    try {
      await api.host.cancelPass(out.id);
      onChanged();
    } catch (err: any) {
      setError(err?.message || "Couldn't cancel");
    } finally {
      setBusy(null);
    }
  };

  const statusLine = (() => {
    if (!out) return null;
    switch (out.status) {
      case "PENDING":
        return `Waiting for ${out.toName} to answer about your ${out.songCount} song${out.songCount === 1 ? "" : "s"}.`;
      case "ACCEPTED":
        return `${out.toName} took ${out.movedCount} of your songs.`;
      case "DECLINED":
        return `${out.toName} said no thanks.`;
      case "EXPIRED":
        return `${out.toName} didn't answer, so the offer ended.`;
      default:
        return null;
    }
  })();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Pass the queue">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/75 backdrop-blur-sm" />
      <div className="qt-pop relative w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-zinc-50">Pass the queue</h2>
            <p className="text-xs text-zinc-400 mt-1">
              Ending early? Offer the free-line songs still waiting ({free}) to a host who is live now. If they accept,
              the songs join the end of their free line. Paid songs stay with you and carry over to your next live.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="text-zinc-400 hover:text-zinc-200">
            <X className="h-5 w-5" />
          </button>
        </div>
        {statusLine && (
          <div className="flex items-center gap-2 rounded-lg border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-xs text-zinc-200">
            <span className="flex-1">{statusLine}</span>
            {out?.status === "PENDING" && (
              <button type="button" onClick={cancel} disabled={busy !== null} className="font-semibold text-rose-300 hover:text-rose-200">
                Cancel offer
              </button>
            )}
          </div>
        )}
        {free === 0 ? (
          <p className="text-sm text-zinc-400">You have no free-line songs waiting to pass on.</p>
        ) : targets === null ? (
          <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
        ) : targets.length === 0 ? (
          <p className="text-sm text-zinc-400">No other hosts are live right now.</p>
        ) : (
          <ul className="divide-y divide-zinc-800 rounded-xl border border-zinc-800">
            {targets.map((t) => (
              <li key={t.stationId} className="flex items-center gap-3 px-3 py-2.5">
                <Radio className="h-4 w-4 shrink-0 text-rose-400" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-zinc-100">{t.hostName}</p>
                  <p className="truncate text-[11px] text-zinc-400">
                    {t.liveTitle || t.stationName}
                    {t.freeLineOpen ? "" : " · free line closed"}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy !== null || out?.status === "PENDING"}
                  onClick={() => offer(t)}
                  className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-sky-500/50 text-xs font-semibold text-sky-200 hover:bg-sky-500/10 disabled:opacity-50"
                >
                  {busy === t.stationId && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Offer
                </button>
              </li>
            ))}
          </ul>
        )}
        {error && <p className="text-sm text-rose-400">{error}</p>}
      </div>
    </div>
  );
}
