"use client";

import * as React from "react";
import Link from "next/link";
import { Handshake, Loader2, Plus, Search, Trash2, X } from "lucide-react";
import type { CollabState, CollabSummary, CollabTarget } from "@platform/types";
import { api } from "@/lib/api";
import { setShared, SHARED_KEYS, useShared } from "@/lib/shared-data";
import { useConfirm } from "@/providers/ConfirmProvider";

const POLL_MS = 15_000;
const MAX_GUESTS = 3;

/** Collab state, checked every 15 seconds while the console is open */
export function useCollabState() {
  const shared = useShared<CollabState>(SHARED_KEYS.collab, () => api.host.collabState(), { pollMs: POLL_MS });
  const put = React.useCallback((s: CollabState) => setShared(SHARED_KEYS.collab, s), []);
  return { state: shared.data ?? null, reload: shared.reload, put };
}

const STATUS_WORDS: Record<string, string> = {
  INVITED: "Waiting",
  ACCEPTED: "In",
  DECLINED: "Said no",
  LEFT: "Left",
};

function errorText(err: unknown) {
  return (err as { message?: string })?.message || "That didn't work. Try again.";
}

/** Everyone's share in one line, e.g. "You 50%, Host B 30%, Host C 20%" */
function splitLine(c: CollabSummary) {
  return c.members.map((m) => `${m.isYou ? "You" : m.hostName} ${m.sharePercent}%`).join(", ");
}

