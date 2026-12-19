"use client";

import * as React from "react";
import { Dialog } from "@platform/ui";
import {
  SONG_CREDIT_ROLES,
  type ArtistIdentitySummary,
  type SongCredit,
  type SongCreditRole,
  type TrackSummary,
} from "@platform/types";
import { Loader2, Plus, X } from "lucide-react";
import { api } from "@/lib/api";

export const CREDIT_ROLE_LABEL: Record<SongCreditRole, string> = {
  FEATURED_ARTIST: "Featuring",
  PRODUCER: "Producer",
  WRITER: "Writer",
  MIX_ENGINEER: "Mixed by",
  MASTERING_ENGINEER: "Mastered by",
  OTHER: "Other",
};

/** "0:45" for 45 seconds */
export function formatMark(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
}

/** Reads "0:45", "1:05" or "45" as seconds; null when blank, NaN when not a time */
export function parseMark(text: string): number | null {
  const t = text.trim();
  if (!t) return null;
  const m = /^(\d{1,2}):([0-5]\d)$/.exec(t) ?? /^()(\d{1,4})$/.exec(t);
  if (!m) return NaN;
  return (m[1] ? Number(m[1]) * 60 : 0) + Number(m[2]);
}

/**
 * Edit a library song: its name, the artist it's filed under, its link (link
 * songs), where the best part starts ("Start here", which hosts can jump to)
 * and who made it. Songs already waiting in a host's queue keep their names;
 * those are changed from the queue.
 */
