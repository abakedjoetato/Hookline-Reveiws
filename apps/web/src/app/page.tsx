"use client";

import * as React from "react";
import { Card, Button } from "@platform/ui";
import type { PublicLiveSessionDetail } from "@platform/types";
import { Music, Radio, ArrowRight, Upload, ListOrdered, Headphones, ChevronRight } from "lucide-react";
import Link from "next/link";
import { api } from "../lib/api";
import { PublicLiveSessionSummary, WeeklyTop3Response } from "@platform/types";
import { LiveStationCard } from "../components/LiveStationCard";
import { WeeklyTop3Card } from "../components/WeeklyTop3Card";
import { imageUrlForKey } from "../components/ImageUpload";

export default function HomePage() {
  const [liveSessions, setLiveSessions] = React.useState<PublicLiveSessionSummary[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [top3, setTop3] = React.useState<WeeklyTop3Response | null>(null);

  // Site-wide weekly Top 3
  const loadTop3 = React.useCallback(() => {
    api.charts.getWeeklyTop3().then(setTop3).catch(() => {});
  }, []);
  React.useEffect(loadTop3, [loadTop3]);

  React.useEffect(() => {
    const fetchLive = async () => {
      try {
        const data = await api.liveSessions.getPublic();
        setLiveSessions(data);
      } catch (err) {
        console.error("Failed to load live sessions", err);
      } finally {
        setIsLoading(false);
      }
    };
    fetchLive();
  }, []);

  // The station in the hero's "on air" panel, with the song it's playing
  const featured = liveSessions[0] ?? null;
  const [featuredDetail, setFeaturedDetail] = React.useState<PublicLiveSessionDetail | null>(null);
  const featuredId = featured?.id ?? null;
  React.useEffect(() => {
    if (!featuredId) return setFeaturedDetail(null);
    api.liveSessions
      .getPublicById(featuredId)
      .then(setFeaturedDetail)
      .catch(() => setFeaturedDetail(null));
  }, [featuredId]);

  const songsWaiting = liveSessions.reduce((n, s) => n + (s.queueCount ?? 0), 0);

  return (
    <div className="space-y-14 sm:space-y-20 pb-8">
      {/* Hero: the pitch on the left, what's on air right now on the right */}
      <section className="relative grid items-center gap-8 lg:gap-12 lg:grid-cols-[1.1fr_1fr] pt-4 sm:pt-10">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-20 top-0 -z-10 h-72 w-[min(40rem,90vw)] rounded-full bg-violet-600/20 blur-3xl"
        />
        <div className="space-y-6 text-center lg:text-left">
          <span className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-full glass border text-violet-200">
            <span className="qt-bars text-violet-300" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </span>
            Live Music Review Companion
          </span>

          <h1 className="text-4xl sm:text-6xl xl:text-7xl font-bold text-zinc-50 leading-[1.02]">
            Get your music played{" "}
            <span className="text-gradient bg-[length:200%_auto] animate-qt-shimmer [animation-duration:8s]">
              live on stream
            </span>
          </h1>

          <p className="text-sm sm:text-lg text-zinc-300 max-w-xl mx-auto lg:mx-0 leading-relaxed">
            Add your tracks once, by upload or by link, then submit them to streamers on Twitch, YouTube, Kick and TikTok. Join their stream to hear your song played and reviewed live.
          </p>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center lg:justify-start gap-3 max-w-md mx-auto sm:max-w-none lg:mx-0">
            <Link href="/hosts" className="w-full sm:w-auto">
              <Button variant="primary" size="lg" className="w-full sm:w-auto gap-2">
                <Radio className="h-4 w-4" /> Browse Live Stations
              </Button>
            </Link>
            <Link href="/library" className="w-full sm:w-auto">
              <Button variant="outline" size="lg" className="w-full sm:w-auto gap-2">
                <Music className="h-4 w-4" /> Manage Music Library
              </Button>
            </Link>
          </div>

          {/* Quick numbers */}
          <dl className="flex justify-center lg:justify-start gap-8 pt-2">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Live now</dt>
              <dd className="font-display text-3xl font-bold tabular-nums text-zinc-50">
                {isLoading ? "–" : liveSessions.length}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Songs in line</dt>
              <dd className="font-display text-3xl font-bold tabular-nums text-zinc-50">
                {isLoading ? "–" : songsWaiting}
              </dd>
            </div>
          </dl>
        </div>

        <OnAirPanel
          isLoading={isLoading}
          featured={featured}
          detail={featuredDetail}
          others={liveSessions.slice(1, 4)}
        />
      </section>

      {/* Live stations, as a row you can swipe through */}
      <section className="space-y-5">
        <SectionHeading
          eyebrow="On air"
          title="Live stations broadcasting now"
          action={
            <Link
              href="/hosts"
              className="text-xs sm:text-sm font-semibold text-violet-300 hover:text-violet-200 inline-flex items-center gap-1 min-h-[44px]"
            >
              View all ({liveSessions.length}) <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          }
        />

        {isLoading ? (
          <div className="qt-rail">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-80 rounded-2xl border glass animate-pulse" />
            ))}
          </div>
        ) : liveSessions.length === 0 ? (
          <Card className="text-center py-10 p-6 space-y-3">
            <Radio className="h-8 w-8 text-zinc-500 mx-auto" />
            <p className="text-sm font-semibold text-zinc-300">No one is live right now</p>
            <p className="text-xs text-zinc-400 max-w-sm mx-auto">
              Hosts show up here when they go live on their stream. Add your tracks now so you're ready.
            </p>
            <div className="pt-1">
              <Link href="/library">
                <Button variant="primary" size="sm">
                  Prepare Tracks in Library
                </Button>
              </Link>
            </div>
          </Card>
        ) : (
          <div className="qt-rail" aria-label="Live stations">
            {liveSessions.slice(0, 9).map((session) => (
              <LiveStationCard
                key={session.id}
                station={{
                  id: session.stationId || session.id,
                  stationName: session.stationName,
                  hostName: session.hostName,
                  slug: session.stationSlug || session.id,
                  primaryStreamingPlatform: session.primaryStreamingPlatform,
                  streamUrl: session.streamUrl || null,
                  description: null,
                  isLive: true,
                  liveSessionId: session.id,
                  liveTitle: session.liveTitle || null,
                  submissionsOpen: session.submissionsOpen,
                  paidSubmissionsOpen: session.paidSubmissionsOpen,
                  freeLineOpen: session.freeLineOpen,
                  queueCount: session.queueCount,
                  trusted: session.trusted,
                  rating: session.rating,
                  profileImageKey: session.profileImageKey,
                  bannerImageKey: session.bannerImageKey,
                }}
              />
            ))}
          </div>
        )}
      </section>

      {/* How it works, as a bento grid */}
      <section className="space-y-5">
        <SectionHeading
          eyebrow="How it works"
          title="From your library to their stream"
          subtitle="Your music is played on the host's live stream. This site is where you submit and track your place in line."
        />

        <div className="grid grid-cols-1 md:grid-cols-6 gap-4">
          <Card className="qt-lift md:col-span-3 md:row-span-2 relative overflow-hidden p-6 sm:p-8 flex flex-col justify-between gap-8">
            <div className="space-y-3">
              <StepMarker n="01" icon={<Upload className="h-4 w-4" />} />
              <h3 className="text-2xl font-bold text-zinc-50">Upload your music</h3>
              <p className="text-sm text-zinc-400 leading-relaxed max-w-md">
                Upload audio files or paste a link (YouTube, Spotify, Apple Music, SoundCloud, Suno and more) into your library once.
              </p>
            </div>
            {/* A little picture of a library */}
            <div aria-hidden="true" className="space-y-2">
              {["Midnight Drive", "Neon Static", "Paper Hearts"].map((t, i) => (
                <div
                  key={t}
                  className="flex items-center gap-3 rounded-xl border border-white/5 bg-zinc-950/50 p-2.5"
                  style={{ opacity: 1 - i * 0.22 }}
                >
                  <div className="h-9 w-9 rounded-lg bg-gradient-to-br from-violet-500 to-violet-800" />
                  <div className="flex-1 space-y-1.5">
                    <div className="h-2 w-28 rounded-full bg-zinc-600/70" />
                    <div className="h-2 w-16 rounded-full bg-zinc-700/70" />
                  </div>
                  <span className="qt-bars text-violet-400">
                    <span />
                    <span />
                    <span />
                  </span>
                </div>
              ))}
            </div>
          </Card>

          <Card className="qt-lift md:col-span-3 p-6 space-y-3">
            <StepMarker n="02" icon={<ListOrdered className="h-4 w-4" />} />
            <h3 className="text-xl font-bold text-zinc-50">Pick a station and a line</h3>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Find an active broadcaster. Choose standard free submission or unlock fast-track priority tiers.
            </p>
          </Card>

          <Card className="qt-lift md:col-span-3 p-6 space-y-3">
            <StepMarker n="03" icon={<Headphones className="h-4 w-4" />} />
            <h3 className="text-xl font-bold text-zinc-50">Hear it on their stream</h3>
            <p className="text-sm text-zinc-400 leading-relaxed">
              Join the host's stream on Twitch, YouTube, Kick or TikTok to hear your song played and reviewed. Your place in the queue updates here.
            </p>
          </Card>
        </div>
      </section>

      {/* Site-wide weekly Top 3 */}
      <WeeklyTop3Card data={top3} onRefresh={loadTop3} />
    </div>
  );
}

