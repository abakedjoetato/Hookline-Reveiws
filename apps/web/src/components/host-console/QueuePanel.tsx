"use client";

import { tierHex } from "@/lib/overlay-styles";
import * as React from "react";
import type { HostQueueEntry, HostQueueResponse } from "@platform/types";
import { AiFlagBadge } from "./AiFlagBadge";
import { SoundCheckBadge } from "./SoundCheck";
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
  Shuffle,
  Gift,
  Dices,
  Rocket,
  ChevronDown,
  ChevronUp,
  ChevronsUp,
  ChevronsDown,
  GripVertical,
  Repeat,
  MessageSquareQuote,
  Flag,
  RotateCcw,
  Star,
} from "lucide-react";
import { ArtistLinkChip, TrackLinkChip } from "@/components/MusicLink";
import { SongArt } from "@/components/SongArt";
import { useTheme } from "@/providers/ThemeProvider";
import { formatDuration, timeAgo, tierTint } from "./useConsoleData";
import { CARD_SIZES, type CardSize } from "./useConsoleLayout";
import { MAX_PICKS_PER_LIVE } from "@platform/types";

export type QueueAction = "load" | "next" | "complete" | "skip" | "remove" | "block" | "priority" | "requeue" | "report" | "pick";

interface QueuePanelProps {
  isLive: boolean;
  data: HostQueueResponse | null;
  loading: boolean;
  error: string | null;
  busyKey: string | null;
  onAction: (action: QueueAction, entry: HostQueueEntry) => void;
  /** Boost a random free-line song to the host's free skip tier */
  onFreeSkip?: () => void;
  /** Whether a free skip tier is chosen in Settings */
  freeSkipReady?: boolean;
  onOpenFreeSkipSettings?: () => void;
  onClearHistory?: () => void;
  /** Move a waiting song within its tier (drag and drop, or the menu) */
  onReorder?: (entry: HostQueueEntry, intent: ReorderIntent, target?: HostQueueEntry) => void;
  /** How much each card shows; the host picks it */
  cardSize?: CardSize;
  onCardSizeChange?: (size: CardSize) => void;
  /** Shown when the host has dragged the column widths */
  onResetWidths?: () => void;
  /** Offline, showing the last live's queue and history: songs can be listened to, not loaded */
  offline?: boolean;
  /** Skip or remove several waiting songs at once */
  onBulk?: (action: "skip" | "remove", entries: HostQueueEntry[]) => void;
}

/** Quick views of Up next; the host's last pick is kept on this device */
type QueueChip = "all" | "paid" | "free" | "boosted" | "notes" | "links" | "uploads";
const CHIPS: { id: QueueChip; label: string; test: (e: HostQueueEntry) => boolean }[] = [
  { id: "all", label: "All", test: () => true },
  { id: "paid", label: "Paid", test: (e) => e.isPriority },
  { id: "free", label: "Free line", test: (e) => !e.isPriority },
  { id: "boosted", label: "Boosted", test: (e) => Boolean(e.boostedBy) },
  { id: "notes", label: "With a note", test: (e) => Boolean(e.artistNote) },
  { id: "links", label: "Links", test: (e) => Boolean(e.externalUrl) },
  { id: "uploads", label: "Uploads", test: (e) => !e.externalUrl },
];
const CHIP_KEY = "thequeue.console.queueChip";

export type ReorderIntent = "BEFORE" | "AFTER" | "TOP" | "BOTTOM";

const HISTORY_LABEL: Record<string, { text: string; className: string }> = {
  MOVED_TO_HISTORY: { text: "Played", className: "text-emerald-400" },
  COMPLETED: { text: "Played", className: "text-emerald-400" },
  SKIPPED: { text: "Skipped", className: "text-amber-400" },
  REMOVED: { text: "Removed", className: "text-rose-400" },
  REJECTED: { text: "Rejected", className: "text-rose-400" },
};

