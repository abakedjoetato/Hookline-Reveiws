"use client";

import * as React from "react";
import type { LiveActivityItem, LiveActivityResponse } from "@platform/types";
import {
  ArrowUpCircle,
  CheckCircle2,
  CircleDollarSign,
  ListPlus,
  Loader2,
  Pencil,
  Play,
  RotateCcw,
  Shuffle,
  SkipForward,
  Trash2,
} from "lucide-react";
import { timeAgo } from "./useConsoleData";

type Filter = "all" | "in" | "played" | "mods";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "in", label: "Songs in" },
  { key: "played", label: "Played" },
  { key: "mods", label: "Moderators" },
];

const IN_TYPES = new Set(["SUBMIT", "TIER_UPGRADE", "SONG_CHANGED", "REQUEUED", "PASSED_IN"]);
const PLAYED_TYPES = new Set(["PLAY", "PLAYED", "SKIP"]);

function look(type: string): { icon: React.ElementType; tone: string } {
  switch (type) {
    case "SUBMIT":
      return { icon: ListPlus, tone: "text-sky-300" };
    case "TIER_UPGRADE":
    case "TIER_CHANGED":
      return { icon: CircleDollarSign, tone: "text-amber-300" };
    case "SONG_CHANGED":
      return { icon: Pencil, tone: "text-zinc-300" };
    case "PLAY":
      return { icon: Play, tone: "text-emerald-300" };
    case "PLAYED":
      return { icon: CheckCircle2, tone: "text-emerald-300" };
    case "SKIP":
      return { icon: SkipForward, tone: "text-amber-300" };
    case "REMOVE":
    case "ADMIN_REMOVE":
      return { icon: Trash2, tone: "text-rose-300" };
    case "MAKE_NEXT":
      return { icon: ArrowUpCircle, tone: "text-violet-300" };
    case "BACK_TO_QUEUE":
    case "REQUEUED":
      return { icon: RotateCcw, tone: "text-zinc-300" };
    default:
      return { icon: Shuffle, tone: "text-zinc-300" };
  }
}

/** One plain sentence for each thing that happened */
export function activityText(item: LiveActivityItem) {
  const song = `“${item.songName}”`;
  const who = item.submitterName || "Someone";
  switch (item.type) {
    case "SUBMIT":
      return `${who} sent ${song}`;
    case "TIER_UPGRADE":
      return `${who} paid to move ${song} up`;
    case "SONG_CHANGED":
      return `${who} changed ${song}`;
    case "PLAY":
      return `${song} started playing`;
    case "PLAYED":
      return `${song} was played`;
    case "SKIP":
      return `${song} was skipped`;
    case "REMOVE":
      return `${song} was removed`;
    case "ADMIN_REMOVE":
      return `TheQueue's team removed ${song}`;
    case "MAKE_NEXT":
      return `${song} was moved up next`;
    case "BACK_TO_QUEUE":
      return `${song} went back to the queue`;
    case "REQUEUED":
      return `${song} was put back in the queue`;
    case "TIER_CHANGED":
      return `${song} was moved to another line`;
    case "REORDERED":
      return `${song} was moved in the queue`;
    case "PASSED_IN":
      return `${song} was passed to you by another host`;
    case "PASSED_OUT":
      return `${song} was passed to another host`;
    default:
      return `${song} changed`;
  }
}

/** "by you", "by Sam (moderator)"; artists' and TheQueue's own steps need no tag */
function byline(item: LiveActivityItem, viewer: "host" | "moderator") {
  if (item.actor === "moderator") return `by ${item.actorName ?? "a moderator"} (moderator)`;
  if (item.actor === "host" && !IN_TYPES.has(item.type)) return viewer === "host" ? "by you" : "by the host";
  return null;
}

/**
 * What happened in a live, newest first: songs sent, paid, played, skipped,
 * removed, and who did it. Used in the host's right rail and on the
 * moderators' page as their action log.
 */
