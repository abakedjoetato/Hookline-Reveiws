"use client";

import * as React from "react";
import { Card, Button } from "@platform/ui";
import { Music, Radio, ArrowRight } from "lucide-react";
import Link from "next/link";
import { api } from "../lib/api";
import { useShared, SHARED_KEYS } from "../lib/shared-data";
import { PublicLiveSessionSummary, WeeklyTop3Response } from "@platform/types";
import { LiveStationCard } from "../components/LiveStationCard";
import { WeeklyTop3Card } from "../components/WeeklyTop3Card";
import { LiveSky } from "../components/LiveSky";
import { useRail, RailArrows } from "../components/Rail";
import { HowItRuns } from "../components/queue-lines/HowItRuns";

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
          title="Live now"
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
                  lines: session.lines,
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

      {/* How it works: one line, three stops */}
      <section className="space-y-8">
        <SectionHeading
          title="From your library to their stream"
          subtitle="The music plays on the host's own live stream. Here you send it in and watch your place."
        />
        <HowItRuns />
      </section>

      {/* Site-wide weekly Top 3 */}
      <WeeklyTop3Card data={top3} onRefresh={loadTop3} />
    </div>
  );
}

function SectionHeading({
  title,
  subtitle,
  action,
}: {
  title: string;
  subtitle?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-end justify-between gap-4">
      <div className="space-y-1.5">
        <h2 className="text-2xl sm:text-4xl font-bold text-zinc-50">{title}</h2>
        {subtitle && <p className="text-base text-zinc-300 max-w-2xl">{subtitle}</p>}
      </div>
      {action}
    </div>
  );
}