/** Invites to collab lives, shown at the top of the console */
export function CollabInvites({ state, onChanged }: { state: CollabState | null; onChanged: (s: CollabState, text: string) => void }) {
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const ask = useConfirm();
  const invites = state?.invites ?? [];
  if (!invites.length) return null;

  const accept = async (c: CollabSummary) => {
    const ok = await ask({
      title: `Join ${c.leadStationName}'s collab live?`,
      body: `While it runs, your station page, overlays and submit window use ${c.leadStationName}'s live and queue, and you can help run it from the Moderate page. Paid songs in it are split: ${splitLine(c)} of the host share. You can leave at any time, which ends the collab for everyone.`,
      confirmLabel: "Join the collab",
    });
    if (!ok) return;
    setBusy(`${c.id}:accept`);
    setError(null);
    try {
      const next = await api.host.acceptCollab(c.id);
      onChanged(next, next.current?.status === "ACTIVE" ? "The collab is on. Your station page now shows the shared queue." : "You're in. The collab starts when everyone has said yes.");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const decline = async (c: CollabSummary) => {
    setBusy(`${c.id}:decline`);
    setError(null);
    try {
      onChanged(await api.host.declineCollab(c.id), `You turned down ${c.leadStationName}'s collab.`);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="mx-3 mt-3 space-y-2">
      {invites.map((c) => (
        <div key={c.id} role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border border-fuchsia-500/40 bg-fuchsia-500/10 px-4 py-3">
          <Handshake className="h-4 w-4 shrink-0 text-fuchsia-300" />
          <p className="min-w-0 flex-1 text-sm text-zinc-100">
            <span className="font-bold">{c.leadStationName}</span> invites you to a collab live.
            <span className="block text-xs text-zinc-300">Split of the host share: {splitLine(c)}</span>
            {!state?.payoutsReady && (
              <span className="block text-xs text-amber-300">Finish setting up payments to join, so your share can be paid.</span>
            )}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy !== null || !state?.payoutsReady}
              onClick={() => accept(c)}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-fuchsia-500 hover:bg-fuchsia-400 text-xs font-bold text-zinc-950 disabled:opacity-50"
            >
              {busy === `${c.id}:accept` && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Review and join
            </button>
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => decline(c)}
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

/** A line under the console header while you're in a collab */
export function CollabStrip({ state, onOpen }: { state: CollabState | null; onOpen: () => void }) {
  const c = state?.current;
  if (!c) return null;
  const others = c.members.filter((m) => !m.isYou).map((m) => m.hostName);
  const text =
    c.status === "ACTIVE"
      ? c.youLead
        ? `Collab live with ${others.join(", ")}. Paid songs are split ${splitLine(c)}.`
        : `You're in ${c.leadStationName}'s collab. Your station page shows the shared queue.`
      : `Collab waiting for ${c.members.filter((m) => m.status !== "ACCEPTED").map((m) => m.hostName).join(", ")} to say yes.`;
  return (
    <div className="mx-3 mt-3 flex flex-wrap items-center gap-3 rounded-xl border border-fuchsia-500/30 bg-fuchsia-500/5 px-4 py-2.5">
      <Handshake className="h-4 w-4 shrink-0 text-fuchsia-300" />
      <p className="min-w-0 flex-1 text-xs text-zinc-200">{text}</p>
      {!c.youLead && c.status === "ACTIVE" && (
        <Link href={`/mod/${c.leadSlug}`} className="text-xs font-semibold text-fuchsia-200 hover:text-fuchsia-100">
          Open the shared queue
        </Link>
      )}
      <button type="button" onClick={onOpen} className="text-xs font-semibold text-zinc-300 hover:text-zinc-100">
        Details
      </button>
    </div>
  );
}

type Guest = { stationId: string; hostName: string; stationName: string; sharePercent: number };

/** Start a collab, change its split before it starts, or see and end the one you're in */
export function CollabDialog({
  state,
  isLive,
  onClose,
  onChanged,
}: {
  state: CollabState | null;
  isLive: boolean;
  onClose: () => void;
  onChanged: (s: CollabState, text?: string) => void;
}) {
  const current = state?.current ?? null;
  const editing = Boolean(current && current.youLead && current.status === "PENDING");
  const [leadPercent, setLeadPercent] = React.useState(() => current?.members.find((m) => m.isLead)?.sharePercent ?? 50);
  const [guests, setGuests] = React.useState<Guest[]>(() =>
    (current?.members ?? [])
      .filter((m) => !m.isLead && m.status !== "DECLINED" && m.status !== "LEFT")
      .map((m) => ({ stationId: m.stationId, hostName: m.hostName, stationName: m.stationName, sharePercent: m.sharePercent })),
  );
  const [query, setQuery] = React.useState("");
  const [results, setResults] = React.useState<CollabTarget[] | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const ask = useConfirm();

  React.useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults(null);
      return;
    }
    const t = setTimeout(() => {
      api.host.collabTargets(q).then(setResults).catch(() => setResults([]));
    }, 250);
    return () => clearTimeout(t);
  }, [query]);

  const total = leadPercent + guests.reduce((n, g) => n + (Number.isFinite(g.sharePercent) ? g.sharePercent : 0), 0);
  const valid =
    guests.length > 0 &&
    total === 100 &&
    [leadPercent, ...guests.map((g) => g.sharePercent)].every((p) => Number.isInteger(p) && p >= 1 && p <= 99);

  const add = (t: CollabTarget) => {
    if (guests.some((g) => g.stationId === t.stationId) || guests.length >= MAX_GUESTS) return;
    // Even split for whoever is in, the rest to you
    const n = guests.length + 2;
    const each = Math.floor(100 / n);
    setGuests([...guests.map((g) => ({ ...g, sharePercent: each })), { stationId: t.stationId, hostName: t.hostName, stationName: t.stationName, sharePercent: each }]);
    setLeadPercent(100 - each * (n - 1));
    setQuery("");
    setResults(null);
  };

  const send = async () => {
    if (!valid) return;
    const names = guests.map((g) => `${g.hostName} ${g.sharePercent}%`).join(", ");
    const ok = await ask({
      title: editing ? "Send the new split?" : "Send the collab invites?",
      body: `You ${leadPercent}%, ${names} of the host share (85% of each paid song). Each host has to say yes${editing ? " again" : ""} before it starts. Once it's on, TheQueue takes each payment and sends every host their share.`,
      confirmLabel: editing ? "Send new split" : "Send invites",
    });
    if (!ok) return;
    setBusy("send");
    setError(null);
    const split = { leadPercent, guests: guests.map((g) => ({ stationId: g.stationId, sharePercent: g.sharePercent })) };
    try {
      const next = editing && current ? await api.host.updateCollabSplit(current.id, split) : await api.host.startCollab(split);
      onChanged(next, "Invites sent. The collab starts when every host says yes.");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const finish = async (kind: "end" | "leave") => {
    if (!current) return;
    const ok = await ask({
      title: kind === "end" ? (current.status === "ACTIVE" ? "End the collab?" : "Call off the collab?") : "Leave the collab?",
      body:
        kind === "end"
          ? "Each station goes back to its own page and queue. Songs already paid for stay split as agreed."
          : "That ends the collab for everyone, and your station page goes back to your own. Songs already paid for stay split as agreed.",
      confirmLabel: kind === "end" ? "End it" : "Leave",
      danger: true,
    });
    if (!ok) return;
    setBusy(kind);
    setError(null);
    try {
      const next = kind === "end" ? await api.host.endCollab(current.id) : await api.host.leaveCollab(current.id);
      onChanged(next, kind === "end" ? "The collab has ended." : "You left the collab.");
      onClose();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const showForm = !current || editing;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Collab live">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/75 backdrop-blur-sm" />
      <div className="qt-pop relative w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold text-zinc-50">Collab live</h2>
            <p className="text-xs text-zinc-400 mt-1">
              Share your live's queue with up to {MAX_GUESTS} other hosts. Their station pages send songs to your queue, they
              can help run it, and paid songs are split between you at the percentages you set. Everyone says yes first.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="text-zinc-400 hover:text-zinc-200">
            <X className="h-5 w-5" />
          </button>
        </div>

        {current && (
          <div className="space-y-2 rounded-xl border border-zinc-800 p-3">
            <p className="text-xs font-semibold text-zinc-300">
              {current.status === "ACTIVE" ? "On now" : "Waiting for everyone to say yes"} · {current.leadStationName}&apos;s live
            </p>
            <ul className="space-y-1">
              {current.members.map((m) => (
                <li key={m.id} className="flex items-center justify-between text-sm text-zinc-100">
                  <span className="truncate">
                    {m.isYou ? "You" : m.hostName}
                    {m.isLead && <span className="text-[11px] text-zinc-400"> · started it</span>}
                  </span>
                  <span className="text-xs text-zinc-300">
                    {m.sharePercent}% · {STATUS_WORDS[m.status] ?? m.status}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {showForm && !isLive && !current && <p className="text-sm text-zinc-400">Go live first, then start a collab from here.</p>}
        {showForm && isLive && !state?.payoutsReady && (
          <p className="text-sm text-amber-300">Finish setting up payments first, so your share can be paid.</p>
        )}

        {showForm && isLive && state?.payoutsReady && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="flex-1 text-sm text-zinc-100">You</span>
              <PercentBox value={leadPercent} onChange={setLeadPercent} label="Your share" />
            </div>
            {guests.map((g, i) => (
              <div key={g.stationId} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-sm text-zinc-100">
                  {g.hostName}
                  <span className="block text-[11px] text-zinc-400">{g.stationName}</span>
                </span>
                <PercentBox
                  value={g.sharePercent}
                  label={`${g.hostName}'s share`}
                  onChange={(v) => setGuests(guests.map((x, k) => (k === i ? { ...x, sharePercent: v } : x)))}
                />
                <button
                  type="button"
                  aria-label={`Take ${g.hostName} out`}
                  onClick={() => setGuests(guests.filter((_, k) => k !== i))}
                  className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:bg-rose-500/10 hover:text-rose-300"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
            <p className={`text-xs ${total === 100 ? "text-zinc-400" : "text-amber-300"}`}>
              Total {total}% of the host share{total === 100 ? "" : ". It has to be 100%."}
            </p>

            {guests.length < MAX_GUESTS && (
              <div className="space-y-2">
                <label className="flex items-center gap-2 rounded-lg border border-zinc-700 bg-zinc-950 px-3 h-9">
                  <Search className="h-4 w-4 text-zinc-500" />
                  <input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Find a host by station name or address"
                    aria-label="Find a host"
                    className="min-w-0 flex-1 bg-transparent text-sm text-zinc-100 outline-none placeholder:text-zinc-500"
                  />
                </label>
                {results && results.length === 0 && <p className="text-xs text-zinc-400">No hosts found.</p>}
                {results && results.length > 0 && (
                  <ul className="divide-y divide-zinc-800 rounded-xl border border-zinc-800">
                    {results.map((t) => (
                      <li key={t.stationId} className="flex items-center gap-3 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm font-semibold text-zinc-100">{t.hostName}</p>
                          <p className="truncate text-[11px] text-zinc-400">
                            {t.stationName}
                            {t.isLive ? " · live now (they end their own live to join)" : ""}
                            {t.payoutsReady ? "" : " · payments not set up"}
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={!t.payoutsReady || guests.some((g) => g.stationId === t.stationId)}
                          onClick={() => add(t)}
                          className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-fuchsia-500/50 text-xs font-semibold text-fuchsia-200 hover:bg-fuchsia-500/10 disabled:opacity-40"
                        >
                          <Plus className="h-3.5 w-3.5" /> Add
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={send}
              disabled={!valid || busy !== null}
              className="inline-flex w-full items-center justify-center gap-2 h-10 rounded-xl bg-fuchsia-500 hover:bg-fuchsia-400 text-sm font-bold text-zinc-950 disabled:opacity-50"
            >
              {busy === "send" && <Loader2 className="h-4 w-4 animate-spin" />}
              {editing ? "Send the new split" : "Send invites"}
            </button>
            {editing && <p className="text-[11px] text-zinc-400">Changing the split asks every host to say yes again.</p>}
          </div>
        )}

        {current && (
          <div className="flex flex-wrap gap-2">
            {!current.youLead && current.status === "ACTIVE" && (
              <Link
                href={`/mod/${current.leadSlug}`}
                className="inline-flex items-center h-9 px-3 rounded-lg border border-fuchsia-500/50 text-xs font-semibold text-fuchsia-200 hover:bg-fuchsia-500/10"
              >
                Open the shared queue
              </Link>
            )}
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => finish(current.youLead ? "end" : "leave")}
              className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-rose-500/50 text-xs font-semibold text-rose-200 hover:bg-rose-500/10 disabled:opacity-50"
            >
              {(busy === "end" || busy === "leave") && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {current.youLead ? (current.status === "ACTIVE" ? "End the collab" : "Call it off") : "Leave the collab"}
            </button>
          </div>
        )}
        {error && <p className="text-sm text-rose-400">{error}</p>}
      </div>
    </div>
  );
}

function PercentBox({ value, onChange, label }: { value: number; onChange: (v: number) => void; label: string }) {
  return (
    <label className="flex items-center gap-1 rounded-lg border border-zinc-700 bg-zinc-950 px-2 h-8">
      <input
        type="number"
        inputMode="numeric"
        min={1}
        max={99}
        step={1}
        value={Number.isFinite(value) ? value : ""}
        aria-label={label}
        onChange={(e) => onChange(e.target.value === "" ? NaN : Math.round(Number(e.target.value)))}
        className="w-12 bg-transparent text-right text-sm text-zinc-100 outline-none"
      />
      <span className="text-xs text-zinc-400">%</span>
    </label>
  );
}