export function QueuePanel({
  isLive,
  data,
  loading,
  error,
  busyKey,
  onAction,
  onFreeSkip,
  freeSkipReady,
  onOpenFreeSkipSettings,
  onClearHistory,
  onReorder,
  cardSize = "small",
  onCardSizeChange,
  onResetWidths,
  offline = false,
  onBulk,
}: QueuePanelProps) {
  // Drag and drop: songs move within their own tier only
  const [dragId, setDragId] = React.useState<string | null>(null);
  const [dropAt, setDropAt] = React.useState<{ id: string; pos: "before" | "after" } | null>(null);
  const [tab, setTab] = React.useState<"queue" | "history">("queue");
  const [filter, setFilter] = React.useState("");
  const [chip, setChip] = React.useState<QueueChip>("all");
  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CHIP_KEY) as QueueChip | null;
      if (saved && CHIPS.some((c) => c.id === saved)) setChip(saved);
    } catch {
      /* storage unavailable */
    }
  }, []);
  const pickChip = (id: QueueChip) => {
    setChip(id);
    try {
      window.localStorage.setItem(CHIP_KEY, id);
    } catch {
      /* storage unavailable */
    }
  };
  // Tick the box by a song's number to pick several to send to history or remove
  const [picked, setPicked] = React.useState<Set<string>>(new Set());
  const togglePick = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const stopSelecting = () => setPicked(new Set());

  // The loaded song stays at the top of the queue (marked "Now playing")
  // until the next one is loaded; it then moves to history
  const waiting = React.useMemo(
    () => (data?.active ?? []).filter((e) => e.status !== "PLAYING"),
    [data],
  );
  const playing = React.useMemo(() => (data?.active ?? []).find((e) => e.status === "PLAYING") ?? null, [data]);
  const history = data?.history ?? [];
  const freeLineCount = waiting.filter((e) => !e.isPriority && e.status === "QUEUED").length;
  const source = tab === "queue" ? waiting : history;

  const q = filter.trim().toLowerCase();
  const chipTest = tab === "queue" ? CHIPS.find((c) => c.id === chip)!.test : () => true;
  const rows = source.filter(
    (e) =>
      chipTest(e) &&
      (!q ||
        [e.songName, e.artistName, e.submitterName, e.tierName]
          .filter(Boolean)
          .some((v) => String(v).toLowerCase().includes(q))),
  );
  // Rough wait before each waiting song: the lengths of the songs ahead of it
  const waitBefore = React.useMemo(() => {
    const m = new Map<string, number>();
    let t = 0;
    for (const e of waiting) {
      m.set(e.id, t);
      t += e.durationSeconds || 0;
    }
    return m;
  }, [waiting]);
  const groupCounts = React.useMemo(() => {
    const m = new Map<number, number>();
    for (const e of rows) m.set(e.priorityRank, (m.get(e.priorityRank) ?? 0) + 1);
    return m;
  }, [rows]);
  const pickedEntries = waiting.filter((e) => picked.has(e.id));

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
        <div className="ml-auto flex items-center gap-1 pb-1.5">
          {onResetWidths && (
            <button
              type="button"
              onClick={onResetWidths}
              title="Put the column widths back to normal"
              className="hidden lg:inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-semibold text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
            >
              <RotateCcw className="h-3 w-3" /> Widths
            </button>
          )}
          {onCardSizeChange && <CardSizePicker value={cardSize} onChange={onCardSizeChange} />}
        </div>
      </div>

      {/* Tab actions */}
      {isLive && tab === "queue" && onFreeSkip && (
        <div className="px-3 pt-3 -mb-1">
          {freeSkipReady ? (
            <button
              type="button"
              onClick={onFreeSkip}
              disabled={busyKey === "free-skip" || freeLineCount === 0}
              title={freeLineCount === 0 ? "No songs waiting on the free line" : "Move a random free-line song up for free"}
              className="w-full inline-flex items-center justify-center gap-2 h-9 rounded-lg bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-bold hover:bg-emerald-500/25 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {busyKey === "free-skip" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Shuffle className="h-3.5 w-3.5" />}
              Free skip
              <span className="font-normal text-emerald-400/80">
                · {freeLineCount} on free line
              </span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onOpenFreeSkipSettings}
              className="w-full inline-flex items-center justify-center gap-2 h-9 rounded-lg border border-dashed border-zinc-700 text-zinc-400 text-xs font-semibold hover:text-zinc-200 hover:border-zinc-500"
            >
              <Shuffle className="h-3.5 w-3.5" /> Set up Free skip
            </button>
          )}
        </div>
      )}
      {isLive && tab === "history" && onClearHistory && history.length > 0 && (
        <div className="px-3 pt-3 -mb-1 flex justify-end">
          <button
            type="button"
            onClick={onClearHistory}
            disabled={busyKey === "clear-history"}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold text-zinc-400 hover:text-rose-300 hover:bg-rose-500/10 disabled:opacity-40"
          >
            {busyKey === "clear-history" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            Clear history
          </button>
        </div>
      )}

      {/* Filter */}
      <div className="p-3">
        <label className="relative block">
          <span className="sr-only">Filter queue</span>
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-400" />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter by artist, title, tier…"
            className="w-full h-9 pl-9 pr-3 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-violet-500"
          />
        </label>
        {tab === "queue" && (isLive || waiting.length > 0) && (
          <div className="mt-2 flex items-center gap-1.5 flex-wrap" role="group" aria-label="Show">
            {CHIPS.map((c) => {
              const n = c.id === "all" ? waiting.length : waiting.filter(c.test).length;
              if (c.id !== "all" && n === 0 && chip !== c.id) return null;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={chip === c.id}
                  onClick={() => pickChip(c.id)}
                  className={`inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-[11px] font-semibold border ${
                    chip === c.id ? "border-violet-500 bg-violet-500/20 text-violet-100" : "border-zinc-700 text-zinc-300 hover:border-zinc-500"
                  }`}
                >
                  {c.label} <span className="tabular-nums text-zinc-400">{n}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* List */}
      <div className={`flex-1 min-h-0 overflow-y-auto px-3 pb-3 ${cardSize === "small" ? "space-y-1" : "space-y-1.5"}`}>
        {!isLive && !offline ? (
          <EmptyState
            icon={<Radio className="h-6 w-6" />}
            title="Queue opens when you go live"
            body="Songs still waiting and your history carry over to your next broadcast."
          />
        ) : loading ? (
          <div className="flex items-center justify-center py-16 text-zinc-400">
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
          {offline && (
            <p className="mb-2 rounded-lg border border-zinc-800 bg-zinc-900/60 px-3 py-2 text-xs text-zinc-400">
              <span className="font-semibold text-zinc-200">Offline.</span> These are from your last live. Press Listen to
              play any song here; songs still waiting carry over to your next live.
            </p>
          )}
          {tab === "queue" && playing && !q && (
            <NowPlayingRow
              entry={playing}
              size={cardSize}
              star={isLive ? <PickStar entry={playing} picksUsed={data?.picksUsed ?? 0} busyKey={busyKey} onAction={onAction} /> : null}
            />
          )}
          {rows.map((entry, index) =>
            tab === "queue" ? (
              <React.Fragment key={entry.id}>
              {(index === 0 || rows[index - 1].priorityRank !== entry.priorityRank) && (
                <div className="flex items-center gap-2 pt-2 pb-1 first:pt-0 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                  <span className="truncate">{entry.isPriority ? entry.tierName : "Free line"}</span>
                  <span className="font-semibold normal-case tracking-normal text-zinc-500">
                    {groupCounts.get(entry.priorityRank) ?? 0} song{(groupCounts.get(entry.priorityRank) ?? 0) === 1 ? "" : "s"}
                    {(waitBefore.get(entry.id) ?? 0) > 0 ? ` · starts in about ${formatDuration(waitBefore.get(entry.id))}` : " · up first"}
                  </span>
                  <span className="h-px flex-1 bg-zinc-800" />
                </div>
              )}
              <QueueRow
                key={entry.id}
                pick={
                  onBulk && isLive
                    ? { checked: picked.has(entry.id), onToggle: () => togglePick(entry.id) }
                    : undefined
                }
                entry={entry}
                offline={offline}
                ruleReason={data?.ruleNext?.entryId === entry.id ? data.ruleNext.reason : null}
                position={index + 1}
                size={cardSize}
                busyKey={busyKey}
                onAction={onAction}
                tierSiblings={rows.filter((e) => e.priorityRank === entry.priorityRank)}
                onReorder={onReorder}
                drag={
                  onReorder && !q
                    ? {
                        dragging: dragId === entry.id,
                        dropPos: dropAt?.id === entry.id ? dropAt.pos : null,
                        blocked:
                          dragId !== null &&
                          dragId !== entry.id &&
                          rows.find((e) => e.id === dragId)?.priorityRank !== entry.priorityRank,
                        onStart: () => setDragId(entry.id),
                        onEnd: () => {
                          setDragId(null);
                          setDropAt(null);
                        },
                        onOver: (pos) => {
                          const dragged = rows.find((e) => e.id === dragId);
                          if (!dragged || dragged.id === entry.id || dragged.priorityRank !== entry.priorityRank) {
                            setDropAt(null);
                            return false;
                          }
                          setDropAt((d) => (d?.id === entry.id && d.pos === pos ? d : { id: entry.id, pos }));
                          return true;
                        },
                        onDrop: () => {
                          const dragged = rows.find((e) => e.id === dragId);
                          const pos = dropAt?.id === entry.id ? dropAt.pos : null;
                          setDragId(null);
                          setDropAt(null);
                          if (dragged && pos && dragged.id !== entry.id && dragged.priorityRank === entry.priorityRank) {
                            onReorder(dragged, pos === "before" ? "BEFORE" : "AFTER", entry);
                          }
                        },
                      }
                    : undefined
                }
              />
              </React.Fragment>
            ) : (
              <HistoryRow
                key={entry.id}
                entry={entry}
                size={cardSize}
                isLive={isLive}
                offline={offline}
                busyKey={busyKey}
                onAction={onAction}
                star={isLive ? <PickStar entry={entry} picksUsed={data?.picksUsed ?? 0} busyKey={busyKey} onAction={onAction} /> : null}
              />
            ),
          )}
          </>
        )}
      </div>
      {pickedEntries.length > 0 && onBulk && isLive && (
        <div className="border-t border-zinc-800 bg-zinc-900/90 px-3 py-2 space-y-2">
          <div className="flex items-center gap-1">
          <span className="mr-1 text-xs font-semibold text-zinc-200 tabular-nums">{pickedEntries.length} selected</span>
          <button
            type="button"
            onClick={() => setPicked(new Set(rows.map((e) => e.id)))}
            className="h-8 px-2 rounded-md text-xs font-semibold text-zinc-300 hover:bg-zinc-800"
          >
            Select all
          </button>
          <button
            type="button"
            onClick={stopSelecting}
            className="h-8 px-2 rounded-md text-xs font-semibold text-zinc-400 hover:bg-zinc-800"
          >
            Clear
          </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            disabled={pickedEntries.length === 0}
            onClick={() => {
              onBulk("skip", pickedEntries);
              stopSelecting();
            }}
            className="inline-flex items-center justify-center gap-1 h-8 px-3 rounded-md bg-amber-500/15 border border-amber-500/40 text-xs font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-40"
          >
            <SkipForward className="h-3.5 w-3.5" /> Send to History
          </button>
          <button
            type="button"
            disabled={pickedEntries.length === 0}
            onClick={() => {
              onBulk("remove", pickedEntries);
              stopSelecting();
            }}
            className="inline-flex items-center justify-center gap-1 h-8 px-3 rounded-md bg-rose-500/15 border border-rose-500/40 text-xs font-bold text-rose-200 hover:bg-rose-500/25 disabled:opacity-40"
          >
            <Trash2 className="h-3.5 w-3.5" /> Remove
          </button>
          </div>
        </div>
      )}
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
          : "border-transparent text-zinc-400 hover:text-zinc-300"
      }`}
    >
      {children}
    </button>
  );
}

/** Small, Medium or Large song cards */
function CardSizePicker({ value, onChange }: { value: CardSize; onChange: (size: CardSize) => void }) {
  return (
    <div role="radiogroup" aria-label="Card size" className="inline-flex items-center rounded-md border border-zinc-800 bg-zinc-900 p-0.5">
      {CARD_SIZES.map((s) => (
        <button
          key={s.id}
          type="button"
          role="radio"
          aria-checked={value === s.id}
          aria-label={`${s.label} cards`}
          title={`${s.label} cards: ${s.hint}`}
          onClick={() => onChange(s.id)}
          className={`h-7 min-w-7 px-1.5 rounded text-[11px] font-bold transition-colors ${
            value === s.id ? "bg-violet-600 text-white" : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
          }`}
        >
          {s.label.slice(0, 1)}
        </button>
      ))}
    </div>
  );
}

function EmptyState({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="flex flex-col items-center text-center gap-2 py-14 px-4 text-zinc-400">
      {icon}
      <p className="text-sm font-semibold text-zinc-300">{title}</p>
      <p className="text-xs leading-relaxed max-w-[16rem]">{body}</p>
    </div>
  );
}

interface RowDrag {
  dragging: boolean;
  dropPos: "before" | "after" | null;
  /** Something from another tier is being dragged */
  blocked: boolean;
  onStart: () => void;
  onEnd: () => void;
  /** Returns whether a drop is allowed here */
  onOver: (pos: "before" | "after") => boolean;
  onDrop: () => void;
}

function QueueRow({
  entry,
  offline = false,
  ruleReason = null,
  position,
  busyKey,
  onAction,
  tierSiblings,
  onReorder,
  drag,
  size,
  pick,
}: {
  /** The tick box beside the number, for picking several songs */
  pick?: { checked: boolean; onToggle: () => void };
  entry: HostQueueEntry;
  offline?: boolean;
  /** Your queue rules play this one next */
  ruleReason?: "free-turn" | "no-repeat-artist" | null;
  position: number;
  size: CardSize;
  busyKey: string | null;
  onAction: (action: QueueAction, entry: HostQueueEntry) => void;
  tierSiblings: HostQueueEntry[];
  onReorder?: (entry: HostQueueEntry, intent: ReorderIntent, target?: HostQueueEntry) => void;
  drag?: RowDrag;
}) {
  const isNext = entry.status === "NEXT";
  const idx = tierSiblings.findIndex((e) => e.id === entry.id);
  const above = idx > 0 ? tierSiblings[idx - 1] : null;
  const below = idx >= 0 && idx < tierSiblings.length - 1 ? tierSiblings[idx + 1] : null;
  const moveItems: MenuItem[] =
    onReorder && tierSiblings.length > 1
      ? [
          ...(above
            ? [
                { label: "Move up", hint: "Within its tier", icon: <ChevronUp className="h-3.5 w-3.5" />, onSelect: () => onReorder(entry, "BEFORE", above) },
                { label: "Move to top of tier", icon: <ChevronsUp className="h-3.5 w-3.5" />, onSelect: () => onReorder(entry, "TOP") },
              ]
            : []),
          ...(below
            ? [
                { label: "Move down", hint: "Within its tier", icon: <ChevronDown className="h-3.5 w-3.5" />, onSelect: () => onReorder(entry, "AFTER", below) },
                { label: "Move to bottom of tier", icon: <ChevronsDown className="h-3.5 w-3.5" />, onSelect: () => onReorder(entry, "BOTTOM") },
              ]
            : []),
          { divider: true } as MenuItem,
        ]
      : [];

  const menuItems: MenuItem[] = [
    offline
      ? { label: "Listen", hint: "Play it here; you stay offline", icon: <Play className="h-3.5 w-3.5" />, onSelect: () => onAction("load", entry) }
      : { label: "Play now", hint: "Load into the player", icon: <Play className="h-3.5 w-3.5" />, onSelect: () => onAction("load", entry) },
    ...(!isNext && !offline
      ? [{ label: "Make next up", hint: "Play after the current song", icon: <ArrowUpToLine className="h-3.5 w-3.5" />, onSelect: () => onAction("next", entry) }]
      : []),
    ...moveItems,
    { label: "Change priority", hint: "Move to another tier", icon: <ArrowUpDown className="h-3.5 w-3.5" />, onSelect: () => onAction("priority", entry) },
    ...(!offline
      ? [{ label: "Mark played", hint: "Send to history as played", icon: <CheckCircle2 className="h-3.5 w-3.5" />, onSelect: () => onAction("complete", entry) }]
      : []),
    { label: "Send to History", hint: "Move it to history without playing. You can put it back", icon: <SkipForward className="h-3.5 w-3.5" />, onSelect: () => onAction("skip", entry) },
    { divider: true },
    { label: "Remove from queue", icon: <Trash2 className="h-3.5 w-3.5" />, danger: true, onSelect: () => onAction("remove", entry) },
    { label: `Block ${entry.submitterName}`, hint: "Stop them submitting to you", icon: <Ban className="h-3.5 w-3.5" />, danger: true, onSelect: () => onAction("block", entry) },
    { label: "Report song", hint: "Flag it for TheQueue's team", icon: <Flag className="h-3.5 w-3.5" />, danger: true, onSelect: () => onAction("report", entry) },
  ];
  const menu = (compact: boolean) => (
    <RowMenu
      busy={Boolean(busyKey?.endsWith(`:${entry.id}`))}
      compact={compact}
      label={`Actions for ${entry.songName}`}
      items={menuItems}
    />
  );

  const tint = entry.isPriority ? tierHex(entry.colorSlot) : null;
  return (
    <article
      draggable={Boolean(drag)}
      onDragStart={(e) => {
        if (!drag) return;
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", entry.id);
        drag.onStart();
      }}
      onDragEnd={() => drag?.onEnd()}
      onDragOver={(e) => {
        if (!drag) return;
        const r = e.currentTarget.getBoundingClientRect();
        const pos = e.clientY < r.top + r.height / 2 ? "before" : "after";
        if (drag.onOver(pos)) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
        } else {
          e.dataTransfer.dropEffect = "none";
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        drag?.onDrop();
      }}
      // Double-click a song to load it into the player straight away
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest("button, a, input")) return;
        window.getSelection()?.removeAllRanges();
        onAction("load", entry);
      }}
      title={size === "small" ? smallTitle(entry) : offline ? "Double-click to listen" : "Double-click to play now"}
      className={`group relative rounded-lg border ${CARD_PAD[size]} transition-[colors,opacity] cursor-pointer select-none ${
        drag?.dragging ? "opacity-40" : drag?.blocked ? "opacity-50" : ""
      } ${
        drag?.dropPos === "before"
          ? "glow-sm"
          : drag?.dropPos === "after"
            ? "glow-sm"
            : ""
      } ${
        tint
          ? `${isNext ? "ring-2 ring-violet-500/70" : ""} hover:brightness-110`
          : isNext
            ? "border-violet-500/60 bg-violet-500/10"
            : "border-zinc-800/80 bg-zinc-900/60 hover:border-zinc-700"
      }`}
      // Priority songs take their tier's color, so the queue reads at a glance
      style={
        tint
          ? {
              borderColor: `${tint}cc`,
              background: `linear-gradient(90deg, ${tint}4d 0%, ${tint}26 45%, ${tint}12 100%)`,
              boxShadow: `inset 4px 0 0 0 ${tint}`,
            }
          : undefined
      }
    >
      {size === "small" ? (
        // Small: one line of text per song so about 10 fit on screen
        <div className="flex items-center gap-2">
          {pick && <PickBox entry={entry} pick={pick} />}
          <PositionBadge position={position} isNext={isNext} small />
          {drag && (
            <GripVertical
              className="hidden lg:block -ml-1 h-3.5 w-3.5 shrink-0 text-zinc-400 group-hover:text-zinc-400 cursor-grab active:cursor-grabbing"
              aria-hidden
            />
          )}
          <QueueThumb entry={entry} size="h-8 w-8" />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1 min-w-0">
              <p className="text-[13px] font-semibold leading-tight text-zinc-100 truncate">{entry.songName}</p>
              {entry.explicitContent && <ExplicitMark />}
              <AiFlagBadge flag={entry.aiFlag} small />
              <SoundCheckBadge info={entry.soundCheck} small />
              <BadgeIcons entry={entry} />
            </div>
            <p className="text-[11px] leading-tight text-zinc-400 truncate">
              {entry.artistName}
              <span className="text-zinc-400"> · from {entry.submitterName}</span>
            </p>
          </div>
          <span className="text-[11px] font-mono text-zinc-400 tabular-nums shrink-0">
            {formatDuration(entry.durationSeconds)}
          </span>
          {menu(true)}
        </div>
      ) : (
        <>
          <div className="flex items-start gap-2.5">
            {pick && <PickBox entry={entry} pick={pick} className="mt-1.5" />}
            <PositionBadge position={position} isNext={isNext} />
            {drag && (
              <GripVertical
                className="hidden lg:block mt-1.5 -ml-1.5 h-4 w-4 shrink-0 text-zinc-400 group-hover:text-zinc-400 cursor-grab active:cursor-grabbing"
                aria-hidden
              />
            )}
            <QueueThumb entry={entry} size={size === "large" ? "h-12 w-12" : "h-10 w-10"} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5">
                <p className="text-sm font-semibold text-zinc-100 truncate">{entry.songName}</p>
                {entry.explicitContent && <ExplicitMark />}
                <AiFlagBadge flag={entry.aiFlag} />
                <SoundCheckBadge info={entry.soundCheck} />
              </div>
              <p className="text-xs text-zinc-400 truncate">
                {entry.artistName}
                <span className="text-zinc-400"> · from {entry.submitterName}</span>
              </p>
              {entry.artistNote && (
                <p className="mt-1 flex items-start gap-1 text-[11px] text-zinc-400 italic" title={entry.artistNote}>
                  <MessageSquareQuote className="h-3 w-3 mt-px shrink-0 not-italic text-violet-300" />
                  <span className={`${size === "large" ? "line-clamp-2" : "line-clamp-1"} break-all`}>{entry.artistNote}</span>
                </p>
              )}
              <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
                {isNext && (
                  <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-violet-600/30 text-violet-200">
                    NEXT UP
                  </span>
                )}
                {!isNext && ruleReason && (
                  <span
                    className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-teal-500/15 text-teal-200 border border-teal-500/40"
                    title={
                      ruleReason === "free-turn"
                        ? "Your rule gives the free line a turn after a run of paid songs"
                        : "Your rule skips the artist who just played"
                    }
                  >
                    {ruleReason === "free-turn" ? "NEXT: FREE LINE'S TURN" : "NEXT: NEW ARTIST"}
                  </span>
                )}
                <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded border ${tierTint(entry.colorSlot, entry.isPriority)}`}>
                  {entry.tierName || (entry.isPriority ? "Priority" : "Free Line")}
                </span>
                {entry.songChangedAt && (
                  <span
                    className="inline-flex items-center gap-1 text-[11px] font-semibold px-1.5 py-0.5 rounded border border-sky-600/40 bg-sky-500/10 text-sky-300"
                    title={changedTitle(entry.songChangedAt)}
                  >
                    <Repeat className="h-3 w-3 shrink-0" /> Changed by artist
                  </span>
                )}
                {entry.boostedBy && (
                  <span
                    className="inline-flex items-center gap-1 text-[11px] font-semibold px-1.5 py-0.5 rounded border border-fuchsia-500/40 bg-fuchsia-500/10 text-fuchsia-200 max-w-[14rem]"
                    title={boostTitle(entry.boostedBy)}
                  >
                    {entry.boostedBy.random ? <Dices className="h-3 w-3 shrink-0" /> : <Rocket className="h-3 w-3 shrink-0" />}
                    <span className="truncate">
                      {entry.boostedBy.random ? "Boosted at random by " : "Boosted by "}
                      {entry.boostedBy.byName}
                    </span>
                  </span>
                )}
                {entry.freeSkip && (
                  <span
                    className="inline-flex items-center gap-1 text-[11px] font-semibold px-1.5 py-0.5 rounded border border-sky-600/40 bg-sky-500/10 text-sky-300"
                    title="Moved up for free with Free skip"
                  >
                    <Gift className="h-3 w-3 shrink-0" /> Free skip
                  </span>
                )}
                {entry.hostGrant && (
                  <span
                    className="inline-flex items-center gap-1 text-[11px] font-semibold px-1.5 py-0.5 rounded border border-emerald-600/40 bg-emerald-500/10 text-emerald-300 max-w-[12rem]"
                    title={grantTitle(entry.hostGrant.note)}
                  >
                    <HandCoins className="h-3 w-3 shrink-0" />
                    <span className="truncate">{entry.hostGrant.note || "Paid outside"}</span>
                  </span>
                )}
                <TrackLinkChip url={entry.externalUrl} size="xs" />
                <ArtistLinkChip url={entry.spotifyUrl} artistName={entry.artistName} size="xs" />
              </div>
            </div>
            <div className="shrink-0 flex flex-col items-end gap-1.5">
              <span className="text-[11px] font-mono text-zinc-400 tabular-nums mt-0.5">
                {formatDuration(entry.durationSeconds)}
              </span>
              {size === "medium" && menu(true)}
            </div>
          </div>

          {size === "large" && (
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="text-[11px] text-zinc-400 hidden lg:inline">Double-click to play · drag to reorder</span>
              {menu(false)}
            </div>
          )}
        </>
      )}
    </article>
  );
}

