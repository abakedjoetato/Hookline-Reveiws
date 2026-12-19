"use client";

import { AUDIO_ACCEPT, audioMimeFor, isAudioFile } from "@/lib/audio-types";
import { IMAGE_SIZE_HINT } from "@/lib/image-limits";
import { fileSha256, prepareImage, progressLabel, putFile } from "@/lib/upload";
import { readSongTags } from "@/lib/song-tags";
import { InAppBrowserNotice } from "./InAppBrowserNotice";
import * as React from "react";
import { Button, Input, Checkbox } from "@platform/ui";
import { UploadCloud, Music, CheckCircle2, AlertCircle, Loader2, X, Sparkles, Link2, FileAudio, ClipboardPaste, Tags } from "lucide-react";
import { detectTrackLink, SUPPORTED_TRACK_LINK_LABELS } from "@platform/validation";
import { PlatformIcon } from "./MusicLink";
import { api } from "../lib/api";
import { ArtistIdentitySummary } from "@platform/types";

/** The artist name typed last time, for people without a saved artist profile */
const LAST_ARTIST_KEY = "tq:last-artist-name";

function rememberedArtist(): string {
  try {
    return localStorage.getItem(LAST_ARTIST_KEY) || "";
  } catch {
    return "";
  }
}

interface TrackUploaderProps {
  /** Called with the new track's id once it's saved */
  onSuccess: (trackId?: string) => void;
  onCancel?: () => void;
  /** Words on the main button, when it does more than save to the library */
  actionLabels?: { file: string; link: string };
  /** More fields shown just above the buttons */
  extraFields?: React.ReactNode;
}

