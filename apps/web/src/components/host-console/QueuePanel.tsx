"use client";

import * as React from "react";
import type { HostQueueEntry, HostQueueResponse } from "@platform/types";
import {
  ArrowUpToLine,
  CheckCircle2,
  Loader2,
  Music,
  Play,
  Search,
  SkipForward,
  Trash2,
  Ban,
  ArrowUpDown,
  HandCoins,
  Radio,
  History,
  ListMusic,
  Undo2,
  AudioLines,
} from "lucide-react";
import { ArtistLinkChip, TrackLinkChip } from "@/components/MusicLink";
import { formatDuration, timeAgo, tierTint } from "./useConsoleData";

export type QueueAction = "load" | "next" | "complete" | "skip" | "remove" | "block" | "priority" | "requeue";

interface QueuePanelProps {
  isLive: boolean;
  data: HostQueueResponse | null;
  loading: boolean;
  error: string | null;
  busyKey: string | null;
  onAction: (action: QueueAction, entry: HostQueueEntry) => void;
}

const HISTORY_LABEL: Record<string, { text: string; className: string }> = {
  MOVED_TO_HISTORY: { text: "Played", className: "text-emerald-400" },
  COMPLETED: { text: "Played", className: "text-emerald-400" },
  SKIPPED: { text: "Skipped", className: "text-amber-400" },
  REMOVED: { text: "Removed", className: "text-rose-400" },
  REJECTED: { text: "Rejected", className: "text-rose-400" },
};