/** Padding around a song card at each size */
const CARD_PAD: Record<CardSize, string> = { small: "px-2 py-1.5", medium: "p-2", large: "p-2.5" };

function PickBox({
  entry,
  pick,
  className = "",
}: {
  entry: HostQueueEntry;
  pick: { checked: boolean; onToggle: () => void };
  className?: string;
}) {
  return (
    <label
      className={`shrink-0 -m-1 p-1 flex items-center cursor-pointer ${className}`}
      // Keep a tick from starting a drag or opening the song
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <span className="sr-only">Select {entry.songName}</span>
      <input
        type="checkbox"
        checked={pick.checked}
        onChange={pick.onToggle}
        className="h-4 w-4 rounded border-zinc-600 bg-zinc-900 accent-violet-500 cursor-pointer"
      />
    </label>
  );
}

function PositionBadge({ position, isNext, small = false }: { position: number; isNext: boolean; small?: boolean }) {
  return (
    <span
      title={isNext ? "Next up" : undefined}
      className={`shrink-0 rounded-md flex items-center justify-center font-mono font-bold ${
        small ? "h-6 w-6 text-[11px]" : "mt-0.5 h-7 w-7 text-[11px]"
      } ${isNext ? "bg-violet-600 text-white" : "bg-zinc-800 text-zinc-400"}`}
    >
      {position}
    </span>
  );
}

