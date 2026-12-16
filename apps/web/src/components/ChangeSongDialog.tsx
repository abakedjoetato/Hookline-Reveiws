"use client";

import { IMAGE_SIZE_HINT } from "@/lib/image-limits";
import * as React from "react";
import Link from "next/link";
import type { TrackSummary, UserSubmissionSummary } from "@platform/types";
import { Check, Loader2, Music, RotateCcw, Search, X } from "lucide-react";
import { api } from "@/lib/api";
import { ImageUpload, pictureTarget } from "./ImageUpload";

function fmt(sec: number) {
  return `${Math.floor(sec / 60)}:${String(Math.max(0, sec % 60)).padStart(2, "0")}`;
}

/**
 * Lets the artist who owns a waiting submission swap its song for another
 * track from their library, or change the artwork shown for it. The song
 * keeps its place in line, its tier and anything already paid.
 */
export function ChangeSongDialog({
  submission,
  onClose,
  onChanged,
}: {
  submission: UserSubmissionSummary | null;
  onClose: () => void;
  onChanged: (message: string) => void;
}) {
  const [tab, setTab] = React.useState<"song" | "artwork" | "name">("song");
  const [songName, setSongName] = React.useState("");
  const [artistName, setArtistName] = React.useState("");
  const [tracks, setTracks] = React.useState<TrackSummary[] | null>(null);
  const [query, setQuery] = React.useState("");
  const [picked, setPicked] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!submission) return;
    setTab("song");
    setSongName(submission.songName);
    setArtistName(submission.artistName);
    setPicked(null);
    setQuery("");
    setError(null);
    setTracks(null);
    api.tracks
      .list()
      .then((all) => setTracks(all.filter((t) => t.processingState === "READY" && t.id !== submission.sourceTrackId)))
      .catch(() => setTracks([]));
  }, [submission]);

  React.useEffect(() => {
    if (!submission) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [submission, busy, onClose]);

  if (!submission) return null;

  const q = query.trim().toLowerCase();
  const shown = (tracks ?? []).filter(
    (t) =>
      !q ||
      t.songName.toLowerCase().includes(q) ||
      (t.artistIdentity?.artistName ?? "").toLowerCase().includes(q),
  );

  const run = async (fn: () => Promise<unknown>, message: string) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      onChanged(message);
      onClose();
    } catch (err: any) {
      setError(err?.message || "That didn't work. Try again.");
    } finally {
      setBusy(false);
    }
  };

  const swap = () => {
    const t = tracks?.find((x) => x.id === picked);
    if (!t) return;
    run(() => api.submissions.swapSong(submission.id, t.id), `Swapped to "${t.songName}". It kept its place in line.`);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4" role="presentation">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => !busy && onClose()} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="change-song-title"
        className="relative w-full sm:max-w-lg max-h-[90vh] flex flex-col rounded-t-2xl sm:rounded-2xl border border-zinc-800 bg-zinc-950 shadow-2xl"
      >
        <div className="p-5 pb-3 border-b border-zinc-800">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="absolute right-3 top-3 h-9 w-9 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          >
            <X className="h-4 w-4" />
          </button>
          <h2 id="change-song-title" className="text-lg font-black text-zinc-50">
            Change your song
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5 pr-8">
            &ldquo;{submission.songName}&rdquo; at {submission.stationName}. It keeps its place in line
            {submission.isPriority ? `, its ${submission.tierName} spot and what you paid` : ""}. The host sees that you
            changed it.
          </p>
          <div role="tablist" className="mt-4 inline-flex rounded-lg border border-zinc-800 p-0.5">
            {(["song", "name", "artwork"] as const).map((t) => (
              <button
                key={t}
                role="tab"
                aria-selected={tab === t}
                onClick={() => setTab(t)}
                className={`h-8 px-4 rounded-md text-xs font-semibold ${
                  tab === t ? "bg-zinc-800 text-zinc-100" : "text-zinc-500 hover:text-zinc-300"
                }`}
              >
                {t === "song" ? "Swap song" : t === "name" ? "Name" : "Artwork"}
              </button>
            ))}
          </div>
        </div>

        {tab === "song" ? (
          <>
            <div className="px-5 pt-4">
              <label className="relative block">
                <span className="sr-only">Search your library</span>
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search your library"
                  className="w-full h-10 pl-9 pr-3 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                />
              </label>
            </div>
            <ul className="flex-1 overflow-y-auto px-3 py-3 space-y-1 min-h-[12rem]" role="listbox" aria-label="Your tracks">
              {tracks === null ? (
                <li className="flex justify-center py-8">
                  <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
                </li>
              ) : shown.length === 0 ? (
                <li className="py-8 text-center text-sm text-zinc-400">
                  {tracks.length === 0 ? (
                    <>
                      No other songs in your library.{" "}
                      <Link href="/library" className="text-violet-400 hover:underline">
                        Add one
                      </Link>
                    </>
                  ) : (
                    "No songs match."
                  )}
                </li>
              ) : (
                shown.map((t) => {
                  const active = picked === t.id;
                  return (
                    <li key={t.id}>
                      <button
                        type="button"
                        role="option"
                        aria-selected={active}
                        onClick={() => setPicked(t.id)}
                        className={`w-full flex items-center gap-3 rounded-lg p-2 text-left transition-colors ${
                          active ? "bg-violet-600/15 ring-1 ring-violet-500" : "hover:bg-zinc-900"
                        }`}
                      >
                        {t.artworkUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={t.artworkUrl} alt="" className="h-11 w-11 rounded-md object-cover bg-zinc-800 shrink-0" />
                        ) : (
                          <span className="h-11 w-11 rounded-md bg-zinc-800 flex items-center justify-center shrink-0">
                            <Music className="h-4 w-4 text-zinc-500" />
                          </span>
                        )}
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-semibold text-zinc-100 truncate">{t.songName}</span>
                          <span className="block text-xs text-zinc-500 truncate">
                            {t.artistIdentity?.artistName ?? "No artist"} · {fmt(t.durationSeconds)}
                            {t.explicitContent ? " · Explicit" : ""}
                          </span>
                        </span>
                        {active && <Check className="h-4 w-4 text-violet-400 shrink-0" />}
                      </button>
                    </li>
                  );
                })
              )}
            </ul>
            <div className="p-5 pt-3 border-t border-zinc-800 space-y-2">
              {error && (
                <p role="alert" className="text-sm text-rose-400">
                  {error}
                </p>
              )}
              <button
                type="button"
                onClick={swap}
                disabled={!picked || busy}
                className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 text-white text-sm font-bold hover:bg-violet-500 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}
                Swap to this song
              </button>
            </div>
          </>
        ) : tab === "name" ? (
          <form
            className="p-5 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const song = songName.trim();
              const artist = artistName.trim();
              if (!song || !artist) {
                setError("Song name and artist name can't be empty.");
                return;
              }
              run(
                () => api.submissions.renameSong(submission.id, { songName: song, artistName: artist }),
                `Saved. The host now sees "${song}" by ${artist}.`,
              );
            }}
          >
            <p className="text-sm text-zinc-400">
              Fix how this song shows in {submission.stationName}&apos;s queue, player and stream overlays. It only changes
              this submission, not the track in your library.
            </p>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-zinc-300">Song name</span>
              <input
                value={songName}
                onChange={(e) => setSongName(e.target.value)}
                maxLength={200}
                required
                disabled={busy}
                className="w-full h-10 px-3 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold text-zinc-300">Artist name</span>
              <input
                value={artistName}
                onChange={(e) => setArtistName(e.target.value)}
                maxLength={200}
                required
                disabled={busy}
                className="w-full h-10 px-3 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
              />
            </label>
            {error && (
              <p role="alert" className="text-sm text-rose-400">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={
                busy ||
                !songName.trim() ||
                !artistName.trim() ||
                (songName.trim() === submission.songName && artistName.trim() === submission.artistName)
              }
              className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-violet-600 text-white text-sm font-bold hover:bg-violet-500 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              Save names
            </button>
          </form>
        ) : (
          <div className="p-5 space-y-4">
            <p className="text-sm text-zinc-400">
              Pick the picture the host and their stream overlay show for this song. It only changes this submission,
              not the track in your library.
            </p>
            <div className="flex items-start gap-4">
              <div className="w-36">
                <ImageUpload
                  value={submission.artworkUrl}
                  shape="square"
                  label="artwork"
                  disabled={busy}
                  allowRemove={false}
                  getTarget={pictureTarget(api, "submission-artwork", "key")}
                  onChange={(key) => {
                    if (key) run(() => api.submissions.changeArtwork(submission.id, key), "Artwork updated.");
                  }}
                />
              </div>
              <div className="flex-1 space-y-2 text-xs text-zinc-500">
                <p>{IMAGE_SIZE_HINT} Square works best.</p>
                {submission.customArtwork && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => run(() => api.submissions.changeArtwork(submission.id, null), "Artwork reset to the track's own.")}
                    className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-700 text-zinc-300 font-semibold hover:bg-zinc-800"
                  >
                    <RotateCcw className="h-3.5 w-3.5" /> Use the track&apos;s artwork
                  </button>
                )}
              </div>
            </div>
            {busy && (
              <p className="flex items-center gap-2 text-sm text-zinc-400">
                <Loader2 className="h-4 w-4 animate-spin" /> Saving…
              </p>
            )}
            {error && (
              <p role="alert" className="text-sm text-rose-400">
                {error}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
