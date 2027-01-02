"use client";

import * as React from "react";
import type { PublicLine, PublicQueueEntry } from "@platform/types";
import { Clock, EyeOff, Flag, Music, Rocket, Tv } from "lucide-react";
import { BoostDialog } from "./BoostDialog";
import { ReportDialog } from "@/components/ReportDialog";
import { ArtistLinkChip } from "@/components/MusicLink";
import { LineKey } from "@/components/queue-lines/LineKey";
import { buildTracks, waitingByLine, type Track } from "@/components/queue-lines/lines";
import { useLineMotion, useOnScreen } from "@/components/queue-lines/useLineMotion";
import "@/components/queue-lines/queue-lines.css";

export { SpotifyIcon } from "@/components/MusicLink";

interface PublicQueueViewProps {
  entries: PublicQueueEntry[];
  /** The host's own lines in this live; the map draws exactly one track for each */
  lines?: PublicLine[];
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

const NO_LINES: PublicLine[] = [];
/** Songs shown before "Show all" */
const FIRST_SONGS = 20;
/** Tracks with a moving light, so a host with many lines stays smooth on a phone */
const MAX_RUNNING = 6;

function formatDuration(seconds: number) {
  if (!seconds || seconds <= 0) return "--:--";
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

const cssVars = (vars: Record<string, string | number>) => vars as React.CSSProperties;

/**
 * The live queue as listeners see it: a map with one track for each line the
 * host has, all running into the player. The music itself plays on the host's
 * stream, not on this site, so this view always points there.
 */
export const PublicQueueView: React.FC<PublicQueueViewProps> = ({
  entries,
  lines = NO_LINES,
  currentTrack,
  streamUrl,
  platformLabel = "the stream",
  hidden,
  highlightIds,
  ownActions,
}) => {
  const [boosting, setBoosting] = React.useState<PublicQueueEntry | null>(null);
  const [reporting, setReporting] = React.useState<PublicQueueEntry | null>(null);
  const [showAll, setShowAll] = React.useState(false);
  const [picked, setPicked] = React.useState<string | null>(null);

  const sectionRef = React.useRef<HTMLElement>(null);
  const bodyRef = React.useRef<HTMLDivElement>(null);
  const listRef = React.useRef<HTMLOListElement>(null);
  const hubRef = React.useRef<HTMLDivElement>(null);
  const flyerRef = React.useRef<HTMLSpanElement>(null);
  const onScreen = useOnScreen(sectionRef);

  const waiting = React.useMemo(() => (hidden ? [] : entries.filter((e) => e.status !== "PLAYING")), [entries, hidden]);
  const playingEntry = entries.find((e) => e.status === "PLAYING");
  const nowPlaying = currentTrack ?? (playingEntry
    ? {
        songName: playingEntry.songName,
        artistName: playingEntry.artistName,
        durationSeconds: playingEntry.durationSeconds,
        spotifyUrl: playingEntry.spotifyUrl,
      }
    : null);

  const { tracks, trackOf } = React.useMemo(() => buildTracks(lines, waiting), [lines, waiting]);
  const trackById = new Map<string, Track>(tracks.map((t) => [t.id, t]));
  const counts = React.useMemo(() => waitingByLine(waiting), [waiting]);
  const lineNames = new Map(lines.map((l) => [l.id, l.name]));
  // A line the viewer singled out; forgotten if the host's lines change under it
  const focus = picked && trackById.has(picked) ? picked : null;
  const focused = focus ? waiting.filter((e) => trackOf(e) === focus) : null;
  const shown = showAll || focus ? waiting : waiting.slice(0, FIRST_SONGS);
  // Nothing to boost into when the host has no paid line open
  const canBoost = lines.length === 0 || lines.some((l) => !l.isFree && l.status === "OPEN");
  const onAirColor = playingEntry ? trackById.get(trackOf(playingEntry))?.color : undefined;

  useLineMotion({
    order: shown.map((e) => `${e.id}@${trackOf(e)}`),
    playingId: playingEntry?.id ?? null,
    bodyRef,
    listRef,
    hubRef,
    flyerRef,
  });

  return (
    <section
      ref={sectionRef}
      className={`qt-lines relative overflow-hidden rounded-3xl border glass ${onScreen ? "" : "is-resting"}`}
      style={cssVars({ "--line": onAirColor ?? "var(--color-violet-500)" })}
      aria-label="Live queue"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-80 opacity-30"
        style={{ background: "radial-gradient(32rem 20rem at 5rem 4rem, var(--line), transparent 70%)" }}
      />

      {/* On air: the player every line runs into */}
      <div className="relative grid grid-cols-[var(--hub)_minmax(0,1fr)] items-end gap-x-[calc(var(--gut)+0.5rem)] px-4 pt-7 sm:px-7 sm:pt-9">
        <div ref={hubRef} className={`qt-hub ${nowPlaying ? "" : "is-idle"}`} aria-hidden="true">
          {nowPlaying ? (
            <>
              <span className="wave" />
              <span className="wave" />
              <span className="wave" />
              <span className="bars">
                <i />
                <i />
                <i />
                <i />
                <i />
              </span>
            </>
          ) : (
            <Music className="h-8 w-8 text-zinc-500" />
          )}
        </div>
        <div className="relative min-w-0 self-center">
          <h2 className="text-sm font-semibold text-zinc-300">Now playing on {platformLabel}</h2>
          {nowPlaying ? (
            <div key={`${nowPlaying.songName}/${nowPlaying.artistName}`} className="qt-on-air-song">
              <p className="mt-1 font-display text-2xl font-bold leading-[1.05] tracking-tight text-zinc-50 break-words line-clamp-3 sm:text-4xl">
                {nowPlaying.songName}
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <p className="min-w-0 truncate text-base text-zinc-300">{nowPlaying.artistName}</p>
                <ArtistLinkChip url={nowPlaying.spotifyUrl} artistName={nowPlaying.artistName} size="xs" />
              </div>
              {streamUrl && (
                <a
                  href={streamUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="qt-press mt-3 inline-flex h-11 items-center gap-2 rounded-full bg-zinc-50 px-5 text-sm font-bold text-zinc-950 hover:bg-white"
                >
                  <Tv className="h-4 w-4" /> Listen live
                </a>
              )}
            </div>
          ) : (
            <p className="mt-1 text-base text-zinc-300">Nothing yet. The host picks the next song from the lines below.</p>
          )}
        </div>
      </div>

      {/* The lines, and every song waiting in them */}
      <div ref={bodyRef} className="relative mx-4 sm:mx-7">
        <div className="qt-tracks" aria-hidden="true">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none">
            {tracks.map((t) => (
              <path
                key={t.id}
                d={`M50 0 C50 55 ${t.x} 40 ${t.x} 100`}
                style={cssVars({ "--line": t.color })}
                className={`${t.status === "CLOSED" ? "is-shut" : ""} ${focus && focus !== t.id ? "is-dim" : ""}`}
              />
            ))}
          </svg>
          {tracks.map((t, i) => (
            <div
              key={t.id}
              className={`qt-track ${t.status === "CLOSED" ? "is-shut" : ""} ${focus && focus !== t.id ? "is-dim" : ""}`}
              style={cssVars({ "--line": t.color, "--x": t.x, "--i": i })}
            >
              {t.status === "OPEN" && i < MAX_RUNNING && (
                <span className="qt-track-run">
                  <i />
                </span>
              )}
            </div>
          ))}
        </div>

        <div className="pb-6 pl-[calc(var(--hub)+var(--gut))] pt-6">
          <LineKey
            lines={lines}
            counts={hidden || tracks[0]?.id === "other" ? null : counts}
            picked={focus}
            onPick={hidden || waiting.length === 0 ? undefined : (id) => setPicked(focus === id ? null : id)}
          />

          {hidden ? (
            <div className="py-8">
              <p className="flex items-center gap-2 font-semibold text-zinc-100">
                <EyeOff className="h-5 w-5 text-zinc-400" /> The host keeps this queue private
              </p>
              <p className="mt-1 text-sm text-zinc-400">You can still submit a track. Watch the stream to hear when it plays.</p>
            </div>
          ) : waiting.length === 0 ? (
            <div className="py-8">
              <p className="font-semibold text-zinc-100">{lines.length === 1 ? "The line is empty" : "The lines are empty"}</p>
              <p className="mt-1 text-sm text-zinc-400">Submit a track and it'll show up here.</p>
            </div>
          ) : (
            <>
              <h3 className="mt-6 font-display text-lg font-bold text-zinc-50" aria-live="polite">
                {focused
                  ? `${focused.length} of ${waiting.length} waiting in ${lineNames.get(focus!) ?? "this line"}`
                  : `${waiting.length} ${waiting.length === 1 ? "song" : "songs"} waiting`}
              </h3>
              <ol ref={listRef} className="relative mt-2">
                {shown.map((entry, index) => {
                  const mine = highlightIds?.has(entry.id);
                  const trackId = trackOf(entry);
                  const track = trackById.get(trackId) ?? tracks[0]!;
                  const lineName = lineNames.get(trackId) ?? entry.tierName;
                  return (
                    <li
                      key={entry.id}
                      data-stop={entry.id}
                      style={cssVars({ "--line": track.color, "--x": track.x })}
                      className={`qt-stop flex min-h-[3.75rem] items-center gap-2 py-2 ${mine ? "is-mine" : ""} ${
                        entry.status === "NEXT" ? "is-next" : ""
                      } ${focus && focus !== trackId ? "is-dim" : ""}`}
                    >
                      <span className="qt-stop-link" aria-hidden="true" />
                      <span data-dot className="qt-stop-dot">
                        {index + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-[15px] font-semibold leading-snug text-zinc-50 break-words line-clamp-2">{entry.songName}</p>
                        <div className="flex items-center gap-1.5">
                          <p className="truncate text-sm text-zinc-400">{entry.artistName}</p>
                          <ArtistLinkChip url={entry.spotifyUrl} artistName={entry.artistName} size="xs" />
                        </div>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[13px] text-zinc-400">
                          {mine && <span className="font-bold text-zinc-50">Your song</span>}
                          {entry.status === "NEXT" && <span className="font-bold text-zinc-50">Up next</span>}
                          {lineName && (
                            <span className="inline-flex min-w-0 items-center gap-1.5">
                              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: track.color }} aria-hidden="true" />
                              <span className="truncate">{lineName}</span>
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {formatDuration(entry.durationSeconds)}
                          </span>
                        </p>
                      </div>
                      {mine && ownActions?.(entry.id)}
                      {!mine && canBoost && (
                        <button
                          type="button"
                          onClick={() => setBoosting(entry)}
                          title="Pay to move this song up"
                          aria-label={`Boost ${entry.songName}`}
                          className="qt-press inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 text-sm font-semibold text-zinc-100 hover:bg-white/10"
                        >
                          <Rocket className="h-4 w-4" />
                          <span className="hidden sm:inline">Boost</span>
                        </button>
                      )}
                      {!mine && (
                        <button
                          type="button"
                          onClick={() => setReporting(entry)}
                          title="Report this song"
                          aria-label={`Report ${entry.songName}`}
                          className="inline-flex h-11 w-8 shrink-0 items-center justify-center rounded-full text-zinc-500 hover:bg-rose-500/10 hover:text-rose-300 sm:w-11"
                        >
                          <Flag className="h-4 w-4" />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ol>
              {shown.length < waiting.length && (
                <button
                  type="button"
                  onClick={() => setShowAll(true)}
                  className="qt-press mt-3 inline-flex h-11 items-center rounded-full border border-white/15 bg-white/5 px-5 text-sm font-semibold text-zinc-100 hover:bg-white/10"
                >
                  Show all {waiting.length} songs
                </button>
              )}
            </>
          )}
        </div>
        <span ref={flyerRef} className="qt-line-flyer" aria-hidden="true" />
      </div>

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
