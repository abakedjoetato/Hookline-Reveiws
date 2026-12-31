"use client";

import * as React from "react";
import { Card, Button } from "@platform/ui";
import { Music, Radio, ArrowRight, Upload, ListOrdered, Headphones } from "lucide-react";
import Link from "next/link";
import { api } from "../lib/api";
import { useShared, SHARED_KEYS } from "../lib/shared-data";
import { PublicLiveSessionSummary, WeeklyTop3Response } from "@platform/types";
import { LiveStationCard } from "../components/LiveStationCard";
import { WeeklyTop3Card } from "../components/WeeklyTop3Card";
import { LiveSky } from "../components/LiveSky";
import { useRail, RailArrows } from "../components/Rail";

export default function HomePage() {
  // Shared with the LIVE menu in the top bar: one request, kept fresh every 15s
  const live = useShared<PublicLiveSessionSummary[]>(SHARED_KEYS.publicLives, () => api.liveSessions.getPublic(), {
    pollMs: 15_000,
  });
  const liveSessions = React.useMemo(() => live.data ?? [], [live.data]);
  const isLoading = live.loading;
  const [top3, setTop3] = React.useState<WeeklyTop3Response | null>(null);

  // Site-wide weekly Top 3
  const loadTop3 = React.useCallback(() => {
    api.charts.getWeeklyTop3().then(setTop3).catch(() => {});
  }, []);
  React.useEffect(loadTop3, [loadTop3]);


  const songsWaiting = liveSessions.reduce((n, s) => n + (s.queueCount ?? 0), 0);
  const liveRail = useRail();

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

        <div className="order-first lg:order-none">
          <LiveSky sessions={liveSessions} isLoading={isLoading} />
        </div>
      </section>

      {/* Live stations, as a row you can swipe through */}
      <section className="space-y-5">
        <SectionHeading
          eyebrow="On air"
          title="Live stations broadcasting now"
          action={
            <div className="flex items-center gap-3">
              <Link
                href="/hosts"
                className="text-xs sm:text-sm font-semibold text-violet-300 hover:text-violet-200 inline-flex items-center gap-1 min-h-[44px]"
              >
                View all ({liveSessions.length}) <ArrowRight className="h-3.5 w-3.5" />
              </Link>
              <RailArrows rail={liveRail} label="live stations" />
            </div>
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
          <div ref={liveRail.ref} className="qt-rail" aria-label="Live stations">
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