function ExplicitMark() {
  return (
    <span className="shrink-0 text-[11px] font-bold px-1 rounded bg-zinc-700 text-zinc-200" title="Explicit">
      E
    </span>
  );
}

function changedTitle(at: string | Date) {
  return `The artist changed the song or artwork ${new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
}

function boostTitle(b: NonNullable<HostQueueEntry["boostedBy"]>) {
  return b.random
    ? `${b.byName} paid for a priority slot that picked this song at random from the free line`
    : `${b.byName} paid to move this song up (it isn't their song)`;
}

function grantTitle(note?: string | null) {
  return note ? `Paid outside TheQueue: ${note}` : "Paid outside TheQueue";
}

/** Hover text for a small card, since it leaves the tier and badges off */
function smallTitle(entry: HostQueueEntry) {
  const tier = entry.tierName || (entry.isPriority ? "Priority" : "Free Line");
  return [
    `${entry.songName} by ${entry.artistName}`,
    `${tier}${entry.status === "NEXT" ? " · Next up" : ""}`,
    entry.artistNote ? `Note: ${entry.artistNote}` : null,
    "Double-click to play now",
  ]
    .filter(Boolean)
    .join("\n");
}

/** The badges as small icons, for small cards */
function BadgeIcons({ entry }: { entry: HostQueueEntry }) {
  return (
    <>
      {entry.artistNote && (
        <span className="shrink-0 text-violet-300" title={`Artist note: ${entry.artistNote}`}>
          <MessageSquareQuote className="h-3 w-3" aria-label="Has an artist note" />
        </span>
      )}
      {entry.songChangedAt && (
        <span className="shrink-0 text-sky-300" title={changedTitle(entry.songChangedAt)}>
          <Repeat className="h-3 w-3" aria-label="Changed by artist" />
        </span>
      )}
      {entry.boostedBy && (
        <span className="shrink-0 text-fuchsia-300" title={boostTitle(entry.boostedBy)}>
          {entry.boostedBy.random ? (
            <Dices className="h-3 w-3" aria-label={`Boosted at random by ${entry.boostedBy.byName}`} />
          ) : (
            <Rocket className="h-3 w-3" aria-label={`Boosted by ${entry.boostedBy.byName}`} />
          )}
        </span>
      )}
      {entry.freeSkip && (
        <span className="shrink-0 text-sky-300" title="Moved up for free with Free skip">
          <Gift className="h-3 w-3" aria-label="Free skip" />
        </span>
      )}
      {entry.hostGrant && (
        <span className="shrink-0 text-emerald-300" title={grantTitle(entry.hostGrant.note)}>
          <HandCoins className="h-3 w-3" aria-label="Paid outside TheQueue" />
        </span>
      )}
    </>
  );
}

type MenuItem =
  | { divider: true }
  | { divider?: false; label: string; hint?: string; icon: React.ReactNode; danger?: boolean; onSelect: () => void };

/**
 * A row's actions as a dropdown of plain-text options. The menu is fixed to
 * the viewport so the scrolling queue never clips it.
 */
function RowMenu({
  items,
  busy,
  compact = false,
  label = "Actions",
}: {
  items: MenuItem[];
  busy: boolean;
  /** Just the arrow, for small cards */
  compact?: boolean;
  label?: string;
}) {
  const [open, setOpen] = React.useState(false);
  const [pos, setPos] = React.useState<{ top: number; right: number; up: boolean }>({ top: 0, right: 0, up: false });
  const buttonRef = React.useRef<HTMLButtonElement>(null);
  const menuRef = React.useRef<HTMLDivElement>(null);

  const place = React.useCallback(() => {
    const r = buttonRef.current?.getBoundingClientRect();
    if (!r) return;
    const up = window.innerHeight - r.bottom < 320;
    setPos({ top: up ? r.top - 4 : r.bottom + 4, right: window.innerWidth - r.right, up });
  }, []);

  React.useEffect(() => {
    if (!open) return;
    place();
    const close = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node) || buttonRef.current?.contains(e.target as Node)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    const onScroll = () => setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("touchstart", close);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onScroll);
    window.addEventListener("scroll", onScroll, true);
    menuRef.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("touchstart", close);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onScroll);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open, place]);

  const moveFocus = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const options = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? []);
    const i = options.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "ArrowDown" ? (i + 1) % options.length : (i - 1 + options.length) % options.length;
    options[next]?.focus();
  };

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={compact ? label : undefined}
        title={compact ? "Actions" : undefined}
        disabled={busy}
        onClick={() => setOpen((o) => !o)}
        className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-md text-[11px] font-semibold transition-colors disabled:opacity-50 ${
          compact ? "h-8 w-8 lg:h-7 lg:w-7" : "h-8 lg:h-7 pl-2.5 pr-2"
        } ${open ? "bg-violet-600 text-white" : "bg-zinc-800 text-zinc-200 hover:bg-zinc-700"}`}
      >
        {compact ? (
          busy ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
          )
        ) : (
          <>
            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
            Actions
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
          </>
        )}
      </button>
      {open && (
        <div
          ref={menuRef}
          role="menu"
          onKeyDown={moveFocus}
          style={{
            position: "fixed",
            right: pos.right,
            ...(pos.up ? { bottom: window.innerHeight - pos.top } : { top: pos.top }),
          }}
          className="z-50 w-60 rounded-xl border border-zinc-700 bg-zinc-900 p-1 shadow-2xl shadow-black/60"
        >
          {items.map((item, i) =>
            item.divider ? (
              <div key={`d${i}`} className="my-1 h-px bg-zinc-800" role="separator" />
            ) : (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
                className={`w-full flex items-start gap-2.5 rounded-lg px-2.5 py-2 text-left outline-none transition-colors ${
                  item.danger
                    ? "text-rose-300 hover:bg-rose-500/10 focus:bg-rose-500/10"
                    : "text-zinc-100 hover:bg-zinc-800 focus:bg-zinc-800"
                }`}
              >
                <span className={`mt-0.5 shrink-0 ${item.danger ? "text-rose-400" : "text-zinc-400"}`}>{item.icon}</span>
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold leading-tight truncate">{item.label}</span>
                  {item.hint && <span className="block text-[11px] text-zinc-400 leading-tight mt-0.5">{item.hint}</span>}
                </span>
              </button>
            ),
          )}
        </div>
      )}
    </>
  );
}

/** The song loaded in the player, pinned at the top of the queue. */
/** Star a song as one of the host's picks of the night (up to 3 per live) */
function PickStar({
  entry,
  picksUsed,
  busyKey,
  onAction,
}: {
  entry: HostQueueEntry;
  picksUsed: number;
  busyKey: string | null;
  onAction: (action: QueueAction, entry: HostQueueEntry) => void;
}) {
  const on = Boolean(entry.hostPick);
  const full = !on && picksUsed >= MAX_PICKS_PER_LIVE;
  const busy = busyKey === `pick:${entry.id}`;
  return (
    <button
      type="button"
      aria-pressed={on}
      disabled={busy || full}
      onClick={(e) => {
        e.stopPropagation();
        onAction("pick", entry);
      }}
      title={
        on
          ? "Pick of the night. Press to unstar."
          : full
            ? `You've used all ${MAX_PICKS_PER_LIVE} picks this live. Unstar one to pick this song.`
            : `Star as a pick of the night (${MAX_PICKS_PER_LIVE - picksUsed} left)`
      }
      aria-label={on ? `Unstar ${entry.songName} as a pick of the night` : `Star ${entry.songName} as a pick of the night`}
      className={`shrink-0 inline-flex items-center justify-center h-8 w-8 lg:h-7 lg:w-7 rounded-md transition-colors disabled:opacity-40 ${
        on ? "bg-amber-400/20 text-amber-300 hover:bg-amber-400/30" : "text-zinc-400 bg-zinc-800 hover:text-amber-300"
      }`}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Star className={`h-3.5 w-3.5 ${on ? "fill-current" : ""}`} />}
    </button>
  );
}

