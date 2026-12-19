"use client";

import * as React from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowUpToLine, Loader2, Radio, ShieldCheck, Trash2 } from "lucide-react";
import type { ModQueueEntry, ModQueueResponse } from "@platform/types";
import { api } from "@/lib/api";
import { useAuth } from "@/providers/AuthProvider";
import { tierHex } from "@/lib/overlay-styles";
import { useConfirm } from "@/providers/ConfirmProvider";
import { ActivityFeed } from "@/components/host-console/ActivityFeed";
import { useLiveNudge } from "@/hooks/useLiveNudge";

const POLL_MS = 5000;
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;

/** Moderator view of a host's live queue: remove songs or move one up next */
export default function ModQueuePage() {
  const slug = (useParams()?.slug as string)?.toLowerCase();
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();
  const [data, setData] = React.useState<ModQueueResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  // Live messages: the queue updates as the host plays and songs come in
  const loadRef = React.useRef<() => void>(() => {});
  const liveConnected = useLiveNudge(data?.liveSessionId ?? null, () => loadRef.current());

  const load = React.useCallback(() => {
    api.mod
      .queue(slug)
      .then((d) => {
        setData(d);
        setError(null);
      })
      .catch((e: any) => setError(e?.status === 403 ? "You're not a moderator for this station." : e?.message || "Couldn't load the queue"));
  }, [slug]);

  loadRef.current = load;

  React.useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      router.push(`/login?redirect=/mod/${slug}`);
      return;
    }
    load();
    const t = setInterval(() => document.visibilityState === "visible" && load(), liveConnected ? POLL_MS * 6 : POLL_MS);
    return () => clearInterval(t);
  }, [isLoading, isAuthenticated, load, router, slug, liveConnected]);

  const ask = useConfirm();
  const act = async (e: ModQueueEntry, kind: "remove" | "next") => {
    if (
      kind === "remove" &&
      !(await ask({
        title: `Remove "${e.songName}"?`,
        body: `${e.artistName}'s song leaves the queue.`,
        confirmLabel: "Remove song",
        danger: true,
      }))
    )
      return;
    setBusy(`${e.id}:${kind}`);
    setNotice(null);
    try {
      if (kind === "remove") await api.mod.remove(slug, e.id);
      else await api.mod.playNext(slug, e.id);
      setNotice(kind === "remove" ? `Removed "${e.songName}".` : `"${e.songName}" is up next.`);
    } catch (err: any) {
      setNotice(err?.status === 409 ? "The queue just changed. Try again." : err?.message || "That didn't work");
    } finally {
      setBusy(null);
      load();
    }
  };

  const Row = (e: ModQueueEntry, i: number | null) => (
    <li key={e.id} className="flex items-center gap-3 px-3 py-2.5">
      {i !== null && <span className="w-6 text-right text-xs text-zinc-500 tabular-nums">{i + 1}</span>}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="truncate text-sm font-semibold text-zinc-100">{e.songName}</span>
          {e.isPriority && (
            <span className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase text-zinc-950" style={{ background: tierHex(e.colorSlot) }}>
              {e.tierName}
            </span>
          )}
        </span>
        <span className="block truncate text-xs text-zinc-400">
          {e.artistName} · sent by {e.submitterName} · {mmss(e.durationSeconds)}
        </span>
        {e.artistNote && <span className="mt-0.5 block truncate text-[11px] italic text-zinc-500">“{e.artistNote}”</span>}
      </span>
      {i !== null && (
        <span className="flex shrink-0 gap-1.5">
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => act(e, "next")}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-zinc-700 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
          >
            {busy === `${e.id}:next` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowUpToLine className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">Up next</span>
          </button>
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => act(e, "remove")}
            aria-label={`Remove ${e.songName}`}
            className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-rose-600/50 text-xs font-semibold text-rose-200 hover:bg-rose-500/10 disabled:opacity-50"
          >
            {busy === `${e.id}:remove` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            <span className="hidden sm:inline">Remove</span>
          </button>
        </span>
      )}
    </li>
  );

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 pb-12">
      <div>
        <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-400">
          <ShieldCheck className="h-3.5 w-3.5" /> Moderator
        </p>
        <h1 className="text-2xl font-black text-zinc-50">{data?.stationName ?? "Queue"}</h1>
        {data && (
          <p className="text-sm text-zinc-400">
            {data.isLive ? (
              <>
                <span className="font-semibold text-emerald-400">● Live</span>
                {data.liveTitle ? ` · ${data.liveTitle}` : ""}
              </>
            ) : (
              `${data.hostName} isn't live right now.`
            )}{" "}
            · <Link href={`/${slug}`} className="text-violet-300 hover:underline">Station page</Link>
          </p>
        )}
      </div>
      {error && <p className="text-sm text-rose-400">{error}</p>}
      {notice && <p className="text-sm text-zinc-200" role="status">{notice}</p>}
      {!data ? (
        !error && <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
      ) : data.isLive ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem] lg:items-start">
        <div className="space-y-5 min-w-0">
          <section aria-label="In the player">
            <h2 className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-zinc-400">
              <Radio className="h-3.5 w-3.5 text-rose-400" /> In the player
            </h2>
            <ul className="rounded-xl border glass">
              {data.current ? Row(data.current, null) : <li className="px-3 py-3 text-sm text-zinc-500">Nothing loaded.</li>}
            </ul>
          </section>
          <section aria-label="Waiting">
            <h2 className="mb-2 text-xs font-bold uppercase tracking-wider text-zinc-400">Waiting ({data.waiting.length})</h2>
            {data.waiting.length === 0 ? (
              <p className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">The queue is empty.</p>
            ) : (
              <ol className="divide-y divide-zinc-800 rounded-xl border glass">
                {data.waiting.map((e, i) => Row(e, i))}
              </ol>
            )}
          </section>
        </div>
          <section aria-label="Action log" className="rounded-xl border glass overflow-hidden lg:sticky lg:top-4">
            <h2 className="px-4 pt-3 text-xs font-bold uppercase tracking-wider text-zinc-400">Action log</h2>
            <p className="px-4 pb-1 text-[11px] text-zinc-400">What happened this live. Moderators shows what each moderator did.</p>
            <ActivityFeed
              viewer="moderator"
              refreshKey={`${data.current?.id ?? ""}|${data.waiting.map((w) => w.id).join(",")}`}
              load={(before) => api.mod.activity(slug, before)}
            />
          </section>
        </div>
      ) : null}
    </div>
  );
}
