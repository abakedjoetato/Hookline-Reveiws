"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCircle2, Loader2, RefreshCw, Send } from "lucide-react";
import { Dialog } from "@platform/ui";
import type { GuestChallenge } from "@platform/types";
import { api } from "@/lib/api";

const inputClass =
  "w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500";

/**
 * Send a song link to the free line without an account. Shown on a station
 * page when the host allows it and the free line is open.
 */
export function GuestSubmitDialog({
  slug,
  stationName,
  isOpen,
  onClose,
  onSent,
}: {
  slug: string;
  stationName: string;
  isOpen: boolean;
  onClose: () => void;
  onSent: () => void;
}) {
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [url, setUrl] = React.useState("");
  const [songName, setSongName] = React.useState("");
  const [artistName, setArtistName] = React.useState("");
  const [note, setNote] = React.useState("");
  const [website, setWebsite] = React.useState("");
  const [challenge, setChallenge] = React.useState<GuestChallenge | null>(null);
  const [answer, setAnswer] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [sent, setSent] = React.useState<string | null>(null);

  const newChallenge = React.useCallback(() => {
    setAnswer("");
    api.stations
      .guestChallenge(slug)
      .then(setChallenge)
      .catch(() => setError("Couldn't load the check question. Try again in a moment."));
  }, [slug]);

  React.useEffect(() => {
    if (!isOpen) return;
    setSent(null);
    setError(null);
    newChallenge();
    // Keep the name and email for the next song
    try {
      const saved = JSON.parse(localStorage.getItem("thequeue.guest") || "{}");
      if (saved.name) setName((n) => n || saved.name);
      if (saved.email) setEmail((e) => e || saved.email);
    } catch {
      /* nothing saved */
    }
  }, [isOpen, newChallenge]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!challenge) return;
    setBusy(true);
    setError(null);
    try {
      const res = await api.stations.guestSubmit(slug, {
        name,
        email,
        url,
        songName,
        artistName,
        note: note.trim() || undefined,
        challengeToken: challenge.token,
        challengeAnswer: answer,
        website: website || undefined,
      });
      try {
        localStorage.setItem("thequeue.guest", JSON.stringify({ name: name.trim(), email: email.trim() }));
      } catch {
        /* private mode */
      }
      setSent(res.songName);
      setUrl("");
      setSongName("");
      setNote("");
      onSent();
    } catch (err: any) {
      setError(err?.message || "That didn't go through. Try again.");
      newChallenge();
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog isOpen={isOpen} onClose={onClose} title={`Send a song to ${stationName}`}>
      {sent ? (
        <div className="space-y-4 text-center py-2">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-400" />
          <p className="text-base font-bold text-zinc-100">“{sent}” is in the free line.</p>
          <p className="text-sm text-zinc-400">
            Keep this page open to watch the queue. With a free account you can also upload files, pay to move up,
            and get a note when your song is up next.
          </p>
          <div className="flex justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                setSent(null);
                newChallenge();
              }}
              className="h-10 px-4 rounded-lg border border-zinc-700 text-sm font-semibold text-zinc-200 hover:bg-zinc-800"
            >
              Send another
            </button>
            <Link
              href="/register"
              className="inline-flex items-center h-10 px-4 rounded-lg bg-violet-600 hover:bg-violet-500 text-sm font-bold text-white"
            >
              Make an account
            </Link>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-3">
          <p className="text-xs text-zinc-400">
            No account needed. Paste a link to your song and it goes in the free line.{" "}
            <Link href={`/login?redirect=/${slug}`} className="font-semibold text-violet-300 hover:underline">
              Sign in
            </Link>{" "}
            to upload a file or pay to move up.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-300">Your name</span>
              <input required maxLength={60} value={name} onChange={(e) => setName(e.target.value)} className={inputClass} autoComplete="name" />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-300">Your email</span>
              <input
                required
                type="email"
                maxLength={254}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className={inputClass}
                autoComplete="email"
              />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-zinc-300">Song link</span>
            <input
              required
              type="url"
              maxLength={2048}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="YouTube, SoundCloud, Spotify, Apple Music…"
              className={inputClass}
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-300">Song name</span>
              <input required maxLength={150} value={songName} onChange={(e) => setSongName(e.target.value)} className={inputClass} />
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-300">Artist</span>
              <input required maxLength={100} value={artistName} onChange={(e) => setArtistName(e.target.value)} className={inputClass} />
            </label>
          </div>
          <label className="block space-y-1">
            <span className="text-xs font-semibold text-zinc-300">Note for the host (optional)</span>
            <input maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} className={inputClass} />
          </label>
          {/* People never see this; bots fill it in */}
          <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
            <label>
              Website
              <input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
            </label>
          </div>
          <div className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3">
            <span className="text-xs font-semibold text-zinc-300">Quick check that you're a person</span>
            <div className="mt-1.5 flex items-center gap-2">
              <span className="text-sm text-zinc-100">{challenge?.question ?? "Loading…"}</span>
              <input
                required
                inputMode="numeric"
                maxLength={3}
                value={answer}
                onChange={(e) => setAnswer(e.target.value.replace(/\D/g, ""))}
                aria-label="Answer"
                className="h-9 w-16 px-2 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
              />
              <button
                type="button"
                onClick={newChallenge}
                aria-label="New question"
                className="h-9 w-9 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
            </div>
          </div>
          <p className="text-[11px] text-zinc-400">
            Your email is only used to keep your songs together so the host's limits work. It isn't shown to anyone.
            By sending, you agree to the{" "}
            <Link href="/terms" className="underline">
              terms
            </Link>
            .
          </p>
          {error && <p className="text-sm text-rose-400">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="h-10 px-4 rounded-lg text-sm font-semibold text-zinc-300 hover:bg-zinc-800">
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy || !challenge}
              className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-violet-600 hover:bg-violet-500 text-sm font-bold text-white disabled:opacity-50"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
              Send to the free line
            </button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