export function QueuePanel({ isLive, data, loading, error, busyKey, onAction }: QueuePanelProps) {
  const [tab, setTab] = React.useState<"queue" | "history">("queue");
  const [filter, setFilter] = React.useState("");

  // The loaded song stays at the top of the queue (marked "Now playing")
  // until the next one is loaded; it then moves to history
  const waiting = React.useMemo(
    () => (data?.active ?? []).filter((e) => e.status !== "PLAYING"),
    [data],
  );
  const playing = React.useMemo(() => (data?.active ?? []).find((e) => e.status === "PLAYING") ?? null, [data]);
  const history = data?.history ?? [];
  const source = tab === "queue" ? waiting : history;

  const q = filter.trim().toLowerCase();
  const rows = q
    ? source.filter((e) =>
        [e.songName, e.artistName, e.submitterName, e.tierName]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q)),
      )
    : source;

  return (
    <section className="flex flex-col min-h-0 h-full bg-zinc-950/60" aria-label="Queue">
      {/* Tabs */}
      <div className="flex items-end gap-1 px-3 pt-3 border-b border-zinc-800">
        <TabButton active={tab === "queue"} onClick={() => setTab("queue")}>
          <ListMusic className="h-3.5 w-3.5" />
          <span className="tabular-nums">{waiting.length}</span> Queue
        </TabButton>
        <TabButton active={tab === "history"} onClick={() => setTab("history")}>
          <History className="h-3.5 w-3.5" /> History
        </TabButton>
      </div>

      {/* Filter */}
      <div className="p-3">
        <label className="relative block">
          <span className="sr-only">Filter queue</span>
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter by artist, title, tier…"
            className="w-full h-9 pl-9 pr-3 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
          />
        </label>
      </div>

      {/* List */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-3 space-y-1.5">
        {!isLive ? (
          <EmptyState
            icon={<Radio className="h-6 w-6" />}
            title="Queue opens when you go live"
            body="Set up your priority tiers and station settings now. They're saved for your next broadcast."
          />
        ) : loading ? (
          <div className="flex items-center justify-center py-16 text-zinc-500">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : error && !data ? (
          <EmptyState icon={<Music className="h-6 w-6" />} title="Couldn't load the queue" body={error} />
        ) : rows.length === 0 && !(tab === "queue" && playing && !q) ? (
          <EmptyState
            icon={<Music className="h-6 w-6" />}
            title={q ? "No matches" : tab === "queue" ? "Queue empty" : "Nothing played yet"}
            body={
              q
                ? "Try a different search."
                : tab === "queue"
                  ? "Share your station link on stream so viewers can submit tracks."
                  : "Tracks you play, skip or remove show up here."
            }
          />
        ) : (
          <>
          {tab === "queue" && playing && !q && <NowPlayingRow entry={playing} />}
          {rows.map((entry, index) =>
            tab === "queue" ? (
              <QueueRow
                key={entry.id}
                entry={entry}
                position={index + 1}
                busyKey={busyKey}
                onAction={onAction}
              />
            ) : (
              <HistoryRow key={entry.id} entry={entry} isLive={isLive} busyKey={busyKey} onAction={onAction} />
            ),
          )}
          </>
        )}
      </div>
    </section>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active}
      className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold uppercase tracking-wider border-b-2 -mb-px transition-colors ${
        active
          ? "border-violet-500 text-violet-300"
          : "border-transparent text-zinc-500 hover:text-zinc-300"
      }`}
    >
      {children}
    </button>
  );
}

function EmptyState({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="flex flex-col items-center text-center gap-2 py-14 px-4 text-zinc-500">
      {icon}
      <p className="text-sm font-semibold text-zinc-300">{title}</p>
      <p className="text-xs leading-relaxed max-w-[16rem]">{body}</p>
    </div>
  );
}

function QueueRow({
  entry,
  position,
  busyKey,
  onAction,
}: {
  entry: HostQueueEntry;
  position: number;
  busyKey: string | null;
  onAction: (action: QueueAction, entry: HostQueueEntry) => void;
}) {
  const isNext = entry.status === "NEXT";
  const busy = (a: QueueAction) => busyKey === `${a}:${entry.id}`;

  return (
    <article
      className={`group relative rounded-lg border p-2.5 transition-colors ${
        isNext
          ? "border-violet-500/60 bg-violet-500/10"
          : "border-zinc-800/80 bg-zinc-900/60 hover:border-zinc-700"
      }`}
    >
      <div className="flex items-start gap-2.5">
        <span
          className={`mt-0.5 h-7 w-7 shrink-0 rounded-md flex items-center justify-center text-[11px] font-mono font-bold ${
            isNext ? "bg-violet-600 text-white" : "bg-zinc-800 text-zinc-400"
          }`}
        >
          {position}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <p className="text-sm font-semibold text-zinc-100 truncate">{entry.songName}</p>
            {entry.explicitContent && (
              <span className="text-[9px] font-bold px-1 rounded bg-zinc-700 text-zinc-200" title="Explicit">
                E
              </span>
            )}
          </div>
          <p className="text-xs text-zinc-400 truncate">
            {entry.artistName}
            <span className="text-zinc-600"> · from {entry.submitterName}</span>
          </p>
          <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
            {isNext && (
              <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-violet-600/30 text-violet-200">
                NEXT UP
              </span>
            )}
            <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${tierTint(entry.colorSlot, entry.isPriority)}`}>
              {entry.tierName || (entry.isPriority ? "Priority" : "Free Line")}
            </span>
            {entry.hostGrant && (
              <span
                className="inline-flex items-center gap-1 text-[10px] font-semibold px-1.5 py-0.5 rounded border border-emerald-600/40 bg-emerald-500/10 text-emerald-300 max-w-[12rem]"
                title={entry.hostGrant.note ? `Paid outside TheQueue: ${entry.hostGrant.note}` : "Paid outside TheQueue"}
              >
                <HandCoins className="h-3 w-3 shrink-0" />
                <span className="truncate">{entry.hostGrant.note || "Paid outside"}</span>
              </span>
            )}
            <TrackLinkChip url={entry.externalUrl} size="xs" />
            <ArtistLinkChip url={entry.spotifyUrl} artistName={entry.artistName} size="xs" />
          </div>
        </div>
        <span className="text-[11px] font-mono text-zinc-500 tabular-nums shrink-0 mt-0.5">
          {formatDuration(entry.durationSeconds)}
        </span>
      </div>

      {/* Actions: a row on touch screens; on desktop they float over the row on hover/focus */}
      <div className="mt-2 flex flex-wrap items-center gap-1 lg:flex-nowrap lg:mt-0 lg:absolute lg:right-2 lg:bottom-2 lg:rounded-lg lg:bg-zinc-950/95 lg:p-1 lg:shadow-lg lg:ring-1 lg:ring-zinc-800 lg:opacity-0 lg:pointer-events-none lg:group-hover:opacity-100 lg:group-hover:pointer-events-auto lg:group-focus-within:opacity-100 lg:group-focus-within:pointer-events-auto transition-opacity">
        <RowButton label="Play now" tone="primary" busy={busy("load")} onClick={() => onAction("load", entry)}>
          <Play className="h-3 w-3 fill-current" />
        </RowButton>
        {!isNext && (
          <RowButton label="Make next up" busy={busy("next")} onClick={() => onAction("next", entry)}>
            <ArrowUpToLine className="h-3 w-3" />
          </RowButton>
        )}
        <RowButton label="Change priority" busy={busy("priority")} onClick={() => onAction("priority", entry)}>
          <ArrowUpDown className="h-3 w-3" />
        </RowButton>
        <RowButton label="Mark played" busy={busy("complete")} onClick={() => onAction("complete", entry)}>
          <CheckCircle2 className="h-3 w-3" />
        </RowButton>
        <RowButton label="Skip" busy={busy("skip")} onClick={() => onAction("skip", entry)}>
          <SkipForward className="h-3 w-3" />
        </RowButton>
        <RowButton label="Remove" tone="danger" busy={busy("remove")} onClick={() => onAction("remove", entry)}>
          <Trash2 className="h-3 w-3" />
        </RowButton>
        <RowButton label={`Block ${entry.submitterName}`} tone="danger" busy={busy("block")} onClick={() => onAction("block", entry)}>
          <Ban className="h-3 w-3" />
        </RowButton>
      </div>
    </article>
  );
}