export function ActivityFeed({
  load,
  refreshKey,
  viewer,
  emptyText = "Nothing has happened in this live yet.",
}: {
  load: (before?: number) => Promise<LiveActivityResponse>;
  refreshKey: unknown;
  viewer: "host" | "moderator";
  emptyText?: string;
}) {
  const [items, setItems] = React.useState<LiveActivityItem[] | null>(null);
  const [hasMore, setHasMore] = React.useState(false);
  const [older, setOlder] = React.useState(false);
  const [filter, setFilter] = React.useState<Filter>("all");
  const [error, setError] = React.useState(false);
  const loadRef = React.useRef(load);
  loadRef.current = load;
  const loadedOnce = React.useRef(false);

  React.useEffect(() => {
    let alive = true;
    loadRef
      .current()
      .then((r) => {
        if (!alive) return;
        setError(false);
        // Keep older pages the host already loaded; replace the newest part
        setItems((prev) => {
          if (!prev) return r.items;
          const newest = new Set(r.items.map((i) => i.sequence));
          const oldest = r.items.length ? r.items[r.items.length - 1]!.sequence : Infinity;
          return [...r.items, ...prev.filter((p) => !newest.has(p.sequence) && p.sequence < oldest)];
        });
        if (!loadedOnce.current) setHasMore(r.hasMore);
        loadedOnce.current = true;
      })
      .catch(() => alive && setError(true));
    return () => {
      alive = false;
    };
  }, [refreshKey]);

  const loadOlder = async () => {
    if (!items?.length) return;
    setOlder(true);
    try {
      const r = await loadRef.current(items[items.length - 1]!.sequence);
      setItems([...items, ...r.items]);
      setHasMore(r.hasMore);
    } catch {
      setError(true);
    } finally {
      setOlder(false);
    }
  };

  const shown = (items ?? []).filter((i) =>
    filter === "all"
      ? true
      : filter === "in"
        ? IN_TYPES.has(i.type)
        : filter === "played"
          ? PLAYED_TYPES.has(i.type)
          : i.actor === "moderator",
  );

  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap gap-1.5 px-3 py-2.5 border-b border-zinc-800/70" role="group" aria-label="Show">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={filter === f.key}
            onClick={() => setFilter(f.key)}
            className={`h-7 px-2.5 rounded-full text-[11px] font-semibold border ${
              filter === f.key
                ? "border-violet-500 bg-violet-500/15 text-violet-100"
                : "border-zinc-800 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>
      {items === null && !error ? (
        <div className="flex justify-center py-8">
          <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
        </div>
      ) : error && !items?.length ? (
        <p className="px-4 py-6 text-xs text-zinc-400">Couldn't load the activity. It tries again when the queue changes.</p>
      ) : shown.length === 0 ? (
        <p className="px-4 py-6 text-xs text-zinc-400">{filter === "all" ? emptyText : "Nothing of this kind yet."}</p>
      ) : (
        <ul className="divide-y divide-zinc-800/60" aria-live="polite">
          {shown.map((item) => {
            const { icon: Icon, tone } = look(item.type);
            const by = byline(item, viewer);
            return (
              <li key={item.sequence} className="flex gap-2.5 px-4 py-2.5">
                <Icon className={`h-4 w-4 mt-0.5 shrink-0 ${tone}`} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-zinc-200 break-words">{activityText(item)}</p>
                  <p className="text-[11px] text-zinc-400">
                    {timeAgo(item.at)}
                    {by ? ` · ${by}` : ""}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {hasMore && items && items.length > 0 && (
        <button
          type="button"
          onClick={loadOlder}
          disabled={older}
          className="m-3 h-8 rounded-lg border border-zinc-800 text-xs font-semibold text-zinc-300 hover:bg-zinc-900 disabled:opacity-50"
        >
          {older ? "Loading…" : "Show older"}
        </button>
      )}
    </div>
  );
}
