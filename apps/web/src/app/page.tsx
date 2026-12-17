"use client";

import * as React from "react";
import { Card, Button } from "@platform/ui";
import { Music, Radio, ArrowRight } from "lucide-react";
import Link from "next/link";
import { api } from "../lib/api";
import { PublicLiveSessionSummary, WeeklyTop3Response } from "@platform/types";
import { LiveStationCard } from "../components/LiveStationCard";
import { WeeklyTop3Card } from "../components/WeeklyTop3Card";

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

  return (
    <div className="space-y-12 sm:space-y-16 pb-8">
      {/* Hero Section */}
      <section className="relative text-center py-8 sm:py-14 md:py-18 max-w-4xl mx-auto space-y-5 px-2">
        {/* soft light behind the headline */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-1/2 -z-10 h-64 w-[min(42rem,90vw)] -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet-600/20 blur-3xl"
        />
        <div className="flex justify-center">
          <span className="inline-flex items-center gap-2 px-3.5 py-1.5 text-xs font-semibold rounded-full glass border text-violet-200 shadow-[0_0_24px_-8px_rgb(139_92_246/0.8)]">
            <span className="qt-bars text-cyan-300" aria-hidden="true">
              <span />
              <span />
              <span />
              <span />
            </span>
            Live Music Review Companion
          </span>
        </div>

        <h1 className="text-4xl sm:text-5xl md:text-7xl font-bold tracking-tight text-zinc-50 leading-[1.05]">
          Submit Music Directly to{" "}
          <span className="text-gradient bg-[length:200%_auto] animate-qt-shimmer [animation-duration:8s]">
            Broadcaster Queues
          </span>
        </h1>

        <p className="text-sm sm:text-base md:text-lg text-zinc-300 max-w-2xl mx-auto leading-relaxed">
          Add your tracks once, by upload or by link, then submit them to streamers on Twitch, YouTube, Kick and TikTok. Join their stream to hear your song played and reviewed live.
        </p>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-center gap-3 pt-4 max-w-md mx-auto sm:max-w-none">
          <Link href="/library" className="w-full sm:w-auto">
            <Button
              variant="primary"
              size="lg"
              className="w-full sm:w-auto gap-2"
            >
              <Music className="h-4 w-4" /> Manage Music Library
            </Button>
          </Link>
          <Link href="/hosts" className="w-full sm:w-auto">
            <Button variant="outline" size="lg" className="w-full sm:w-auto gap-2">
              <Radio className="h-4 w-4" /> Browse Live Stations
              {liveSessions.length > 0 && (
                <span className="ml-1 px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-400/30 text-xs font-mono">
                  {liveSessions.length}
                </span>
              )}
            </Button>
          </Link>
        </div>
      </section>

      {/* How it Works 3-Step Flow */}
      <section className="space-y-4">
        <div className="text-center max-w-xl mx-auto">
          <h2 className="text-xl sm:text-2xl font-bold text-zinc-50">
            How TheQueue Works
          </h2>
          <p className="text-xs sm:text-sm text-zinc-400 mt-0.5">
            Your music is played on the host's live stream. This site is where you submit and track your place in line.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
          <Card className="qt-lift p-5 space-y-3">
            <div className="h-10 w-10 rounded-xl shadow-[0_0_18px_-4px_currentColor] bg-violet-600/15 text-violet-400 font-mono text-sm font-bold flex items-center justify-center border border-violet-500/20">
              01
            </div>
            <h3 className="text-lg font-semibold text-zinc-50">Upload Your Music</h3>
            <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
              Upload audio files or paste a link (YouTube, Spotify, Apple Music, SoundCloud, Suno and more) into your library once.
            </p>
          </Card>

          <Card className="qt-lift p-5 space-y-3">
            <div className="h-10 w-10 rounded-xl shadow-[0_0_18px_-4px_currentColor] bg-amber-600/15 text-amber-400 font-mono text-sm font-bold flex items-center justify-center border border-amber-500/20">
              02
            </div>
            <h3 className="text-lg font-semibold text-zinc-50">Pick Station & Line</h3>
            <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
              Find an active broadcaster. Choose standard free submission or unlock fast-track priority tiers.
            </p>
          </Card>

          <Card className="qt-lift p-5 space-y-3">
            <div className="h-10 w-10 rounded-xl shadow-[0_0_18px_-4px_currentColor] bg-emerald-600/15 text-emerald-400 font-mono text-sm font-bold flex items-center justify-center border border-emerald-500/20">
              03
            </div>
            <h3 className="text-lg font-semibold text-zinc-50">Hear It on Their Stream</h3>
            <p className="text-xs sm:text-sm text-zinc-400 leading-relaxed">
              Join the host's stream on Twitch, YouTube, Kick or TikTok to hear your song played and reviewed. Your place in the queue updates here.
            </p>
          </Card>
        </div>
      </section>

      {/* Live Now Section */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="relative flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-emerald-500"></span>
            </span>
            <h2 className="text-xl sm:text-2xl font-bold text-zinc-50">
              Live Stations Broadcasting Now
            </h2>
          </div>
          <Link
            href="/hosts"
            className="text-xs sm:text-sm font-semibold text-violet-400 hover:text-violet-300 flex items-center gap-1 min-h-[44px] items-center"
          >
            View All ({liveSessions.length}) <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {isLoading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-48 rounded-2xl border glass animate-pulse"
              />
            ))}
          </div>
        ) : liveSessions.length === 0 ? (
          <Card className="text-center py-10 p-6 space-y-3">
            <Radio className="h-8 w-8 text-zinc-500 mx-auto" />
            <p className="text-sm font-semibold text-zinc-300">
              No one is live right now
            </p>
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
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
            {liveSessions.slice(0, 6).map((session) => (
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
                }}
              />
            ))}
          </div>
        )}
      </section>

      {/* Site-wide weekly Top 3 */}
      <WeeklyTop3Card data={top3} onRefresh={loadTop3} />
    </div>
  );
}
