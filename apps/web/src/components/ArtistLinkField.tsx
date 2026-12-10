"use client";

import * as React from "react";
import { CheckCircle2 } from "lucide-react";
import {
  ARTIST_LINK_PLATFORMS,
  detectArtistLinkPlatform,
  type ArtistLinkPlatform,
} from "@platform/validation";
import { PlatformIcon } from "./MusicLink";

/** Returns an error message, or null when the link is empty or valid for the platform. */
export function artistLinkError(url: string, platform: ArtistLinkPlatform): string | null {
  if (!url.trim()) return null;
  const detected = detectArtistLinkPlatform(url);
  const label = ARTIST_LINK_PLATFORMS.find((p) => p.value === platform)!.label;
  if (!detected) return "Use a Spotify, Apple Music or YouTube link";
  if (detected !== platform) return `That looks like a ${ARTIST_LINK_PLATFORMS.find((p) => p.value === detected)!.label} link, not ${label}`;
  return null;
}

/**
 * Lets an artist link their Spotify, Apple Music or YouTube page.
 * Pasting a recognisable link switches the platform automatically.
 */
export function ArtistLinkField({
  value,
  onChange,
  disabled,
  compact,
}: {
  value: string;
  onChange: (url: string) => void;
  disabled?: boolean;
  compact?: boolean;
}) {
  const [platform, setPlatform] = React.useState<ArtistLinkPlatform>(
    () => detectArtistLinkPlatform(value) ?? "SPOTIFY",
  );

  // Follow the link when it clearly belongs to another platform
  React.useEffect(() => {
    const detected = detectArtistLinkPlatform(value);
    if (detected && detected !== platform) setPlatform(detected);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  const current = ARTIST_LINK_PLATFORMS.find((p) => p.value === platform)!;
  const error = artistLinkError(value, platform);
  const valid = Boolean(value.trim()) && !error;

  return (
    <div className="space-y-2">
      <div role="radiogroup" aria-label="Artist page platform" className="flex gap-1.5 flex-wrap">
        {ARTIST_LINK_PLATFORMS.map((p) => (
          <button
            key={p.value}
            type="button"
            role="radio"
            aria-checked={platform === p.value}
            disabled={disabled}
            onClick={() => setPlatform(p.value)}
            className={`inline-flex items-center gap-1.5 rounded-md border font-semibold transition-colors ${
              compact ? "h-7 px-2 text-[11px]" : "h-8 px-3 text-xs"
            } ${
              platform === p.value
                ? "border-violet-500 bg-violet-500/15 text-violet-100"
                : "border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-700"
            }`}
          >
            <PlatformIcon platform={p.value} className="h-3.5 w-3.5" />
            {p.label}
          </button>
        ))}
      </div>
      <input
        type="url"
        inputMode="url"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={current.placeholder}
        disabled={disabled}
        aria-invalid={Boolean(error)}
        aria-label={`${current.label} artist link`}
        className={`w-full bg-zinc-950 border rounded-lg px-3 text-zinc-100 placeholder-zinc-500 focus:outline-none ${
          compact ? "py-1.5 text-xs" : "h-10 text-sm"
        } ${error ? "border-amber-600 focus:border-amber-500" : "border-zinc-800 focus:border-violet-500"}`}
      />
      {error ? (
        <p className="text-[11px] text-amber-400">{error}</p>
      ) : valid ? (
        <p className="text-[11px] text-emerald-400 flex items-center gap-1">
          <CheckCircle2 className="h-3 w-3" /> {current.label} page linked
        </p>
      ) : null}
    </div>
  );
}
