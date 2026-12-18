"use client";

import { IMAGE_SIZE_HINT } from "@/lib/image-limits";
import { prepareImage, progressLabel, putFile } from "@/lib/upload";
import * as React from "react";
import { ImagePlus, Loader2, Trash2, Upload } from "lucide-react";

const ACCEPT = "image/png,image/jpeg,image/webp,image/gif";

export interface UploadTarget {
  /** Where the browser PUTs the file. */
  uploadUrl: string;
  /** Value to hand back to the caller once the file is up (a URL or storage key). */
  result: string;
  /** Optional step after the PUT (e.g. telling the API the upload finished). */
  finish?: () => Promise<void>;
}

interface ImageUploadProps {
  /** Current picture to preview, if any. */
  value: string | null | undefined;
  /** Asks the API where to upload this file. */
  getTarget: (file: File) => Promise<UploadTarget>;
  /** Called with UploadTarget.result after a successful upload, or null on remove. */
  onChange: (result: string | null, previewUrl: string | null) => void;
  shape?: "circle" | "square" | "banner";
  label?: string;
  disabled?: boolean;
  allowRemove?: boolean;
  /** Just the clickable thumbnail (for list rows). */
  compact?: boolean;
  /** Override accepted types, e.g. to allow SVG or ICO for logos. */
  accept?: string;
}

/**
 * Pick a picture from the device and upload it straight to storage.
 * Shows a local preview immediately so the person sees what they chose.
 */
