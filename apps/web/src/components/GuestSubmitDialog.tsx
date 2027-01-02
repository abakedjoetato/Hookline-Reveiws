"use client";

import * as React from "react";
import Link from "next/link";
import { FileAudio, Link2, Loader2, RefreshCw, Send } from "lucide-react";
import { Dialog } from "@platform/ui";
import type { GuestChallenge, GuestFileResult, GuestSubmitResult } from "@platform/types";
import { GUEST_FILE_LIMIT_MB } from "@platform/validation";
import { api } from "@/lib/api";
import { AUDIO_ACCEPT, audioMimeFor, isAudioFile } from "@/lib/audio-types";
import { readSongTags } from "@/lib/song-tags";
import { fileSha256, putFile } from "@/lib/upload";
import { NEUTRAL_LINE } from "@/components/queue-lines/lines";
import "@/components/queue-lines/queue-lines.css";

const inputClass =
  "w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500";

const CHECK_EVERY_MS = 2_000;
/** Reading a file takes a few seconds; past this something is stuck */
const CHECK_FOR_MS = 90_000;

type Step = { at: "READY" | "UPLOADING" | "CHECKING"; done: number };
/** The upload is most of the way; reading the file is the rest */
const along = (step: Step) => (step.at === "CHECKING" ? 88 : Math.round(step.done * 80));

/**
 * Send a song to the free line without an account: a link, or a file when the
 * host takes those too. Shown on a station page when the host allows it and
 * the free line is open.
 */
