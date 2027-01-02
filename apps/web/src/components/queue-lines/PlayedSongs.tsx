"use client";

import * as React from "react";
import type { PublicLine, StationPlayedResponse } from "@platform/types";
import { Sparkles } from "lucide-react";
import { api } from "@/lib/api";
import { useShared, SHARED_KEYS } from "@/lib/shared-data";
import { useViewerTimeZone } from "@/lib/viewer-time-zone";
import { PICKS_EVENT } from "@/hooks/useLiveSocket";
import { lineColors, NEUTRAL_LINE } from "./lines";
import { prefersCalm } from "./useLineMotion";
import "./queue-lines.css";

/** Songs shown before "Show all" */
const FIRST_SONGS = 6;
const REFRESH_MS = 60_000;

/** "Just now", "12 min ago", then the time it played */
export function playedWhen(iso: string, live: boolean, timeZone: string, now = Date.now()): string {
  const at = new Date(iso);
  const minutes = Math.floor((now - at.getTime()) / 60_000);
  if (live && minutes < 1) return "Just now";
  if (live && minutes < 60) return `${minutes} min ago`;
  return at.toLocaleTimeString(undefined, { timeZone, hour: "numeric", minute: "2-digit" });
}

function playedDay(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleDateString(undefined, { timeZone, weekday: "long", month: "long", day: "numeric" });
}

/**
 * The songs that already went through the player, as one trail leaving it:
 * newest on top, each stop in the color of the line its song came from. While
 * the host is offline it holds the songs of their last live.
 */
export function PlayedSongs({
  hostname,
  hostName,
  lines,
  refreshKey,
  mine,
}: {
  hostname: string;
  hostName: string;
  /** The live's lines as the map draws them, so the colors match */
  lines?: PublicLine[];
  /** Changes when another song goes on, which is when a song joins this list */
  refreshKey: string;
  /** The viewer's own songs, by queue entry */
  mine?: Set<string>;
}) {
  const { data, reload } = useShared<StationPlayedResponse>(SHARED_KEYS.played(hostname), () => api.stations.getPlayed(hostname), {
    pollMs: REFRESH_MS,
  });
  const [timeZone] = useViewerTimeZone();
  const [showAll, setShowAll] = React.useState(false);
  const listRef = React.useRef<HTMLOListElement>(null);

  const firstKey = React.useRef(refreshKey);
  React.useEffect(() => {
    if (firstKey.current === refreshKey) return;
    firstKey.current = refreshKey;
    void reload();
  }, [refreshKey, reload]);
  React.useEffect(() => {
    const onPicks = () => void reload();
    window.addEventListener(PICKS_EVENT, onPicks);
    return () => window.removeEventListener(PICKS_EVENT, onPicks);
  }, [reload]);

  // A song that just finished rolls in on top and pushes the others down
  const newest = data?.songs[0]?.id ?? null;
  const count = data?.songs.length ?? 0;
  const before = React.useRef<{ newest: string | null; count: number } | null>(null);
  React.useLayoutEffect(() => {
    const was = before.current;
    before.current = { newest, count };
    const list = listRef.current;
    const first = list?.firstElementChild as HTMLElement | null;
    if (!was || !list || !first || !newest || was.newest === newest || count < was.count || prefersCalm()) return;
    const ease = "cubic-bezier(0.2, 0.9, 0.25, 1)";
    list.animate([{ transform: `translate3d(0, -${first.offsetHeight}px, 0)` }, { transform: "none" }], { duration: 560, easing: ease });
    first.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 560, easing: ease });
  }, [newest, count]);

  if (!data || data.songs.length === 0) return null;

  const named = lines?.length ? lines : data.lines;
  const colors = new Map([...lineColors(data.lines), ...lineColors(named)]);
  const names = new Map(data.lines.map((l) => [l.id, l.name]));
  const colorOf = (lineId: string | null) => colors.get(lineId ?? "") ?? NEUTRAL_LINE;
  const shown = showAll ? data.songs : data.songs.slice(0, FIRST_SONGS);

  return (
    <section className="qt-played overflow-hidden rounded-3xl border glass px-4 py-5 sm:px-7 sm:py-6" aria-label="Songs already played">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="font-display text-xl font-bold text-zinc-50">{data.live ? "Already played" : "Played last time"}</h2>
        <p className="text-sm tabular-nums text-zinc-400">
          {data.total} {data.total === 1 ? "song" : "songs"}
          {!data.live && ` on ${playedDay(data.startedAt ?? data.songs[0]!.playedAt, timeZone)}`}
        </p>
      </div>

      <ol ref={listRef} className="mt-4">
        {shown.map((song, i) => {
          const next = shown[i + 1];
          const lineName = song.lineId ? names.get(song.lineId) : undefined;
          return (
            <li
              key={song.id}
              className="qt-played-stop"
              style={{ "--line": colorOf(song.lineId), "--next": next ? colorOf(next.lineId) : "transparent" } as React.CSSProperties}
            >
              <span className={`qt-played-dot ${song.picked ? "is-picked" : ""}`} aria-hidden="true">
                {song.picked && <Sparkles className="h-4 w-4" />}
              </span>
              <div className="min-w-0 flex-1">
                <p className="break-words text-[15px] font-semibold leading-snug text-zinc-50 line-clamp-2">
                  {song.songName ?? song.artistName}
                </p>
                {song.songName && song.artistName && <p className="truncate text-sm text-zinc-400">{song.artistName}</p>}
                {(mine?.has(song.id) || song.picked || lineName) && (
                  <p className="mt-0.5 flex flex-wrap gap-x-3 text-[13px] text-zinc-400">
                    {mine?.has(song.id) && <span className="font-bold text-zinc-50">Your song</span>}
                    {song.picked && <span className="font-semibold text-amber-200">{hostName}&apos;s pick</span>}
                    {lineName && <span>{lineName}</span>}
                  </p>
                )}
              </div>
              <time dateTime={song.playedAt} className="shrink-0 pt-0.5 text-[13px] tabular-nums text-zinc-400">
                {playedWhen(song.playedAt, data.live, timeZone)}
              </time>
            </li>
          );
        })}
      </ol>

      {data.songs.length > FIRST_SONGS && (
        <button
          type="button"
          aria-expanded={showAll}
          onClick={() => setShowAll((v) => !v)}
          className="qt-press mt-2 inline-flex h-11 items-center rounded-full border border-white/15 bg-white/5 px-5 text-sm font-semibold text-zinc-100 hover:bg-white/10"
        >
          {showAll ? "Show fewer" : data.total > data.songs.length ? `Show the last ${data.songs.length}` : `Show all ${data.total} songs`}
        </button>
      )}
    </section>
  );
}