export const TrackUploader: React.FC<TrackUploaderProps> = ({
  onSuccess,
  onCancel,
  actionLabels,
  extraFields,
}) => {
  const [mode, setMode] = React.useState<"file" | "link">("file");
  const [artworkFile, setArtworkFile] = React.useState<File | null>(null);
  const [artworkPreview, setArtworkPreview] = React.useState<string | null>(null);
  const artworkInputRef = React.useRef<HTMLInputElement>(null);

  const pickArtwork = async (picked: File) => {
    try {
      // Big phone photos, HEIC photos and odd file types are converted first
      const f = await prepareImage(picked);
      setError(null);
      setArtworkFile(f);
      setArtworkPreview(URL.createObjectURL(f));
    } catch (err: any) {
      setError(err?.message ? `Artwork: ${err.message}` : "Artwork must be a PNG, JPG, WebP or GIF image");
    }
  };

  /** Uploads the chosen artwork once the track exists. Never fails the track. */
  const uploadArtwork = async (trackId: string) => {
    if (!artworkFile) return;
    try {
      setUploadProgress(progressLabel("artwork", null));
      const t = await api.tracks.createArtworkUploadUrl(trackId, {
        originalFilename: artworkFile.name,
        mimeType: artworkFile.type,
        fileSize: artworkFile.size,
      });
      await putFile(t.uploadUrl, artworkFile, artworkFile.type, (f) => setUploadProgress(progressLabel("artwork", f)));
      await api.tracks.completeArtworkUpload(trackId, t.artworkUploadIntentId);
    } catch {
      /* the track is saved; artwork can be added later from the library */
    }
  };
  const [linkUrl, setLinkUrl] = React.useState("");
  const [linkLength, setLinkLength] = React.useState("");
  const [file, setFile] = React.useState<File | null>(null);
  const [songName, setSongName] = React.useState("");
  const [artistName, setArtistName] = React.useState("");
  const [albumName, setAlbumName] = React.useState("");
  const [bpm, setBpm] = React.useState<string>("");
  const [musicalKey, setMusicalKey] = React.useState("");
  const [explicitContent, setExplicitContent] = React.useState(false);
  const [artistIdentities, setArtistIdentities] = React.useState<ArtistIdentitySummary[]>([]);
  const [selectedIdentityId, setSelectedIdentityId] = React.useState<string>("");

  const [isDragging, setIsDragging] = React.useState(false);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [uploadProgress, setUploadProgress] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const fileInputRef = React.useRef<HTMLInputElement>(null);
  const [tagNote, setTagNote] = React.useState<string | null>(null);
  const [tagArtist, setTagArtist] = React.useState<string | null>(null);
  const [canPaste, setCanPaste] = React.useState(false);
  const [pasteHint, setPasteHint] = React.useState<string | null>(null);
  // The form's values right now, for the tag reader that finishes a moment later
  const latest = React.useRef({ songName, artistName, albumName, bpm, musicalKey, artworkFile, artistIdentities, selectedIdentityId, file });
  latest.current = { songName, artistName, albumName, bpm, musicalKey, artworkFile, artistIdentities, selectedIdentityId, file };
  const autoTitle = React.useRef("");
  React.useEffect(() => {
    setCanPaste(typeof navigator !== "undefined" && !!navigator.clipboard?.readText);
  }, []);
  // On a phone the message sits below the fold, under the file picker: bring it into view
  const errorRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!error) return;
    // Scroll now, and again once the window has settled (its opening animation
    // or content above shifting can push the message back out of view on
    // small phones), but only while it isn't fully on screen
    const bring = () => {
      const el = errorRef.current;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.top < 0 || r.bottom > window.innerHeight) el.scrollIntoView({ block: "center", behavior: "instant" });
    };
    const frame = requestAnimationFrame(bring);
    const timers = [150, 400].map((ms) => setTimeout(bring, ms));
    return () => {
      cancelAnimationFrame(frame);
      timers.forEach(clearTimeout);
    };
  }, [error]);
  // iPhone / iPad (iPadOS reports itself as a Mac with a touch screen)
  const [isIOS, setIsIOS] = React.useState(false);
  React.useEffect(() => {
    const ua = navigator.userAgent;
    setIsIOS(/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1));
  }, []);

  React.useEffect(() => {
    api.artists.list().then((list) => {
      setArtistIdentities(list || []);
      if (list && list.length > 0) {
        const def = list.find((i) => i.isDefault) || list[0];
        setSelectedIdentityId(def.id);
        setArtistName(def.artistName);
      } else {
        // No artist profile yet: start with the name used last time
        setArtistName((cur) => cur || rememberedArtist());
      }
    }).catch(() => setArtistName((cur) => cur || rememberedArtist()));
  }, []);

  const handleIdentityChange = (id: string) => {
    setSelectedIdentityId(id);
    if (id === "custom") {
      setArtistName("");
    } else {
      const found = artistIdentities.find((i) => i.id === id);
      if (found) {
        setArtistName(found.artistName);
      }
    }
  };

  const handleFileSelected = (selectedFile: File) => {
    // Validate audio file
    if (!isAudioFile(selectedFile)) {
      setError(`"${selectedFile.name}" isn't an audio file we can take. Choose an MP3, WAV, FLAC, AAC, M4A or OGG file.`);
      return;
    }

    if (selectedFile.size > 75 * 1024 * 1024) {
      setError("Audio files must be 75 MB or smaller");
      return;
    }

    setError(null);
    setFile(selectedFile);

    setTagNote(null);
    setTagArtist(null);

    // Auto-fill song title from filename if empty
    if (!songName || songName === autoTitle.current) {
      const cleanName = selectedFile.name.replace(/\.[^/.]+$/, "").replace(/_/g, " ");
      autoTitle.current = cleanName;
      setSongName(cleanName);
    }
    void fillFromTags(selectedFile);
  };

  /** Fills empty fields from the tags saved inside the song file */
  const fillFromTags = async (picked: File) => {
    const tags = await readSongTags(picked);
    const now = latest.current;
    if (now.file && now.file !== picked) return; // another song was picked meanwhile
    const filled: string[] = [];

    if (tags.title && (!now.songName.trim() || now.songName === autoTitle.current)) {
      autoTitle.current = tags.title;
      setSongName(tags.title);
      filled.push("title");
    }
    if (tags.artist) {
      const match = now.artistIdentities.find((i) => i.artistName.trim().toLowerCase() === tags.artist!.toLowerCase());
      if (match) {
        if (match.id !== now.selectedIdentityId) filled.push("artist");
        setSelectedIdentityId(match.id);
        setArtistName(match.artistName);
      } else if (
        !now.artistName.trim() ||
        (now.artistIdentities.length === 0 && now.artistName === rememberedArtist())
      ) {
        setArtistName(tags.artist);
        if (now.artistIdentities.length > 0) setSelectedIdentityId("custom");
        filled.push("artist");
      } else if (now.artistName.trim().toLowerCase() !== tags.artist.toLowerCase()) {
        // Keep their artist profile, but offer the name saved in the file
        setTagArtist(tags.artist);
      }
    }
    if (tags.album && !now.albumName.trim()) {
      setAlbumName(tags.album);
      filled.push("album");
    }
    if (tags.bpm && !now.bpm) {
      setBpm(String(tags.bpm));
      filled.push("BPM");
    }
    if (tags.key && !now.musicalKey.trim()) {
      setMusicalKey(tags.key.slice(0, 20));
      filled.push("key");
    }
    if (tags.picture && !now.artworkFile) {
      try {
        const art = await prepareImage(tags.picture);
        if (!latest.current.artworkFile) {
          setArtworkFile(art);
          setArtworkPreview(URL.createObjectURL(art));
          filled.push("artwork");
        }
      } catch {
        /* the cover inside the file couldn't be used; they can pick one */
      }
    }
    if (filled.length > 0) {
      const list = filled.length > 1 ? `${filled.slice(0, -1).join(", ")} and ${filled[filled.length - 1]}` : filled[0];
      setTagNote(`Filled in the ${list} from the song file. Change anything that's wrong.`);
    }
  };

  /** Saves the typed artist name for next time when there's no artist profile */
  const rememberArtist = () => {
    if (latest.current.artistIdentities.length > 0 && latest.current.selectedIdentityId !== "custom") return;
    try {
      localStorage.setItem(LAST_ARTIST_KEY, artistName.trim());
    } catch {
      /* storage unavailable */
    }
  };

  const pasteLink = async () => {
    setPasteHint(null);
    try {
      const text = (await navigator.clipboard.readText()).trim();
      if (!text) {
        setPasteHint("Nothing to paste. Copy your song's link first.");
        return;
      }
      setLinkUrl(text);
      setError(null);
    } catch {
      // The phone said no, or there was nothing to read
      setPasteHint("Couldn't paste. Press and hold the box, then tap Paste.");
      document.getElementById("track-link")?.focus();
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFileSelected(e.dataTransfer.files[0]);
    }
  };

  const linkInfo = linkUrl.trim() ? detectTrackLink(linkUrl) : null;

  /** "3:24" or "204" → seconds; blank → undefined. */
  const parseLength = (value: string): number | undefined | null => {
    const v = value.trim();
    if (!v) return undefined;
    const m = v.match(/^(\d{1,3}):([0-5]\d)$/);
    if (m) return Number(m[1]) * 60 + Number(m[2]);
    if (/^\d{1,4}$/.test(v)) return Number(v);
    return null;
  };

  const handleLinkSubmit = async () => {
    if (!linkInfo) {
      setError(`That link isn't supported. Use ${SUPPORTED_TRACK_LINK_LABELS.join(", ")}.`);
      return;
    }
    const seconds = parseLength(linkLength);
    if (seconds === null) {
      setError("Length should look like 3:24");
      return;
    }
    setIsSubmitting(true);
    setError(null);
    try {
      setUploadProgress("Adding your track…");
      const created = await api.tracks.createFromLink({
        url: linkInfo.url,
        songName: songName.trim(),
        artistName: artistName.trim(),
        albumName: albumName.trim() || undefined,
        explicitContent,
        durationSeconds: seconds,
      });
      await uploadArtwork(created.id);
      rememberArtist();
      setUploadProgress("Track added!");
      onSuccess(created.id);
    } catch (err: any) {
      setError(err?.message || "Couldn't add that link. Please try again.");
      setUploadProgress(null);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === "link") {
      if (!songName.trim() || !artistName.trim()) {
        setError("Song title and artist are required");
        return;
      }
      await handleLinkSubmit();
      return;
    }
    if (!file) {
      setError("Please select an audio file to upload");
      return;
    }
    if (!songName.trim()) {
      setError("Song title is required");
      return;
    }
    if (!artistName.trim()) {
      setError("Artist name is required");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    let createdTrackId: string | null = null;
    try {
      // Step 1: Request presigned upload URL from API (the file's fingerprint
      // lets the site stop the same file being uploaded twice)
      setUploadProgress("Getting ready to upload…");
      const sha256 = await fileSha256(file);
      const uploadIntent = await api.tracks.createUploadUrl({
        songName: songName.trim(),
        artistName: artistName.trim(),
        albumName: albumName.trim() || undefined,
        explicitContent,
        bpm: bpm ? parseInt(bpm, 10) : undefined,
        musicalKey: musicalKey.trim() || undefined,
        originalFilename: file.name,
        mimeType: audioMimeFor(file),
        fileSize: file.size,
        ...(sha256 ? { sha256 } : {}),
      });

      createdTrackId = uploadIntent.trackId;

      // Step 2: Upload the song straight to storage (with progress, and one
      // retry if a phone's connection drops)
      setUploadProgress(progressLabel("your song", 0));
      await putFile(uploadIntent.uploadUrl, file, audioMimeFor(file), (f) =>
        setUploadProgress(progressLabel("your song", f)),
      );

      // Step 3: Complete upload in API
      setUploadProgress("Finishing up…");
      await api.tracks.completeUpload(uploadIntent.trackId, uploadIntent.uploadIntentId);
      createdTrackId = null; // the track is saved now
      await uploadArtwork(uploadIntent.trackId);

      rememberArtist();
      setUploadProgress("Upload complete!");
      onSuccess(uploadIntent.trackId);
    } catch (err: any) {
      // Don't leave a half-made track stuck in the library; trying again makes a new one
      if (createdTrackId) api.tracks.delete(createdTrackId).catch(() => {});
      setUploadProgress(null);
      setError(err?.message || "An error occurred during upload. Please try again.");
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <InAppBrowserNotice reason="upload" />
      {/* Upload a file, or paste a link */}
      <div role="tablist" aria-label="How to add your track" className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-zinc-900 border border-zinc-800">
        {(
          [
            ["file", "Upload a file", <FileAudio key="f" className="h-4 w-4" />],
            ["link", "Paste a link", <Link2 key="l" className="h-4 w-4" />],
          ] as const
        ).map(([value, label, icon]) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={mode === value}
            onClick={() => {
              setMode(value);
              setError(null);
            }}
            disabled={isSubmitting}
            className={`inline-flex items-center justify-center gap-2 h-10 rounded-md text-sm font-semibold transition-colors ${
              mode === value ? "bg-violet-600 text-white" : "text-zinc-400 hover:text-zinc-100"
            }`}
          >
            {icon}
            {label}
          </button>
        ))}
      </div>

      {mode === "link" ? (
        <div className="space-y-2">
          <label htmlFor="track-link" className="block text-xs font-semibold text-zinc-300 uppercase tracking-wider">
            Link to your track *
          </label>
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400">
              {linkInfo ? (
                <PlatformIcon platform={linkInfo.platform} className="h-4 w-4" />
              ) : (
                <Link2 className="h-4 w-4" />
              )}
            </span>
            <Input
              id="track-link"
              value={linkUrl}
              onChange={(e) => {
                setLinkUrl(e.target.value);
                setPasteHint(null);
              }}
              placeholder="https://suno.com/song/… or a YouTube, Spotify, Apple Music link"
              className={canPaste ? "pl-9 pr-20" : "pl-9"}
              inputMode="url"
              autoComplete="off"
              disabled={isSubmitting}
            />
            {canPaste && (
              <button
                type="button"
                onClick={() => void pasteLink()}
                disabled={isSubmitting}
                className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex items-center gap-1 h-8 px-2.5 rounded-md bg-zinc-800 text-xs font-semibold text-zinc-200 hover:bg-zinc-700"
              >
                <ClipboardPaste className="h-3.5 w-3.5" /> Paste
              </button>
            )}
          </div>
          {pasteHint && <p className="text-xs text-amber-400">{pasteHint}</p>}
          {linkUrl.trim() ? (
            linkInfo ? (
              <p className="text-xs text-emerald-400 flex items-center gap-1.5">
                <CheckCircle2 className="h-3.5 w-3.5" /> {linkInfo.label} link
                {" · hosts open it on " + linkInfo.label + " when it's your turn"}
              </p>
            ) : (
              <p className="text-xs text-amber-400">That site isn't supported yet.</p>
            )
          ) : (
            <p className="text-xs text-zinc-500">
              Works with {SUPPORTED_TRACK_LINK_LABELS.slice(0, -1).join(", ")} and {SUPPORTED_TRACK_LINK_LABELS.slice(-1)[0]}.
            </p>
          )}
        </div>
      ) : !file ? (
        // A real <label> around the file input: the phone opens its own picker
        // directly (more reliable on iPhone than clicking a hidden input from code)
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          className={`flex flex-col items-center justify-center p-8 border-2 border-dashed rounded-lg cursor-pointer transition-colors ${
            isDragging
              ? "border-violet-500 bg-violet-950/20"
              : "border-zinc-700 bg-zinc-900/40 hover:border-zinc-500 hover:bg-zinc-900/70"
          }`}
        >
          <UploadCloud className="h-10 w-10 text-zinc-400 mb-3" />
          <p className="text-sm font-medium text-zinc-200">
            {isIOS ? "Tap to choose a song from Files" : "Click to upload or drag & drop audio file"}
          </p>
          <p className="text-xs text-zinc-500 mt-1">
            MP3, WAV, FLAC, AAC, M4A or OGG, up to 75 MB
          </p>
          {isIOS && (
            <p className="mt-3 max-w-xs text-center text-[11px] leading-snug text-violet-200/80">
              Tip: tap <span className="font-semibold">Browse</span> at the bottom of the picker to open the folder your songs are in,
              like <span className="font-semibold">Downloads</span>.
            </p>
          )}
          <input
            ref={fileInputRef}
            type="file"
            // iPhones and iPads get no type filter: Safari turns audio filters into
            // video ones and greys out MP3s (WebKit bug 242110). The file is checked
            // after it's picked instead.
            accept={isIOS ? undefined : AUDIO_ACCEPT}
            aria-label="Choose an audio file"
            className="sr-only"
            onChange={(e) => {
              const picked = e.target.files?.[0];
              e.target.value = ""; // so choosing the same file again still works
              if (picked) handleFileSelected(picked);
            }}
          />
        </label>
      ) : (
        <div className="flex items-center justify-between p-4 bg-zinc-900 border border-zinc-800 rounded-lg">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-violet-600/20 text-violet-400 rounded-md">
              <Music className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-medium text-zinc-100 truncate max-w-xs">
                {file.name}
              </p>
              <p className="text-xs text-zinc-400">
                {(file.size / (1024 * 1024)).toFixed(2)} MB
              </p>
            </div>
          </div>
          {!isSubmitting && (
            <button
              type="button"
              onClick={() => {
                setFile(null);
                setTagNote(null);
                setTagArtist(null);
              }}
              aria-label="Remove this song"
              className="p-2 -m-1 rounded-md text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      {mode === "file" && tagNote && (
        <p className="flex items-start gap-1.5 text-xs text-emerald-400">
          <Tags className="h-3.5 w-3.5 mt-0.5 shrink-0" />
          <span>{tagNote}</span>
        </p>
      )}

      {/* Metadata Fields */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div>
          <label className="block text-xs font-semibold text-zinc-300 uppercase tracking-wider mb-1.5">
            Song Title *
          </label>
          <Input
            value={songName}
            onChange={(e) => setSongName(e.target.value)}
            placeholder="e.g. Midnight Horizon"
            required
            disabled={isSubmitting}
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="block text-xs font-semibold text-zinc-300 uppercase tracking-wider">
              Artist / Identity *
            </label>
            {artistIdentities.length > 0 && (
              <select
                value={selectedIdentityId}
                onChange={(e) => handleIdentityChange(e.target.value)}
                className="text-[11px] bg-zinc-800 text-zinc-300 border border-zinc-700 rounded px-1.5 py-0.5 focus:outline-none focus:border-violet-500"
              >
                {artistIdentities.map((id) => (
                  <option key={id.id} value={id.id}>
                    {id.artistName} {id.isDefault ? "(Default)" : ""}
                  </option>
                ))}
                <option value="custom">+ Other / Custom Name</option>
              </select>
            )}
          </div>
          <Input
            value={artistName}
            onChange={(e) => {
              setArtistName(e.target.value);
              setSelectedIdentityId("custom");
            }}
            placeholder="e.g. Solar Echo"
            required
            disabled={isSubmitting}
          />
          {mode === "file" && tagArtist && tagArtist !== artistName && (
            <button
              type="button"
              onClick={() => {
                setArtistName(tagArtist);
                setSelectedIdentityId("custom");
                setTagArtist(null);
              }}
              className="mt-1.5 py-1 text-xs text-violet-300 hover:text-violet-200 text-left"
            >
              The file says &ldquo;{tagArtist}&rdquo;. Use that instead
            </button>
          )}
        </div>

        <div>
          <label className="block text-xs font-semibold text-zinc-300 uppercase tracking-wider mb-1.5">
            Album / EP (Optional)
          </label>
          <Input
            value={albumName}
            onChange={(e) => setAlbumName(e.target.value)}
            placeholder="e.g. Neon Nights EP"
            disabled={isSubmitting}
          />
        </div>

        {mode === "link" ? (
          <div>
            <label className="block text-xs font-semibold text-zinc-300 uppercase tracking-wider mb-1.5">
              Length (Optional)
            </label>
            <Input
              value={linkLength}
              onChange={(e) => setLinkLength(e.target.value)}
              placeholder="3:24"
              inputMode="numeric"
              disabled={isSubmitting}
            />
          </div>
        ) : (
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="block text-xs font-semibold text-zinc-300 uppercase tracking-wider mb-1.5">
              BPM (Optional)
            </label>
            <Input
              type="number"
              value={bpm}
              onChange={(e) => setBpm(e.target.value)}
              placeholder="128"
              disabled={isSubmitting}
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-zinc-300 uppercase tracking-wider mb-1.5">
              Key (Optional)
            </label>
            <Input
              value={musicalKey}
              onChange={(e) => setMusicalKey(e.target.value)}
              placeholder="F# min"
              disabled={isSubmitting}
            />
          </div>
        </div>
        )}
      </div>

      {/* Optional cover art */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => artworkInputRef.current?.click()}
          disabled={isSubmitting}
          aria-label={artworkFile ? "Change artwork" : "Add artwork"}
          className="h-16 w-16 shrink-0 overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 hover:border-violet-500 flex items-center justify-center text-zinc-500"
        >
          {artworkPreview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={artworkPreview} alt="" className="h-full w-full object-cover" />
          ) : (
            <Sparkles className="h-5 w-5" />
          )}
        </button>
        <div className="space-y-1">
          <p className="text-xs font-semibold text-zinc-300 uppercase tracking-wider">Artwork (Optional)</p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => artworkInputRef.current?.click()}
              disabled={isSubmitting}
              className="h-8 px-3 rounded-lg border border-zinc-700 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
            >
              {artworkFile ? "Change image" : "Choose image"}
            </button>
            {artworkFile && !isSubmitting && (
              <button
                type="button"
                onClick={() => {
                  setArtworkFile(null);
                  setArtworkPreview(null);
                }}
                className="h-8 px-2 text-xs text-zinc-400 hover:text-rose-300"
              >
                Remove
              </button>
            )}
          </div>
          <p className="text-[11px] text-zinc-500">{IMAGE_SIZE_HINT} Hosts see it while your track plays.</p>
        </div>
        <input
          ref={artworkInputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp,image/gif"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = "";
            if (f) void pickArtwork(f);
          }}
        />
      </div>

      <div className="flex items-center gap-2">
        <Checkbox
          id="explicit"
          checked={explicitContent}
          onChange={(e) => setExplicitContent(e.target.checked)}
          disabled={isSubmitting}
        />
        <label htmlFor="explicit" className="text-xs text-zinc-300 cursor-pointer">
          Explicit lyrics or content
        </label>
      </div>

      {uploadProgress && (
        <div className="flex items-center gap-2 text-xs text-violet-400 bg-violet-950/30 p-3 rounded-md border border-violet-900/50">
          <Loader2 className="h-4 w-4 animate-spin shrink-0" />
          <span>{uploadProgress}</span>
        </div>
      )}

      {error && (
        <div ref={errorRef} role="alert" className="flex items-center gap-2 p-3 bg-red-950/50 border border-red-800 rounded-md text-red-300 text-sm">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {extraFields}

      {/* Action Buttons */}
      <div className="flex items-center justify-end gap-3 pt-4 border-t border-zinc-800">
        {onCancel && (
          <Button
            type="button"
            variant="ghost"
            onClick={onCancel}
            disabled={isSubmitting}
          >
            Cancel
          </Button>
        )}
        <Button
          type="submit"
          variant="primary"
          isLoading={isSubmitting}
          disabled={(mode === "file" ? !file : !linkInfo) || !songName || !artistName}
        >
          {mode === "file" ? actionLabels?.file ?? "Upload Track" : actionLabels?.link ?? "Add Track"}
        </Button>
      </div>
    </form>
  );
};
