"use client";

import * as React from "react";
import { Card, Button } from "@platform/ui";
import {
  ExternalLink,
  Send,
  Copy,
  Check,
  Clock,
  ShieldCheck,
  ListMusic,
} from "lucide-react";
import Link from "next/link";
import { GOLD_RING, StarsDisplay, TopHostPlaque } from "./badges/Badges";
import { imageUrlForKey } from "./ImageUpload";
import { shareLink } from "@/lib/share";
import { fromNow, showTime, useViewerTimeZone } from "@/lib/viewer-time-zone";
import { LineFan } from "@/components/queue-lines/LineFan";

export interface StationCardData {
  id: string;
  stationName: string;
  hostName: string;
  slug: string;
  primaryStreamingPlatform: string;
  streamUrl?: string | null;
  description?: string | null;
  isLive: boolean;
  liveSessionId?: string | null;
  liveTitle?: string | null;
  submissionsOpen?: boolean;
  paidSubmissionsOpen?: boolean;
  freeLineOpen?: boolean;
  /** The host's own lines in this live */
  lines?: import("@platform/types").PublicLine[];
  maxTrackDurationSeconds?: number;
  explicitContentAllowed?: boolean;
  /** When an offline host is on next, from their schedule */
  nextLiveAt?: string | null;
  /** Songs waiting in the station's queue */
  queueCount?: number;
  /** Trusted host: gold ring and Top Host plaque */
  trusted?: boolean;
  rating?: import("@platform/types").HostRatingSummary;
  /** Station photo and banner (picture keys) */
  profileImageKey?: string | null;
  bannerImageKey?: string | null;
}

interface LiveStationCardProps {
  station: StationCardData;
}