function SectionHeading({
  eyebrow,
  title,
  subtitle,
  action,
}: {
  eyebrow: string;
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-end justify-between gap-4">
      <div className="space-y-1.5">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-violet-300">{eyebrow}</p>
        <h2 className="text-2xl sm:text-4xl font-bold text-zinc-50">{title}</h2>
        {subtitle && <p className="text-sm text-zinc-400 max-w-2xl">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}

function StepMarker({ n, icon }: { n: string; icon: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3">
      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300 ring-1 ring-inset ring-violet-400/30 glow-sm">
        {icon}
      </span>
      <span className="font-mono text-xs font-bold text-zinc-500">{n}</span>
    </div>
  );
}

/** The hero's right side: who's on air and what they're playing. */
function OnAirPanel({
  isLoading,
  featured,
  detail,
  others,
}: {
  isLoading: boolean;
  featured: PublicLiveSessionSummary | null;
  detail: PublicLiveSessionDetail | null;
  others: PublicLiveSessionSummary[];
}) {
  if (isLoading) {
    return <div className="h-[22rem] rounded-3xl border glass animate-pulse" aria-hidden="true" />;
  }

  if (!featured) {
    return (
      <div className="relative overflow-hidden rounded-3xl border glass-blur p-6 sm:p-8 text-center space-y-4">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-zinc-800/80 text-zinc-500">
          <Radio className="h-7 w-7" />
        </div>
        <p className="font-display text-xl font-bold text-zinc-100">Nobody's on air right now</p>
        <p className="text-sm text-zinc-400 max-w-xs mx-auto">
          When a host goes live, you'll see their stream and the song playing right here.
        </p>
      </div>
    );
  }

  const photo = imageUrlForKey(featured.profileImageKey);
  const banner = imageUrlForKey(featured.bannerImageKey);
  const track = detail?.currentTrack ?? null;

  return (
    <div className="relative overflow-hidden rounded-3xl border glass-blur glow-sm">
      {/* Banner strip */}
      <div className="relative h-28 overflow-hidden">
        {banner ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={banner} alt="" className="h-full w-full object-cover" />
        ) : (
          <div
            aria-hidden="true"
            className="h-full w-full bg-[radial-gradient(120%_100%_at_0%_0%,var(--color-violet-500)_0%,transparent_60%),radial-gradient(100%_100%_at_100%_100%,var(--color-violet-400)_0%,transparent_55%)] opacity-70"
          />
        )}
        <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-zinc-900 to-transparent" />
        <div aria-hidden="true" className="qt-scan absolute inset-0" />
        <span className="absolute left-4 top-4 inline-flex items-center gap-1.5 rounded-full bg-live px-2.5 py-1 text-[11px] font-black uppercase tracking-wider text-white glow-live">
          <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" /> On air now
        </span>
      </div>

      <div className="relative space-y-5 px-5 pb-5 sm:px-6 sm:pb-6">
        <div className="-mt-8 flex items-end gap-3">
          <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl border-2 border-zinc-900 bg-gradient-to-br from-violet-500 to-violet-800 flex items-center justify-center text-xl font-black text-white">
            {photo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={photo} alt="" className="h-full w-full object-cover" />
            ) : (
              featured.stationName.charAt(0).toUpperCase()
            )}
          </div>
          <div className="min-w-0 pb-1">
            <p className="font-display text-lg font-bold text-zinc-50 truncate">{featured.stationName}</p>
            <p className="text-xs text-zinc-400 truncate">by {featured.hostName}</p>
          </div>
        </div>

        {/* Now playing */}
        <div className="rounded-2xl border border-white/5 bg-zinc-950/60 p-4">
          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-zinc-500">Now playing</p>
          {track ? (
            <div className="mt-2 flex items-center gap-3">
              <span className="qt-bars text-violet-400" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
              </span>
              <div className="min-w-0">
                <p className="font-semibold text-zinc-50 truncate text-glow">{track.songName}</p>
                <p className="text-xs text-zinc-400 truncate">{track.artistName}</p>
              </div>
            </div>
          ) : (
            <p className="mt-2 text-sm text-zinc-400">{featured.liveTitle || "Between songs"}</p>
          )}
          <p className="mt-3 text-xs text-zinc-500 tabular-nums">
            {featured.queueCount ?? 0} {featured.queueCount === 1 ? "song" : "songs"} waiting
          </p>
        </div>

        <Link href={`/${featured.stationSlug}`} className="block">
          <Button variant="primary" className="w-full gap-2 min-h-[48px]">
            Submit to this station <ArrowRight className="h-4 w-4" />
          </Button>
        </Link>

        {others.length > 0 && (
          <ul className="space-y-1 border-t border-white/5 pt-3">
            {others.map((s) => (
              <li key={s.id}>
                <Link
                  href={`/${s.stationSlug}`}
                  className="flex items-center gap-3 rounded-xl px-2 py-2 text-sm hover:bg-white/5 transition-colors"
                >
                  <span className="h-2 w-2 shrink-0 rounded-full bg-live animate-pulse" />
                  <span className="min-w-0 flex-1 truncate text-zinc-200">{s.stationName}</span>
                  <span className="text-xs text-zinc-500 tabular-nums">{s.queueCount ?? 0} in line</span>
                  <ChevronRight className="h-4 w-4 text-zinc-600" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