export function GuestSubmitDialog({
  slug,
  stationName,
  files = false,
  isOpen,
  onClose,
  onSent,
}: {
  slug: string;
  /** The host takes song files from people without an account */
  files?: boolean;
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
  const [sent, setSent] = React.useState<GuestSubmitResult | null>(null);
  const [kind, setKind] = React.useState<"LINK" | "FILE">("LINK");
  const [file, setFile] = React.useState<File | null>(null);
  const [step, setStep] = React.useState<Step>({ at: "READY", done: 0 });
  const [dragging, setDragging] = React.useState(false);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const asFile = files && kind === "FILE";
  const busyRef = React.useRef(false);
  busyRef.current = busy;

  const pickFile = async (picked: File | undefined) => {
    if (!picked) return;
    if (!isAudioFile(picked)) return setError("Pick a song: MP3, WAV, FLAC, M4A, AAC or OGG.");
    if (picked.size > GUEST_FILE_LIMIT_MB * 1024 * 1024) {
      return setError(`Without an account, files can be up to ${GUEST_FILE_LIMIT_MB} MB. Send an MP3, or make a free account for bigger files.`);
    }
    setError(null);
    setFile(picked);
    const tags = await readSongTags(picked).catch(() => null);
    setSongName((v) => v || tags?.title || picked.name.replace(/\.[^/.]+$/, "").replace(/_/g, " ").slice(0, 150));
    setArtistName((v) => v || tags?.artist || "");
  };

  const newChallenge = React.useCallback(() => {
    setAnswer("");
    api.stations
      .guestChallenge(slug)
      .then(setChallenge)
      .catch(() => setError("Couldn't load the check question. Try again in a moment."));
  }, [slug]);

  React.useEffect(() => {
    // Closed and opened again during an upload: it's still going
    if (!isOpen || busyRef.current) return;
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
    if (asFile && !file) return setError("Pick a song file first.");
    setBusy(true);
    setError(null);
    try {
      const form = {
        name,
        email,
        songName,
        artistName,
        note: note.trim() || undefined,
        challengeToken: challenge.token,
        challengeAnswer: answer,
        website: website || undefined,
      };
      const res = asFile ? await sendFile(file!, form) : await api.stations.guestSubmit(slug, { ...form, url });
      try {
        localStorage.setItem("thequeue.guest", JSON.stringify({ name: name.trim(), email: email.trim() }));
      } catch {
        /* private mode */
      }
      setSent(res);
      setUrl("");
      setFile(null);
      setSongName("");
      setNote("");
      onSent();
    } catch (err: any) {
      setError(err?.message || "That didn't go through. Try again.");
      newChallenge();
    } finally {
      setBusy(false);
      setStep({ at: "READY", done: 0 });
    }
  };

  /** Upload, have it read, then into the line */
  const sendFile = async (song: File, form: Omit<Parameters<typeof api.stations.guestFileStart>[1], "originalFilename" | "mimeType" | "fileSize">) => {
    setStep({ at: "UPLOADING", done: 0 });
    const mimeType = audioMimeFor(song);
    const { ticket, uploadUrl } = await api.stations.guestFileStart(slug, {
      ...form,
      originalFilename: song.name.slice(-255),
      mimeType,
      fileSize: song.size,
      sha256: await fileSha256(song),
    });
    if (uploadUrl) {
      await putFile(uploadUrl, song, mimeType, (done) => setStep({ at: "UPLOADING", done }));
      await api.stations.guestFileUploaded(slug, ticket);
    }
    setStep({ at: "CHECKING", done: 1 });
    const until = Date.now() + CHECK_FOR_MS;
    for (;;) {
      const res: GuestFileResult = await api.stations.guestFileSend(slug, ticket);
      if (res.state === "SENT") return res;
      if (Date.now() > until) throw new Error("Checking your file is taking too long. Try again in a minute, or send a link.");
      await new Promise((r) => setTimeout(r, CHECK_EVERY_MS));
    }
  };

  return (
    <Dialog isOpen={isOpen} onClose={onClose} title={`Send a song to ${stationName}`}>
      {sent ? (
        <div className="flex flex-col items-center space-y-4 py-2 text-center" style={{ "--line": NEUTRAL_LINE } as React.CSSProperties}>
          {/* The song drops down the free line onto its place */}
          <div className="qt-land" aria-hidden="true">
            <i className="qt-land-track" />
            {sent.place && sent.place > 2 ? <i className="qt-land-ahead" /> : null}
            {sent.place && sent.place > 1 ? <i className="qt-land-ahead is-near" /> : null}
            <span className="qt-land-stop">{sent.place ?? ""}</span>
          </div>
          <h3 className="font-display text-3xl font-bold text-zinc-50" role="status">
            {sent.place ? `You're #${sent.place} in line` : "You're in line"}
          </h3>
          <p className="text-sm text-zinc-300">
            “{sent.songName}” is in the free line. Keep this page open to watch the queue. With a free account you can also
            keep your songs, pay to move up, and get a note when your song is up next.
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
            No account needed. {files ? "Send a link or a file" : "Paste a link to your song"} and it goes in the free line.{" "}
            <Link href={`/login?redirect=/${slug}`} className="font-semibold text-violet-300 hover:underline">
              Sign in
            </Link>{" "}
            to {files ? "send bigger files" : "upload a file"} or pay to move up.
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
          {files && (
            <div role="radiogroup" aria-label="How you're sending it" className="grid grid-cols-2 gap-1 rounded-xl border border-zinc-800 bg-zinc-950 p-1">
              {(
                [
                  ["LINK", "Link", Link2],
                  ["FILE", "Song file", FileAudio],
                ] as const
              ).map(([value, label, Icon]) => (
                <label
                  key={value}
                  className={`flex h-10 cursor-pointer items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-zinc-50 ${
                    kind === value ? "bg-violet-600 text-white" : "text-zinc-400 hover:text-zinc-100"
                  }`}
                >
                  <input
                    type="radio"
                    name="guest-kind"
                    className="sr-only"
                    checked={kind === value}
                    disabled={busy}
                    onChange={() => {
                      setKind(value);
                      setError(null);
                    }}
                  />
                  <Icon className="h-4 w-4" aria-hidden="true" /> {label}
                </label>
              ))}
            </div>
          )}
          {asFile ? (
            <>
              <input
                ref={fileInput}
                type="file"
                accept={AUDIO_ACCEPT}
                className="hidden"
                onChange={(e) => {
                  void pickFile(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                disabled={busy}
                onClick={() => fileInput.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  if (!busy) void pickFile(e.dataTransfer.files?.[0]);
                }}
                className={`flex min-h-[5.5rem] w-full flex-col items-center justify-center gap-1 rounded-xl border border-dashed px-4 py-3 text-center transition-colors disabled:opacity-60 ${
                  dragging ? "border-violet-400 bg-violet-500/15" : "border-zinc-700 bg-zinc-950 hover:border-violet-500"
                }`}
              >
                <span className="max-w-full break-words text-sm font-semibold text-zinc-100">{file ? file.name : "Choose a song file"}</span>
                <span className="text-xs text-zinc-400">
                  {file
                    ? `${(file.size / 1024 / 1024).toFixed(1)} MB. Tap to pick another.`
                    : `MP3, WAV, FLAC, M4A or OGG, up to ${GUEST_FILE_LIMIT_MB} MB`}
                </span>
              </button>
            </>
          ) : (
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
          )}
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
          <p className="text-xs text-zinc-400">
            Your email is only used to keep your songs together so the host's limits work. It isn't shown to anyone.
            {asFile
              ? "By sending, you represent that you own all master & publishing rights to this song, let the host play it in their review, and agree to the "
              : "By sending, you agree to the "}
            <Link href="/terms" target="_blank" className="underline">
              terms
            </Link>
            .
          </p>
          {step.at !== "READY" && (
            <div role="status">
              <div
                className="qt-ride"
                style={{ "--line": NEUTRAL_LINE, "--along": along(step) } as React.CSSProperties}
                aria-hidden="true"
              >
                <i />
                <span />
              </div>
              <p className="mt-1 text-sm text-zinc-200">
                {step.at === "UPLOADING" ? `Uploading your song, ${Math.round(step.done * 100)}%` : "Checking that it plays"}
              </p>
            </div>
          )}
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
