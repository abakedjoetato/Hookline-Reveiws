"use client";

import * as React from "react";
import { ExternalLink, Link2, Music } from "lucide-react";
import {
  artistLinkLabel,
  detectArtistLinkPlatform,
  detectTrackLink,
  type ArtistLinkPlatform,
} from "@platform/validation";

/** Brand colours used only to tint the small platform chips. */
const PLATFORM_TINT: Record<string, string> = {
  SPOTIFY: "text-[#1DB954] bg-[#1DB954]/10 border-[#1DB954]/30 hover:bg-[#1DB954]/20",
  APPLE_MUSIC: "text-[#FA5C73] bg-[#FA5C73]/10 border-[#FA5C73]/30 hover:bg-[#FA5C73]/20",
  YOUTUBE: "text-[#FF4E45] bg-[#FF4E45]/10 border-[#FF4E45]/30 hover:bg-[#FF4E45]/20",
  YOUTUBE_MUSIC: "text-[#FF4E45] bg-[#FF4E45]/10 border-[#FF4E45]/30 hover:bg-[#FF4E45]/20",
  SOUNDCLOUD: "text-[#FF7A1A] bg-[#FF7A1A]/10 border-[#FF7A1A]/30 hover:bg-[#FF7A1A]/20",
  SUNO: "text-zinc-100 bg-zinc-100/10 border-zinc-100/25 hover:bg-zinc-100/20",
};
const DEFAULT_TINT = "text-violet-300 bg-violet-500/10 border-violet-500/30 hover:bg-violet-500/20";

export function SpotifyIcon({ className = "h-3 w-3" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M12 0C5.373 0 0 5.373 0 12s5.373 12 12 12 12-5.373 12-12S18.627 0 12 0zm5.503 17.308c-.215.353-.676.467-1.029.252-2.824-1.725-6.379-2.115-10.567-1.158-.403.092-.808-.16-.9-.562-.093-.404.159-.808.562-.901 4.585-1.048 8.52-.607 11.682 1.34.353.216.467.676.252 1.029zm1.47-3.262c-.27.44-.848.58-1.288.31-3.232-1.986-8.159-2.56-11.982-1.398-.497.151-1.03-.131-1.181-.628-.152-.497.131-1.03.628-1.181 4.372-1.327 9.803-.687 13.513 1.609.44.27.58.848.31 1.288zm.126-3.41c-3.876-2.302-10.27-2.514-13.985-1.386-.594.18-1.226-.154-1.407-.748-.18-.593.154-1.226.748-1.407 4.273-1.298 11.332-1.05 15.794 1.598.534.317.708 1.01.391 1.544-.318.533-1.011.708-1.541.399z" />
    </svg>
  );
}

export function AppleMusicIcon({ className = "h-3 w-3" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M17 2.5v12.2a3.3 3.3 0 1 1-2-3V6.3l-6 1.4v9a3.3 3.3 0 1 1-2-3V5.2L17 2.5z" />
    </svg>
  );
}

export function YouTubeIcon({ className = "h-3 w-3" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.6 12 3.6 12 3.6s-7.5 0-9.4.5A3 3 0 0 0 .5 6.2 31 31 0 0 0 0 12a31 31 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.5 9.4.5 9.4.5s7.5 0 9.4-.5a3 3 0 0 0 2.1-2.1A31 31 0 0 0 24 12a31 31 0 0 0-.5-5.8zM9.6 15.6V8.4l6.3 3.6-6.3 3.6z" />
    </svg>
  );
}

export function PlatformIcon({ platform, className }: { platform?: string | null; className?: string }) {
  switch (platform) {
    case "SPOTIFY":
      return <SpotifyIcon className={className} />;
    case "APPLE_MUSIC":
      return <AppleMusicIcon className={className} />;
    case "YOUTUBE":
    case "YOUTUBE_MUSIC":
      return <YouTubeIcon className={className} />;
    case "DIRECT_AUDIO":
      return <Music className={className} />;
    default:
      return <Link2 className={className} />;
  }
}

/**
 * Chip linking to an artist's Spotify, Apple Music or YouTube page.
 * Renders nothing when there is no link.
 */
export function ArtistLinkChip({
  url,
  artistName,
  size = "sm",
}: {
  url?: string | null;
  artistName?: string | null;
  size?: "xs" | "sm";
}) {
  if (!url) return null;
  const platform: ArtistLinkPlatform | null = detectArtistLinkPlatform(url);
  const label = artistLinkLabel(url);
  const tint = (platform && PLATFORM_TINT[platform]) || DEFAULT_TINT;
  const pad = size === "xs" ? "px-1.5 py-0.5 text-[10px] gap-1" : "px-2.5 py-1 text-xs gap-1.5";
  const icon = size === "xs" ? "h-2.5 w-2.5" : "h-3.5 w-3.5";
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={`inline-flex items-center rounded border font-semibold transition-colors shrink-0 ${pad} ${tint}`}
      title={artistName ? `Open ${artistName} on ${label}` : `Open on ${label}`}
    >
      <PlatformIcon platform={platform} className={icon} />
      <span>{size === "xs" ? "Artist" : `${label}`}</span>
      <ExternalLink className="h-2.5 w-2.5 opacity-60" />
    </a>
  );
}

/** Chip for a track submitted as a link, e.g. "Suno ↗". */
export function TrackLinkChip({
  url,
  size = "sm",
}: {
  url?: string | null;
  size?: "xs" | "sm";
}) {
  if (!url) return null;
  const info = detectTrackLink(url);
  const tint = (info && PLATFORM_TINT[info.platform]) || DEFAULT_TINT;
  const pad = size === "xs" ? "px-1.5 py-0.5 text-[10px] gap-1" : "px-2.5 py-1 text-xs gap-1.5";
  const icon = size === "xs" ? "h-2.5 w-2.5" : "h-3.5 w-3.5";
  return (
    <a
      href={info?.url ?? url}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => e.stopPropagation()}
      className={`inline-flex items-center rounded border font-semibold transition-colors shrink-0 ${pad} ${tint}`}
      title={`Open on ${info?.label ?? "the linked site"}`}
    >
      <PlatformIcon platform={info?.platform} className={icon} />
      <span>{info?.label ?? "Link"}</span>
      <ExternalLink className="h-2.5 w-2.5 opacity-60" />
    </a>
  );
}
