"use client";

import * as React from "react";
import { PublicQueueEntry } from "@platform/types";
import { Clock, EyeOff, Flag, ListMusic, Music, Rocket, Tv } from "lucide-react";
import { BoostDialog } from "./BoostDialog";
import { ReportDialog } from "@/components/ReportDialog";
import { ArtistLinkChip } from "@/components/MusicLink";

export { SpotifyIcon } from "@/components/MusicLink";

interface PublicQueueViewProps {
  entries: PublicQueueEntry[];
  currentTrack: {
    songName: string;
    artistName: string;
    durationSeconds: number;
    spotifyUrl?: string | null;
  } | null;
  /** Where listeners actually hear the music (the host's stream). */
  streamUrl?: string | null;
  platformLabel?: string;
  /** The host chose to keep the queue private. */
  hidden?: boolean;
  /** Highlights the viewer's own submissions, when known. */
  highlightIds?: Set<string>;
  /** Buttons for the viewer's own songs (change, upgrade) */
  ownActions?: (queueEntryId: string) => React.ReactNode;
}

function formatDuration(seconds: number) {
  if (!seconds || seconds <= 0) return "--:--";
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

function tierClass(colorSlot: string, isPriority: boolean) {
  if (!isPriority) return "bg-zinc-800 text-zinc-300 border-zinc-700";
  switch (colorSlot) {
    case "TIER_COLOR_2":
      return "bg-amber-500/15 text-amber-200 border-amber-500/40";
    case "TIER_COLOR_3":
      return "bg-emerald-500/15 text-emerald-200 border-emerald-500/40";
    case "TIER_COLOR_4":
      return "bg-rose-500/15 text-rose-200 border-rose-500/40";
    default:
      return "bg-violet-500/15 text-violet-200 border-violet-500/40";
  }
}

/**
 * The live queue as listeners see it. The music itself plays on the host's
 * stream, not on this site, so this view always points there.
 */
export const PublicQueueView: React.FC<PublicQueueViewProps> = ({
  entries,
  currentTrack,
  streamUrl,
  platformLabel = "the stream",
  hidden,
  highlightIds,
  ownActions,
}) => {
  const [boosting, setBoosting] = React.useState<PublicQueueEntry | null>(null);
  const [reporting, setReporting] = React.useState<PublicQueueEntry | null>(null);
  const waiting = entries.filter((e) => e.status !== "PLAYING");
  const playingEntry = entries.find((e) => e.status === "PLAYING");
  const nowPlaying = currentTrack ?? (playingEntry
    ? {
        songName: playingEntry.songName,
        artistName: playingEntry.artistName,
        durationSeconds: playingEntry.durationSeconds,
        spotifyUrl: playingEntry.spotifyUrl,
      }
    : null);

  return (
    <section className="rounded-2xl border glass overflow-hidden" aria-label="Live queue">
      {/* Now playing on the stream */}
      <div
        className={`relative p-4 sm:p-5 border-b border-white/10 bg-gradient-to-r from-violet-600/20 to-violet-400/5 ${
          nowPlaying ? "qt-scan" : ""
        }`}
      >
        <p className="text-[11px] font-bold uppercase tracking-wider text-violet-200 flex items-center gap-2">
          <span className="h-1.5 w-1.5 rounded-full bg-red-500 animate-pulse glow-live" />
          Now playing on {platformLabel}
          {nowPlaying && (
            <span className="qt-bars text-violet-300" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </span>
          )}
        </p>
        {nowPlaying ? (
          <div className="mt-1.5 flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="font-display text-xl font-bold text-zinc-50 truncate text-glow">
                {nowPlaying.songName}
              </p>
              <div className="flex items-center gap-2 mt-0.5">
                <p className="text-sm text-zinc-300 truncate">{nowPlaying.artistName}</p>
                <ArtistLinkChip url={nowPlaying.spotifyUrl} artistName={nowPlaying.artistName} size="xs" />
              </div>
            </div>
            {streamUrl && (
              <a
                href={streamUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="shrink-0 inline-flex items-center gap-1.5 h-9 px-3 rounded-lg bg-zinc-50 text-zinc-950 text-xs font-bold shadow-[0_0_18px_-4px_rgb(255_255_255/0.6)] hover:bg-white transition-shadow hover:glow-sm"
              >
                <Tv className="h-3.5 w-3.5" /> Listen live
              </a>
            )}
          </div>
        ) : (
          <p className="mt-1.5 text-sm text-zinc-400">
            Nothing yet. The host picks the next track from the queue below.
          </p>
        )}
      </div>

      {/* Up next */}
      <div className="px-4 sm:px-5 pt-4 pb-2 flex items-center justify-between">
        <h3 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
          <ListMusic className="h-4 w-4 text-violet-400" />
          Up next
          <span className="text-zinc-500 font-medium tabular-nums">({hidden ? "–" : waiting.length})</span>
        </h3>
        <span className="text-[11px] text-zinc-500">Updates automatically</span>
      </div>

      {hidden ? (
        <div className="px-5 py-10 text-center space-y-2">
          <EyeOff className="h-6 w-6 text-zinc-500 mx-auto" />
          <p className="text-sm text-zinc-300 font-semibold">The host keeps this queue private</p>
          <p className="text-xs text-zinc-500">You can still submit a track. Watch the stream to hear when it plays.</p>
        </div>
      ) : waiting.length === 0 ? (
        <div className="px-5 py-10 text-center space-y-2">
          <Music className="h-6 w-6 text-zinc-500 mx-auto" />
          <p className="text-sm text-zinc-300 font-semibold">The queue is empty</p>
          <p className="text-xs text-zinc-500">Submit a track and it'll show up here.</p>
        </div>
      ) : (
        <ol className="px-2 sm:px-3 pb-3 space-y-1">
          {waiting.map((entry, index) => {
            const mine = highlightIds?.has(entry.id);
            return (
              <li
                key={entry.id}
                style={{ "--i": index } as React.CSSProperties}
                className={`qt-rise-in flex items-center gap-3 rounded-lg px-2.5 py-2 transition-colors hover:bg-white/[0.03] ${
                  mine
                    ? "bg-violet-500/15 ring-1 ring-violet-400/50 glow-sm"
                    : entry.status === "NEXT"
                      ? "bg-violet-400/[0.06] ring-1 ring-violet-400/20"
                      : ""
                }`}
              >
                <span className="w-6 text-center text-xs font-mono font-bold text-zinc-500 tabular-nums">{index + 1}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-semibold text-zinc-100 truncate">
                    {entry.songName}
                    {mine && <span className="ml-2 text-[11px] font-bold text-violet-300 uppercase">Yours</span>}
                  </p>
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs text-zinc-400 truncate">{entry.artistName}</p>
                    <ArtistLinkChip url={entry.spotifyUrl} artistName={entry.artistName} size="xs" />
                  </div>
                </div>
                {entry.status === "NEXT" && (
                  <span className="text-[11px] font-bold px-1.5 py-0.5 rounded bg-violet-600/30 text-violet-200">NEXT</span>
                )}
                {entry.tierName && (
                  <span className={`hidden sm:inline text-[11px] font-semibold px-1.5 py-0.5 rounded border ${tierClass(entry.colorSlot, entry.isPriority)}`}>
                    {entry.tierName}
                  </span>
                )}
                <span className="text-[11px] font-mono text-zinc-500 tabular-nums flex items-center gap-1">
                  <Clock className="h-3 w-3" />
                  {formatDuration(entry.durationSeconds)}
                </span>
                {mine && ownActions?.(entry.id)}
                {!mine && (
                  <button
                    type="button"
                    onClick={() => setBoosting(entry)}
                    title="Pay to move this song up"
                    aria-label={`Boost ${entry.songName}`}
                    className="shrink-0 h-7 px-2 inline-flex items-center gap-1 rounded-md text-[11px] font-semibold text-fuchsia-300 hover:bg-fuchsia-500/10"
                  >
                    <Rocket className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Boost</span>
                  </button>
                )}
                {!mine && (
                  <button
                    type="button"
                    onClick={() => setReporting(entry)}
                    title="Report this song"
                    aria-label={`Report ${entry.songName}`}
                    className="shrink-0 h-7 w-7 inline-flex items-center justify-center rounded-md text-zinc-500 hover:text-rose-300 hover:bg-rose-500/10"
                  >
                    <Flag className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            );
          })}
        </ol>
      )}
      <BoostDialog
        entry={boosting}
        onClose={() => setBoosting(null)}
        // Songs a multi-song tier's other slots can lift: waiting, and not yours
        others={waiting.filter((e) => !highlightIds?.has(e.id) && e.id !== boosting?.id)}
      />
      <ReportDialog
        open={Boolean(reporting)}
        onClose={() => setReporting(null)}
        targetType="SONG"
        targetId={reporting?.id ?? ""}
        targetLabel={reporting ? `${reporting.songName} by ${reporting.artistName}` : ""}
      />
    </section>
  );
};