export function ImageUpload({
  value,
  getTarget,
  onChange,
  shape = "square",
  label = "picture",
  disabled,
  allowRemove = true,
  compact = false,
  accept = ACCEPT,
}: ImageUploadProps) {
  const inputRef = React.useRef<HTMLInputElement>(null);
  const [preview, setPreview] = React.useState<string | null>(value || null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [progress, setProgress] = React.useState<number | null>(null);
  const errorRef = React.useRef<HTMLElement>(null);
  const [nudge, setNudge] = React.useState(0);

  // Keep the problem message on screen: slide it left if it would run past
  // the right edge of a narrow phone, then bring it into view
  React.useLayoutEffect(() => {
    const el = errorRef.current;
    if (!error || !el) {
      setNudge(0);
      return;
    }
    const r = el.getBoundingClientRect();
    const left = r.left - nudge;
    const over = left + r.width - (window.innerWidth - 8);
    setNudge(over > 0 ? -Math.min(over, Math.max(0, left - 8)) : 0);
    el.scrollIntoView({ block: "nearest", inline: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);

  React.useEffect(() => {
    if (!busy) setPreview(value || null);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = () => inputRef.current?.click();

  const handleFile = async (picked: File) => {
    setError(null);
    setBusy(true);
    setProgress(null);
    try {
      // Big phone photos, HEIC photos and odd file types are converted first
      const file = await prepareImage(picked, accept.split(","));
      const local = URL.createObjectURL(file);
      setPreview(local);
      const target = await getTarget(file);
      await putFile(target.uploadUrl, file, file.type, setProgress);
      if (target.finish) await target.finish();
      onChange(target.result, local);
    } catch (err: any) {
      setError(err?.message || "Upload failed. Try again.");
      setPreview(value || null);
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const frame =
    shape === "circle"
      ? "h-20 w-20 rounded-full"
      : shape === "banner"
        ? "h-24 w-full rounded-xl"
        : "h-20 w-20 rounded-xl";

  const fileInput = (
    <input
      ref={inputRef}
      type="file"
      accept={accept}
      className="hidden"
      onChange={(e) => {
        const f = e.target.files?.[0];
        e.target.value = "";
        if (f) handleFile(f);
      }}
    />
  );

  if (compact) {
    return (
      <span className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
        <button
          type="button"
          onClick={pick}
          disabled={disabled || busy}
          title={error ?? (preview ? `Change ${label}` : `Add ${label}`)}
          aria-label={preview ? `Change ${label}` : `Add ${label}`}
          className={`relative h-11 w-11 overflow-hidden rounded-lg border bg-zinc-900 transition-colors group ${
            error ? "border-rose-500" : "border-zinc-700 hover:border-violet-500"
          }`}
        >
          {preview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="h-full w-full flex items-center justify-center text-zinc-500 group-hover:text-violet-300">
              <ImagePlus className="h-4 w-4" />
            </span>
          )}
          {busy && (
            <span className="absolute inset-0 bg-black/60 flex items-center justify-center">
              <Loader2 className="h-4 w-4 animate-spin text-white" />
            </span>
          )}
        </button>
        {error && (
          // Phones can't hover to read the button's tooltip, so show the problem
          <button
            ref={errorRef as React.RefObject<HTMLButtonElement>}
            type="button"
            role="alert"
            onClick={() => setError(null)}
            style={nudge ? { transform: `translateX(${nudge}px)` } : undefined}
            className="absolute left-0 top-full mt-1 z-20 w-56 max-w-[calc(100vw-1rem)] rounded-lg border border-rose-500/40 bg-zinc-950 p-2 text-left text-[11px] text-rose-300 shadow-lg"
          >
            {error} <span className="text-zinc-500">(tap to close)</span>
          </button>
        )}
        {fileInput}
      </span>
    );
  }

  return (
    <div className={`flex ${shape === "banner" ? "flex-col" : "items-center"} gap-3`}>
      <button
        type="button"
        onClick={pick}
        disabled={disabled || busy}
        aria-label={preview ? `Change ${label}` : `Upload ${label}`}
        className={`${frame} relative shrink-0 overflow-hidden border border-zinc-700 bg-zinc-900 hover:border-violet-500 transition-colors group`}
      >
        {preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt="" className="h-full w-full object-cover" />
        ) : (
          <span className="h-full w-full flex items-center justify-center text-zinc-500 group-hover:text-violet-300">
            <ImagePlus className="h-6 w-6" />
          </span>
        )}
        {busy && (
          <span className="absolute inset-0 bg-black/60 flex items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-white" />
          </span>
        )}
      </button>

      <div className="space-y-1.5 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={pick}
            disabled={disabled || busy}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-700 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
          >
            <Upload className="h-3.5 w-3.5" /> {preview ? "Change" : "Upload"} {label}
          </button>
          {allowRemove && preview && !busy && (
            <button
              type="button"
              onClick={() => {
                setPreview(null);
                onChange(null, null);
              }}
              disabled={disabled}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg text-xs font-semibold text-zinc-400 hover:text-rose-300 hover:bg-rose-950/40"
            >
              <Trash2 className="h-3.5 w-3.5" /> Remove
            </button>
          )}
        </div>
        <p className="text-[11px] text-zinc-500" aria-live="polite">
          {busy ? progressLabel(label, progress) : IMAGE_SIZE_HINT}
        </p>
        {error && (
          <p ref={errorRef as React.RefObject<HTMLParagraphElement>} role="alert" className="text-[11px] text-rose-400">
            {error}
          </p>
        )}
      </div>

      {fileInput}
    </div>
  );
}

/** Helper for the shared picture endpoint (profile, artist, station). */
export function pictureTarget(
  api: { media: { createImageUploadUrl: (d: any) => Promise<{ uploadUrl: string; objectKey: string; imageUrl: string }> } },
  purpose: "avatar" | "artist" | "station-profile" | "station-banner" | "submission-artwork" | "badge" | "event-poster" | "song-wars",
  use: "url" | "key",
) {
  return async (file: File): Promise<UploadTarget> => {
    const t = await api.media.createImageUploadUrl({ purpose, mimeType: file.type, fileSize: file.size });
    return { uploadUrl: t.uploadUrl, result: use === "url" ? t.imageUrl : t.objectKey };
  };
}

/** Public URL for a stored picture key (profile/artist/station). */
export function imageUrlForKey(key: string | null | undefined): string | null {
  return key ? `/api/v1/media/image/${key}` : null;
}

/** Upload target for a track's artwork (uses the track artwork endpoints). */
export function trackArtworkTarget(
  api: {
    tracks: {
      createArtworkUploadUrl: (id: string, d: { originalFilename: string; mimeType: string; fileSize: number }) => Promise<{ artworkUploadIntentId: string; uploadUrl: string }>;
      completeArtworkUpload: (id: string, intentId: string) => Promise<unknown>;
    };
  },
  trackId: string,
) {
  return async (file: File): Promise<UploadTarget> => {
    const t = await api.tracks.createArtworkUploadUrl(trackId, {
      originalFilename: file.name,
      mimeType: file.type,
      fileSize: file.size,
    });
    return {
      uploadUrl: t.uploadUrl,
      result: trackId,
      finish: async () => {
        await api.tracks.completeArtworkUpload(trackId, t.artworkUploadIntentId);
      },
    };
  };
}