export function SongDetailsDialog({
  track,
  open,
  onClose,
  onSaved,
}: {
  track: TrackSummary;
  open: boolean;
  onClose: () => void;
  onSaved: (track: TrackSummary) => void;
}) {
  const [songName, setSongName] = React.useState("");
  const [artistName, setArtistName] = React.useState("");
  const [link, setLink] = React.useState("");
  const [artists, setArtists] = React.useState<ArtistIdentitySummary[]>([]);
  const isLink = Boolean(track.externalUrl);
  const listId = React.useId();
  const [mark, setMark] = React.useState("");
  const [credits, setCredits] = React.useState<SongCredit[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!open) return;
    setSongName(track.songName);
    setArtistName(track.artistIdentity?.artistName ?? "");
    setLink(track.externalUrl ?? "");
    api.artists
      .list()
      .then((list) => setArtists(list ?? []))
      .catch(() => setArtists([]));
    setMark(track.startAtSeconds !== null && track.startAtSeconds !== undefined ? formatMark(track.startAtSeconds) : "");
    setCredits(track.credits?.length ? track.credits : []);
    setError(null);
    // Only when the window opens (or for another song): the library refreshes
    // in the background, and that mustn't wipe what's being typed
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, track.id]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!songName.trim()) {
      setError("The song needs a name.");
      return;
    }
    if (isLink && !link.trim()) {
      setError("Paste the song's link.");
      return;
    }
    const seconds = parseMark(mark);
    if (Number.isNaN(seconds)) {
      setError('Write the start point as minutes and seconds, like "0:45".');
      return;
    }
    if (seconds !== null && track.durationSeconds > 0 && seconds >= track.durationSeconds) {
      setError(`The start point has to be before the song ends (${formatMark(track.durationSeconds)}).`);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const updated = await api.tracks.update(track.id, {
        ...(songName.trim() !== track.songName ? { songName: songName.trim() } : {}),
        ...(artistName.trim() && artistName.trim() !== (track.artistIdentity?.artistName ?? "")
          ? { artistName: artistName.trim() }
          : {}),
        ...(isLink && link.trim() !== (track.externalUrl ?? "") ? { url: link.trim() } : {}),
        startAtSeconds: seconds,
        credits: credits.filter((c) => c.name.trim()),
      });
      onSaved(updated as TrackSummary);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Couldn't save. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog isOpen={open} onClose={onClose} title={`Edit "${track.songName}"`}>
      <form onSubmit={save} className="space-y-5">
        <div className="space-y-1.5">
          <label htmlFor="song-name" className="block text-sm font-semibold text-zinc-200">
            Song name
          </label>
          <input
            id="song-name"
            value={songName}
            onChange={(e) => setSongName(e.target.value)}
            maxLength={150}
            required
            className="h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-base text-zinc-100 focus:border-violet-500 focus:outline-none"
          />
        </div>

        <div className="space-y-1.5">
          <label htmlFor="song-artist" className="block text-sm font-semibold text-zinc-200">
            Artist
          </label>
          <p className="text-xs text-zinc-400">
            Pick one of your artists or type a new name. This artist is picked for you when you send the song to a live.
          </p>
          <input
            id="song-artist"
            value={artistName}
            onChange={(e) => setArtistName(e.target.value)}
            maxLength={100}
            list={listId}
            autoComplete="off"
            className="h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-base text-zinc-100 focus:border-violet-500 focus:outline-none"
          />
          <datalist id={listId}>
            {artists.map((a) => (
              <option key={a.id} value={a.artistName} />
            ))}
          </datalist>
        </div>

        {isLink && (
          <div className="space-y-1.5">
            <label htmlFor="song-link" className="block text-sm font-semibold text-zinc-200">
              Link
            </label>
            <p className="text-xs text-zinc-400">YouTube, Spotify, Apple Music, SoundCloud, Suno and other song links.</p>
            <input
              id="song-link"
              type="url"
              inputMode="url"
              value={link}
              onChange={(e) => setLink(e.target.value)}
              maxLength={2048}
              required
              className="h-11 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-base text-zinc-100 focus:border-violet-500 focus:outline-none"
            />
          </div>
        )}

        <div className="space-y-1.5">
          <label htmlFor="song-start-mark" className="block text-sm font-semibold text-zinc-200">
            Start here <span className="font-normal text-zinc-400">(optional)</span>
          </label>
          <p className="text-xs text-zinc-400">Where the best part begins. Hosts can jump straight to it.</p>
          <input
            id="song-start-mark"
            value={mark}
            onChange={(e) => setMark(e.target.value)}
            placeholder="0:45"
            inputMode="numeric"
            className="h-11 w-32 rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-base text-zinc-100 placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none"
          />
        </div>

        <fieldset className="space-y-2">
          <legend className="text-sm font-semibold text-zinc-200">
            Credits <span className="font-normal text-zinc-400">(optional)</span>
          </legend>
          <p className="text-xs text-zinc-400">Hosts see these while your song plays, so they can name everyone on stream.</p>
          {credits.map((c, i) => (
            <div key={i} className="flex items-center gap-2">
              <select
                aria-label={`Role ${i + 1}`}
                value={c.role}
                onChange={(e) =>
                  setCredits((list) => list.map((x, j) => (j === i ? { ...x, role: e.target.value as SongCreditRole } : x)))
                }
                className="h-11 rounded-lg border border-zinc-700 bg-zinc-900 px-2 text-base text-zinc-100 focus:border-violet-500 focus:outline-none"
              >
                {SONG_CREDIT_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {CREDIT_ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
              <input
                aria-label={`Name ${i + 1}`}
                value={c.name}
                maxLength={80}
                onChange={(e) => setCredits((list) => list.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                placeholder="Name"
                className="h-11 min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-900 px-3 text-base text-zinc-100 placeholder:text-zinc-500 focus:border-violet-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setCredits((list) => list.filter((_, j) => j !== i))}
                aria-label={`Remove credit ${i + 1}`}
                className="flex h-11 w-11 items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ))}
          {credits.length < 12 && (
            <button
              type="button"
              onClick={() => setCredits((list) => [...list, { name: "", role: "PRODUCER" }])}
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-dashed border-zinc-700 px-3 text-sm font-semibold text-zinc-300 hover:border-zinc-500 hover:text-zinc-100"
            >
              <Plus className="h-4 w-4" /> Add a credit
            </button>
          )}
        </fieldset>

        {error && (
          <p role="alert" className="text-sm text-rose-300">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-11 rounded-xl px-4 text-sm font-semibold text-zinc-300 hover:bg-zinc-800">
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-violet-600 px-5 text-sm font-bold text-white hover:bg-violet-500 disabled:opacity-60"
          >
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}
            Save changes
          </button>
        </div>
      </form>
    </Dialog>
  );
}