export const LiveStationCard: React.FC<LiveStationCardProps> = ({ station }) => {
  const [copied, setCopied] = React.useState(false);
  const [zone] = useViewerTimeZone();

  const getPlatformLabel = (platform: string) => {
    switch (platform) {
      case "TWITCH":
        return "Twitch";
      case "YOUTUBE":
        return "YouTube";
      case "TIKTOK":
        return "TikTok";
      case "KICK":
        return "Kick";
      default:
        return platform;
    }
  };

  const handleCopyLink = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const url =
      typeof window !== "undefined"
        ? `${window.location.origin}/${station.slug}`
        : `/${station.slug}`;

    if ((await shareLink(url, station.stationName)) === "copied") {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const isLive = station.isLive;
  const banner = imageUrlForKey(station.bannerImageKey);
  const photo = imageUrlForKey(station.profileImageKey);
  const href = `/${station.slug}`;

  // Built like a live channel tile: the whole card opens the station, the
  // LIVE stamp and the songs-in-line count sit on the banner like a stream
  // thumbnail's live and viewer-count chips, and the small buttons (copy
  // link, open stream) sit above the card's link so they still work.
  return (
    <Card
      className={`qt-lift group relative h-full overflow-hidden flex flex-col p-0 has-[.qt-card-link:focus-visible]:ring-2 has-[.qt-card-link:focus-visible]:ring-violet-400 ${
        station.trusted ? `border-amber-400/70 ${GOLD_RING}` : ""
      }`}
    >
      {/* Banner: the station's own art, or a glow in the theme colours */}
      <div className="relative aspect-[16/6] overflow-hidden bg-zinc-950">
        {banner ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={banner}
            alt=""
            className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105"
          />
        ) : (
          <div
            aria-hidden="true"
            className="h-full w-full bg-[radial-gradient(120%_90%_at_10%_0%,var(--color-violet-500)_0%,transparent_60%),radial-gradient(90%_90%_at_100%_100%,var(--color-violet-400)_0%,transparent_55%)] opacity-60"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-zinc-900/90 via-transparent to-zinc-950/30"
        />

        {/* Top: live or offline stamp, and the platform */}
        <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2">
          {isLive ? (
            <span className="inline-flex items-center gap-1.5 rounded-[4px] bg-live px-2 py-0.5 text-xs font-bold uppercase tracking-wider text-white">
              <span className="relative flex h-1.5 w-1.5" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-white" />
              </span>
              Live
            </span>
          ) : (
            <span className="inline-flex items-center rounded-[4px] bg-black/70 px-2 py-0.5 text-xs font-bold uppercase tracking-wider text-zinc-300">
              Offline
            </span>
          )}
          <span className="rounded-[4px] bg-black/70 px-2 py-0.5 text-xs font-semibold text-white">
            {getPlatformLabel(station.primaryStreamingPlatform)}
          </span>
        </div>

        {/* Bottom: songs waiting, read at a glance like a viewer count */}
        {station.queueCount !== undefined && (
          <span
            className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-[4px] bg-black/75 px-2 py-0.5 text-xs font-semibold tabular-nums text-white"
            title="Songs waiting in this host's queue"
          >
            <ListMusic className="h-3 w-3" aria-hidden="true" />
            {station.queueCount} in line
          </span>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-3 px-4 pb-4 sm:px-5 sm:pb-5">
        {/* Host photo overlapping the banner, then who it is */}
        <div className="-mt-8 flex items-end gap-3">
          <div
            className={`relative h-16 w-16 shrink-0 overflow-hidden rounded-2xl border-4 border-zinc-900 bg-gradient-to-br from-violet-500 to-violet-800 flex items-center justify-center text-xl font-black text-white shadow-lg ${
              isLive ? "ring-2 ring-live" : ""
            }`}
          >
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo} alt="" className="h-full w-full object-cover" />
            ) : (
              station.stationName.charAt(0).toUpperCase()
            )}
          </div>
          <div className="min-w-0 flex-1 pb-0.5">
            {station.trusted && <TopHostPlaque size="xs" className="mb-1" />}
            <h3 className="text-lg font-bold leading-tight text-zinc-50 line-clamp-1">
              {station.stationName}
            </h3>
            <div className="flex items-center gap-2 flex-wrap">
              <p className="text-xs sm:text-sm font-medium text-zinc-400 line-clamp-1">
                by <span className="text-zinc-200">{station.hostName}</span>
              </p>
              {station.rating && station.rating.count > 0 && (
                <StarsDisplay rating={station.rating} size="xs" />
              )}
            </div>
          </div>
        </div>

        {/* What's on: the live title, or the station's own description */}
        {isLive && station.liveTitle ? (
          <div className="flex items-center gap-2.5 rounded-lg border border-white/5 bg-zinc-950/50 px-3 py-2">
            <span className="qt-bars text-live" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            <p className="min-w-0 flex-1 text-xs text-zinc-300 line-clamp-1">
              {station.liveTitle}
            </p>
          </div>
        ) : station.description ? (
          <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">{station.description}</p>
        ) : null}

        {/* When to come back */}
        {!isLive && station.nextLiveAt && (
          <p className="flex items-center gap-2 text-sm font-semibold text-zinc-100">
            <Clock className="h-4 w-4 shrink-0 text-violet-300" aria-hidden="true" />
            Next live {showTime(station.nextLiveAt, zone)}
            <span className="font-normal text-zinc-400">{fromNow(station.nextLiveAt)}</span>
          </p>
        )}

        {/* The host's lines, with what each costs */}
        {isLive && station.lines && <LineFan lines={station.lines} />}

        {/* Can I send a song? Then copy link and open stream, which sit above
            the card's link so they still work */}
        <div className="mt-auto flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            {isLive ? (
              <>
                {station.submissionsOpen ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-xs font-semibold">
                    <Send className="h-3 w-3" aria-hidden="true" /> Submissions open
                  </span>
                ) : (
                  <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400 text-xs font-semibold">
                    Submissions closed
                  </span>
                )}
              </>
            ) : (
              <>
                {station.maxTrackDurationSeconds ? (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-800/80 text-xs font-medium text-zinc-300">
                    <Clock className="h-3 w-3 text-zinc-500" aria-hidden="true" /> Max{" "}
                    {Math.floor(station.maxTrackDurationSeconds / 60)}m
                  </span>
                ) : null}
                {station.explicitContentAllowed !== undefined && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-zinc-800/80 text-xs font-medium text-zinc-300">
                    <ShieldCheck className="h-3 w-3 text-zinc-500" aria-hidden="true" />{" "}
                    {station.explicitContentAllowed ? "Explicit allowed" : "Clean only"}
                  </span>
                )}
              </>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={handleCopyLink}
              title="Copy station link"
              aria-label={`Copy ${station.stationName}'s link`}
              className="relative z-10 min-h-[44px] min-w-[44px] px-2 text-zinc-400 hover:text-zinc-200"
            >
              {copied ? (
                <Check className="h-4 w-4 text-emerald-400" />
              ) : (
                <Copy className="h-4 w-4" />
              )}
            </Button>

            {station.streamUrl && (
              <a
                href={station.streamUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Watch ${station.hostName} on ${getPlatformLabel(station.primaryStreamingPlatform)} (opens in a new tab)`}
                className="relative z-10 flex items-center justify-center min-h-[44px] min-w-[44px] rounded-lg border border-white/10 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 hover:text-white transition-colors"
                title="Watch the stream"
              >
                <ExternalLink className="h-4 w-4" />
              </a>
            )}
          </div>
        </div>
      </div>

      {/* The card's link: its own layer over the whole card, so it doesn't
          depend on how a browser treats the clipped station name */}
      <Link
        href={href}
        aria-label={`Open ${station.stationName}`}
        className="qt-card-link absolute inset-0 z-[1] rounded-2xl focus-visible:outline-none"
      />
    </Card>
  );
};