function NowPlayingRow({ entry, size, star }: { entry: HostQueueEntry; size: CardSize; star?: React.ReactNode }) {
  const tier = entry.tierName || (entry.isPriority ? "Priority" : "Free Line");
  if (size === "small") {
    return (
      <article
        className="qt-scan rounded-lg border border-violet-400/50 bg-gradient-to-r from-violet-600/20 to-violet-400/5 px-2 py-1.5 flex items-center gap-2 glow-sm"
        aria-label="Now playing"
        title={`Now playing · ${tier}`}
      >
        <span className="h-6 w-6 shrink-0 rounded-md bg-violet-600/30 text-violet-200 flex items-center justify-center">
          <AudioLines className="h-3.5 w-3.5" />
        </span>
        <QueueThumb entry={entry} size="h-8 w-8" />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold leading-tight text-zinc-100 truncate">{entry.songName}</p>
          <p className="text-[11px] leading-tight text-zinc-400 truncate">
            <span className="font-bold text-violet-200">Now playing</span> · {entry.artistName}
            <span className="text-zinc-400"> · from {entry.submitterName}</span>
          </p>
        </div>
        {star}
        <AiFlagBadge flag={entry.aiFlag} small />
        <SoundCheckBadge info={entry.soundCheck} small />
        <span className="text-[11px] font-mono text-zinc-400 tabular-nums shrink-0">
          {formatDuration(entry.durationSeconds)}
        </span>
      </article>
    );
  }
  return (
    <article className="qt-scan rounded-lg border border-violet-400/50 bg-gradient-to-r from-violet-600/20 to-violet-400/5 p-2.5 flex items-start gap-2.5 glow-sm" aria-label="Now playing">
      <span className="mt-0.5 h-7 w-7 shrink-0 rounded-md bg-violet-600/30 text-violet-200 flex items-center justify-center">
        <AudioLines className="h-4 w-4" />
      </span>
      <QueueThumb entry={entry} size={size === "large" ? "h-12 w-12" : "h-10 w-10"} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-zinc-100 truncate">{entry.songName}</p>
        <p className="text-xs text-zinc-400 truncate">
          {entry.artistName}
          <span className="text-zinc-400"> · from {entry.submitterName}</span>
        </p>
        <div className="mt-1.5 flex items-center gap-1.5 flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-1.5 py-0.5 rounded bg-gradient-to-r from-violet-600 to-violet-400 text-white">
            NOW PLAYING
            <span className="qt-bars !h-2.5" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          </span>
          <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded border ${tierTint(entry.colorSlot, entry.isPriority)}`}>
            {tier}
          </span>
          <AiFlagBadge flag={entry.aiFlag} />
          <SoundCheckBadge info={entry.soundCheck} />
        </div>
      </div>
      <span className="text-[11px] font-mono text-zinc-400 tabular-nums shrink-0 mt-0.5">
        {formatDuration(entry.durationSeconds)}
      </span>
    </article>
  );
}

const REQUEUEABLE = ["MOVED_TO_HISTORY", "COMPLETED", "SKIPPED", "REMOVED"];

function HistoryRow({
  entry,
  size,
  isLive,
  offline = false,
  busyKey,
  onAction,
  star,
}: {
  entry: HostQueueEntry;
  size: CardSize;
  isLive: boolean;
  offline?: boolean;
  star?: React.ReactNode;
  busyKey: string | null;
  onAction: (action: QueueAction, entry: HostQueueEntry) => void;
}) {
  const label = HISTORY_LABEL[entry.status] ?? { text: entry.status, className: "text-zinc-400" };
  const canRequeue = isLive && REQUEUEABLE.includes(entry.status);
  const listen = offline ? (
    <button
      type="button"
      onClick={() => onAction("load", entry)}
      aria-label={`Listen to ${entry.songName}`}
      title="Listen"
      className="shrink-0 inline-flex items-center justify-center h-8 w-8 lg:h-7 lg:w-7 rounded-md text-zinc-200 bg-zinc-800 hover:bg-violet-600 hover:text-white transition-colors"
    >
      <Play className="h-3.5 w-3.5" />
    </button>
  ) : null;
  const busy = busyKey === `requeue:${entry.id}`;
  if (size === "small") {
    return (
      <article className="rounded-lg border border-zinc-800/80 bg-zinc-900/40 px-2 py-1.5 flex items-center gap-2">
        <QueueThumb entry={entry} size="h-8 w-8" />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium leading-tight text-zinc-200 truncate">{entry.songName}</p>
          <p className="text-[11px] leading-tight text-zinc-400 truncate">
            <span className={`font-semibold ${label.className}`}>{label.text}</span> {timeAgo(entry.endedAt)} · {entry.artistName} · from{" "}
            {entry.submitterName}
          </p>
        </div>
        {star}
        <AiFlagBadge flag={entry.aiFlag} small />
        <SoundCheckBadge info={entry.soundCheck} small />
        {listen}
        {canRequeue && (
          <button
            type="button"
            onClick={() => onAction("requeue", entry)}
            disabled={busy}
            aria-label={`Put ${entry.songName} back in the queue`}
            title="Back to queue"
            className="shrink-0 inline-flex items-center justify-center h-8 w-8 lg:h-7 lg:w-7 rounded-md text-zinc-200 bg-zinc-800 hover:bg-violet-600 hover:text-white transition-colors disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Undo2 className="h-3.5 w-3.5" />}
          </button>
        )}
      </article>
    );
  }
  return (
    <article className="rounded-lg border border-zinc-800/80 bg-zinc-900/40 p-2.5 flex items-start gap-2.5">
      <QueueThumb entry={entry} size={size === "large" ? "h-12 w-12" : "h-9 w-9"} />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-zinc-200 truncate">{entry.songName}</p>
        <p className="text-xs text-zinc-400 truncate">
          {entry.artistName} · from {entry.submitterName}
        </p>
        <div className="mt-1 flex items-center gap-1.5 flex-wrap">
          <AiFlagBadge flag={entry.aiFlag} />
          <SoundCheckBadge info={entry.soundCheck} />
          <TrackLinkChip url={entry.externalUrl} size="xs" />
          <ArtistLinkChip url={entry.spotifyUrl} artistName={entry.artistName} size="xs" />
        </div>
      </div>
      {listen}
      {star}
      <div className="text-right shrink-0">
        <p className={`text-[11px] font-semibold ${label.className}`}>{label.text}</p>
        <p className="text-[11px] text-zinc-400">{timeAgo(entry.endedAt)}</p>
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

/** Small square of the song's artwork (or the site's default art) on queue cards */
function QueueThumb({ entry, size = "h-10 w-10" }: { entry: HostQueueEntry; size?: string }) {
  const { defaultArtworkUrl } = useTheme();
  return (
    <span className={`${size} shrink-0 overflow-hidden rounded-md border border-zinc-800 bg-zinc-800`}>
      <SongArt
        sources={[entry.artworkUrl, defaultArtworkUrl]}
        className="h-full w-full object-cover"
        fallback={
          <span className="flex h-full w-full items-center justify-center text-zinc-400">
            <Music className="h-4 w-4" aria-hidden />
          </span>
        }
      />
    </span>
  );
}