function RowButton({
  label,
  tone = "default",
  busy,
  onClick,
  children,
}: {
  label: string;
  tone?: "default" | "primary" | "danger";
  busy: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  const tones = {
    default: "text-zinc-300 bg-zinc-800 hover:bg-zinc-700",
    primary: "text-white bg-violet-600 hover:bg-violet-500",
    danger: "text-zinc-400 bg-zinc-800 hover:bg-rose-950 hover:text-rose-300",
  };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      title={label}
      className={`inline-flex shrink-0 items-center gap-1 h-8 lg:h-7 px-2 rounded-md text-[11px] font-semibold whitespace-nowrap transition-colors disabled:opacity-50 ${tones[tone]}`}
    >
      {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : children}
      <span className="lg:sr-only">{label}</span>
    </button>
  );
}

/** The song loaded in the player, pinned at the top of the queue. */
function NowPlayingRow({ entry }: { entry: HostQueueEntry }) {
  return (
    <article className="rounded-lg border border-violet-500/50 bg-violet-950/25 p-2.5 flex items-start gap-2.5" aria-label="Now playing">
      <span className="mt-0.5 h-7 w-7 shrink-0 rounded-md bg-violet-600/30 text-violet-200 flex items-center justify-center">
        <AudioLines className="h-4 w-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-zinc-100 truncate">{entry.songName}</p>
        <p className="text-xs text-zinc-400 truncate">
          {entry.artistName}
          <span className="text-zinc-600"> · from {entry.submitterName}</span>
        </p>
        <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
          <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-violet-600 text-white">NOW PLAYING</span>
          <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded border ${tierTint(entry.colorSlot, entry.isPriority)}`}>
            {entry.tierName || (entry.isPriority ? "Priority" : "Free Line")}
          </span>
        </div>
      </div>
      <span className="text-[11px] font-mono text-zinc-500 tabular-nums shrink-0 mt-0.5">
        {formatDuration(entry.durationSeconds)}
      </span>
    </article>
  );
}

const REQUEUEABLE = ["MOVED_TO_HISTORY", "COMPLETED", "SKIPPED", "REMOVED"];

function HistoryRow({
  entry,
  isLive,
  busyKey,
  onAction,
}: {
  entry: HostQueueEntry;
  isLive: boolean;
  busyKey: string | null;
  onAction: (action: QueueAction, entry: HostQueueEntry) => void;
}) {
  const label = HISTORY_LABEL[entry.status] ?? { text: entry.status, className: "text-zinc-400" };
  const canRequeue = isLive && REQUEUEABLE.includes(entry.status);
  const busy = busyKey === `requeue:${entry.id}`;
  return (
    <article className="rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-2.5 flex items-start gap-2.5">
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-zinc-200 truncate">{entry.songName}</p>
        <p className="text-xs text-zinc-500 truncate">
          {entry.artistName} · from {entry.submitterName}
        </p>
        <div className="mt-1 flex items-center gap-1.5 flex-wrap">
          <TrackLinkChip url={entry.externalUrl} size="xs" />
          <ArtistLinkChip url={entry.spotifyUrl} artistName={entry.artistName} size="xs" />
        </div>
      </div>
      <div className="text-right shrink-0">
        <p className={`text-[11px] font-semibold ${label.className}`}>{label.text}</p>
        <p className="text-[10px] text-zinc-500">{timeAgo(entry.endedAt)}</p>
        {canRequeue && (
          <button
            type="button"
            onClick={() => onAction("requeue", entry)}
            disabled={busy}
            className="mt-1.5 inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-semibold text-zinc-200 bg-zinc-800 hover:bg-violet-600 hover:text-white transition-colors disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Undo2 className="h-3 w-3" />}
            Back to queue
          </button>
        )}
      </div>
    </article>
  );
}
