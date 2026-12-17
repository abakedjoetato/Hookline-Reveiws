"use client";

import * as React from "react";
import { Card, Button } from "@platform/ui";
import {
  Radio,
  ExternalLink,
  Send,
  Sparkles,
  Copy,
  Check,
  Clock,
  ShieldCheck,
  ListMusic,
} from "lucide-react";
import Link from "next/link";
import { GOLD_RING, StarsDisplay, TopHostPlaque } from "./badges/Badges";
import { imageUrlForKey } from "./ImageUpload";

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
  maxTrackDurationSeconds?: number;
  explicitContentAllowed?: boolean;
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

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const isLive = station.isLive;
  const banner = imageUrlForKey(station.bannerImageKey);
  const photo = imageUrlForKey(station.profileImageKey);

  return (
    <Card
      className={`qt-lift group relative h-full overflow-hidden flex flex-col p-0 ${
        station.trusted ? `border-amber-400/70 ${GOLD_RING}` : ""
      }`}
    >
      {/* Banner: the station's own art, or a glow in the theme colours */}
      <div className="relative h-28 sm:h-32 overflow-hidden">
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
          className="absolute inset-0 bg-gradient-to-t from-zinc-900 via-zinc-900/30 to-transparent"
        />
        {isLive && <div aria-hidden="true" className="qt-scan absolute inset-0" />}

        <div className="absolute inset-x-3 top-3 flex items-center justify-between gap-2">
          {isLive ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-live px-2.5 py-1 text-[11px] font-black uppercase tracking-wider text-white glow-live">
              <span className="relative flex h-1.5 w-1.5">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
                <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-white" />
              </span>
              Live
            </span>
          ) : (
            <span className="inline-flex items-center rounded-full bg-zinc-950/70 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-zinc-400 backdrop-blur">
              Offline
            </span>
          )}
          <span className="rounded-full bg-zinc-950/70 px-2.5 py-1 text-[11px] font-semibold text-zinc-200 backdrop-blur">
            {getPlatformLabel(station.primaryStreamingPlatform)}
          </span>
        </div>
      </div>

      <div className="relative flex flex-1 flex-col gap-3 px-4 pb-4 sm:px-5 sm:pb-5">
        {/* Host photo overlapping the banner */}
        <div className="-mt-9 flex items-end justify-between gap-3">
          <div
            className={`h-16 w-16 shrink-0 overflow-hidden rounded-2xl border-2 border-zinc-900 bg-gradient-to-br from-violet-500 to-violet-800 flex items-center justify-center text-xl font-black text-white shadow-lg ${
              isLive ? "glow-sm" : ""
            }`}
          >
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo} alt="" className="h-full w-full object-cover" />
            ) : (
              station.stationName.charAt(0).toUpperCase()
            )}
          </div>
          {station.queueCount !== undefined && (
            <span
              className="mb-1 inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-zinc-950/60 px-2.5 py-1 text-[11px] font-semibold tabular-nums text-zinc-200"
              title="Songs waiting in this host's queue"
            >
              <ListMusic className="h-3.5 w-3.5 text-violet-300" /> {station.queueCount} in queue
            </span>
          )}
        </div>

        {/* Station Info */}
        <div className="min-w-0">
          {station.trusted && <TopHostPlaque size="xs" className="mb-1.5" />}
          <h3 className="text-lg font-bold text-zinc-50 line-clamp-1">
            {station.stationName}
          </h3>
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-xs sm:text-sm font-medium text-zinc-400">
              by <span className="text-violet-300">{station.hostName}</span>
            </p>
            {station.rating && station.rating.count > 0 && (
              <StarsDisplay rating={station.rating} size="xs" />
            )}
          </div>
        </div>

        {/* What's on: the live title, or the station description */}
        {isLive && station.liveTitle ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-white/5 bg-zinc-950/50 px-3 py-2">
            <span className="qt-bars text-live" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            <p className="min-w-0 flex-1 text-xs text-zinc-300 line-clamp-1">
              {station.liveTitle}
            </p>
          </div>
        ) : (
          <p className="text-xs text-zinc-400 line-clamp-2 leading-relaxed">
            {station.description || "Official broadcaster station on TheQueue."}
          </p>
        )}

        {/* Submissions & Specs Flags */}
        <div className="flex items-center gap-1.5 flex-wrap text-xs">
          {isLive ? (
            <>
              {station.submissionsOpen ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 text-[11px] font-semibold">
                  <Send className="h-3 w-3" /> Submissions Open
                </span>
              ) : (
                <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-400 text-[11px] font-semibold">
                  Submissions Closed
                </span>
              )}

              {station.paidSubmissionsOpen && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/20 text-[11px] font-semibold">
                  <Sparkles className="h-3 w-3" /> Priority Line
                </span>
              )}
            </>
          ) : (
            <>
              {station.maxTrackDurationSeconds && (
                <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400">
                  <Clock className="h-3 w-3 text-zinc-500" /> Max{" "}
                  {Math.floor(station.maxTrackDurationSeconds / 60)}m
                </span>
              )}
              {station.explicitContentAllowed !== undefined && (
                <span className="inline-flex items-center gap-1 text-[11px] text-zinc-400 ml-2">
                  <ShieldCheck className="h-3 w-3 text-zinc-500" />{" "}
                  {station.explicitContentAllowed ? "Explicit Allowed" : "Clean Only"}
                </span>
              )}
            </>
          )}
          <span className="text-[11px] font-mono text-zinc-500">/{station.slug}</span>
        </div>

        {/* Card Actions */}
        <div className="mt-auto pt-3 flex items-center gap-2">
          <Link href={`/${station.slug}`} className="flex-1">
            <Button
              variant={isLive ? "primary" : "secondary"}
              size="sm"
              className={`w-full gap-1.5 min-h-[44px] ${isLive ? "font-bold" : "text-zinc-200"}`}
            >
              <Radio className="h-4 w-4" />
              {isLive ? "Submit & see the queue" : "Visit station"}
            </Button>
          </Link>

          <Button
            variant="outline"
            size="sm"
            onClick={handleCopyLink}
            title="Copy Station Link"
            aria-label="Copy station link"
            className="min-h-[44px] min-w-[44px] px-2 text-zinc-400 hover:text-zinc-200"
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
              aria-label="Open broadcast stream in new tab"
              className="flex items-center justify-center min-h-[44px] min-w-[44px] rounded-lg border border-white/10 bg-zinc-800/80 hover:bg-zinc-700 text-zinc-300 hover:text-white transition-colors"
              title="Watch External Stream"
            >
              <ExternalLink className="h-4 w-4" />
            </a>
          )}
        </div>
      </div>
    </Card>
  );
};
