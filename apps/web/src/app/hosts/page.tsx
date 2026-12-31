"use client";

import * as React from "react";
import { Button } from "@platform/ui";
import { Radio, RefreshCw, AlertCircle, Search } from "lucide-react";
import { PublicLiveSessionSummary, StationSummary } from "@platform/types";
import { api } from "../../lib/api";
import { fetchShared, SHARED_KEYS } from "@/lib/shared-data";
import { LiveStationCard, StationCardData } from "../../components/LiveStationCard";

export default function LiveStationsPage() {
  const [stationCards, setStationCards] = React.useState<StationCardData[]>([]);
  const [liveCount, setLiveCount] = React.useState(0);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [searchQuery, setSearchQuery] = React.useState("");
  const [selectedPlatform, setSelectedPlatform] = React.useState<string>("ALL");
  const [statusFilter, setStatusFilter] = React.useState<"ALL" | "LIVE" | "OFFLINE">("ALL");

  const fetchStations = async (silent = false) => {
    if (!silent) setIsLoading(true);
    else setIsRefreshing(true);
    setError(null);

    try {
      const [stationsList, liveSessionsList] = await Promise.all([
        api.stations.list().catch(() => [] as StationSummary[]),
        fetchShared(SHARED_KEYS.publicLives, () => api.liveSessions.getPublic(), silent ? 0 : 10_000).catch(
          () => [] as PublicLiveSessionSummary[],
        ),
      ]);

      const liveMap = new Map<string, PublicLiveSessionSummary>();
      for (const liveSess of liveSessionsList) {
        if (liveSess.stationId) {
          liveMap.set(liveSess.stationId, liveSess);
        }
        if (liveSess.stationSlug) {
          liveMap.set(liveSess.stationSlug.toLowerCase(), liveSess);
        }
      }

      const cards: StationCardData[] = [];
      const seenSlugs = new Set<string>();

      // 1. Process all active stations
      for (const st of stationsList) {
        const liveSess = liveMap.get(st.id) || liveMap.get(st.slug.toLowerCase());
        const isLive = Boolean(st.isLive || liveSess);

        cards.push({
          id: st.id,
          stationName: st.stationName,
          hostName: st.hostName || liveSess?.hostName || st.stationName,
          slug: st.slug,
          primaryStreamingPlatform: st.primaryStreamingPlatform,
          streamUrl: st.streamUrl || liveSess?.streamUrl || null,
          description: st.description || null,
          isLive,
          liveSessionId: liveSess?.id || st.currentLiveSessionId || null,
          liveTitle: liveSess?.liveTitle || null,
          submissionsOpen: liveSess?.submissionsOpen ?? false,
          paidSubmissionsOpen: liveSess?.paidSubmissionsOpen ?? false,
          freeLineOpen: liveSess?.freeLineOpen ?? false,
          maxTrackDurationSeconds: st.maxTrackDurationSeconds,
          explicitContentAllowed: st.explicitContentAllowed,
          queueCount: st.queueCount ?? liveSess?.queueCount,
          trusted: st.trusted ?? liveSess?.trusted,
          rating: st.rating ?? liveSess?.rating,
          profileImageKey: st.profileImageKey ?? liveSess?.profileImageKey ?? null,
          bannerImageKey: st.bannerImageKey ?? liveSess?.bannerImageKey ?? null,
        });

        seenSlugs.add(st.slug.toLowerCase());
      }

      // 2. Add any live session whose station might not be in stationsList
      for (const liveSess of liveSessionsList) {
        if (liveSess.stationSlug && !seenSlugs.has(liveSess.stationSlug.toLowerCase())) {
          cards.push({
            id: liveSess.stationId || liveSess.id,
            stationName: liveSess.stationName,
            hostName: liveSess.hostName,
            slug: liveSess.stationSlug,
            primaryStreamingPlatform: liveSess.primaryStreamingPlatform,
            streamUrl: liveSess.streamUrl || null,
            description: null,
            isLive: true,
            liveSessionId: liveSess.id,
            liveTitle: liveSess.liveTitle || null,
            submissionsOpen: liveSess.submissionsOpen,
            paidSubmissionsOpen: liveSess.paidSubmissionsOpen,
            freeLineOpen: liveSess.freeLineOpen,
            queueCount: liveSess.queueCount,
            trusted: liveSess.trusted,
            rating: liveSess.rating,
            profileImageKey: liveSess.profileImageKey ?? null,
            bannerImageKey: liveSess.bannerImageKey ?? null,
          });
          seenSlugs.add(liveSess.stationSlug.toLowerCase());
        }
      }

      // Sort: Live first, then Trusted hosts, then alphabetical by station name
      cards.sort((a, b) => {
        if (a.isLive && !b.isLive) return -1;
        if (!a.isLive && b.isLive) return 1;
        if (a.trusted && !b.trusted) return -1;
        if (!a.trusted && b.trusted) return 1;
        return a.stationName.localeCompare(b.stationName);
      });

      setStationCards(cards);
      setLiveCount(cards.filter((c) => c.isLive).length);
    } catch (err: any) {
      setError(err?.message || "Failed to load station directory");
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  React.useEffect(() => {
    fetchStations();
    const interval = setInterval(() => {
      fetchStations(true);
    }, 20000);
    return () => clearInterval(interval);
  }, []);

  const filteredCards = React.useMemo(() => {
    return stationCards.filter((s) => {
      const matchesSearch =
        searchQuery.trim() === "" ||
        s.stationName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.hostName?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.slug?.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.liveTitle?.toLowerCase().includes(searchQuery.toLowerCase());

      const matchesPlatform =
        selectedPlatform === "ALL" ||
        s.primaryStreamingPlatform === selectedPlatform;

      const matchesStatus =
        statusFilter === "ALL" ||
        (statusFilter === "LIVE" && s.isLive) ||
        (statusFilter === "OFFLINE" && !s.isLive);

      return matchesSearch && matchesPlatform && matchesStatus;
    });
  }, [stationCards, searchQuery, selectedPlatform, statusFilter]);

  const platforms = [
    { id: "ALL", label: "All Platforms" },
    { id: "TWITCH", label: "Twitch" },
    { id: "YOUTUBE", label: "YouTube" },
    { id: "KICK", label: "Kick" },
    { id: "TIKTOK", label: "TikTok" },
  ];

  return (
    <div className="space-y-6 sm:space-y-8 pb-8">
      {/* Header */}
      <div className="relative flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-2">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-10 -top-16 -z-10 h-56 w-[min(36rem,90vw)] rounded-full bg-violet-600/15 blur-3xl"
        />
        <div className="space-y-2">
          <p className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-violet-300">
            <span className="qt-bars" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            Station directory
          </p>
          <h1 className="text-3xl sm:text-5xl font-bold text-zinc-50">Live Stations</h1>
          <p className="text-sm text-zinc-400 max-w-xl">
            Find streamers who review music. Submit tracks here, then watch their stream to hear them played.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="flex items-center divide-x divide-white/10 rounded-2xl border glass">
            <div className="px-4 py-2.5 text-center">
              <p className="font-display text-2xl font-bold tabular-nums text-live">{liveCount}</p>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Live now</p>
            </div>
            <div className="px-4 py-2.5 text-center">
              <p className="font-display text-2xl font-bold tabular-nums text-zinc-100">{stationCards.length}</p>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Stations</p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={() => fetchStations(true)}
            disabled={isLoading || isRefreshing}
            aria-label="Refresh the station list"
            title="Refresh"
            className="min-h-[44px] min-w-[44px] px-3"
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
          </Button>
        </div>
      </div>

      {/* Filter and search bar, stays in view while scrolling */}
      <div className="sticky top-[4.5rem] sm:top-[5.25rem] z-30 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5 p-2.5 rounded-2xl border glass-blur shadow-[0_12px_40px_-20px_rgb(0_0_0/0.9)]">
        {/* Search */}
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-400" />
          <input
            type="text"
            placeholder="Search stations, hosts, vanity slugs..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search stations"
            className="w-full h-10 pl-9 pr-3 rounded-xl bg-zinc-950/70 border border-zinc-700/80 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-400 focus:glow-sm transition-shadow"
          />
        </div>

        <div className="flex items-center gap-2 overflow-x-auto scrollbar-none">
          {/* Live/Offline Filter */}
          <div className="flex items-center gap-0.5 bg-zinc-950/70 p-1 rounded-xl border border-white/5 shrink-0">
            <button
              type="button"
              onClick={() => setStatusFilter("ALL")}
              aria-pressed={statusFilter === "ALL"}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors min-h-[34px] cursor-pointer whitespace-nowrap ${
                statusFilter === "ALL" ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              All
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("LIVE")}
              aria-pressed={statusFilter === "LIVE"}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors min-h-[34px] cursor-pointer flex items-center gap-1.5 whitespace-nowrap ${
                statusFilter === "LIVE" ? "bg-live text-white glow-live" : "text-zinc-400 hover:text-zinc-100"
              }`}
            >
              <span className={`h-2 w-2 rounded-full animate-pulse ${statusFilter === "LIVE" ? "bg-white" : "bg-live"}`} />
              Live ({liveCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter("OFFLINE")}
              aria-pressed={statusFilter === "OFFLINE"}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors min-h-[34px] cursor-pointer whitespace-nowrap ${
                statusFilter === "OFFLINE" ? "bg-zinc-800 text-white" : "text-zinc-400 hover:text-zinc-200"
              }`}
            >
              Offline ({stationCards.length - liveCount})
            </button>
          </div>

          {/* Platform Filter Buttons */}
          {platforms.map((p) => {
            const isSelected = selectedPlatform === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedPlatform(p.id)}
                aria-pressed={isSelected}
                className={`px-3 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-all min-h-[38px] cursor-pointer border ${
                  isSelected
                    ? "border-violet-400/50 bg-violet-500/20 text-zinc-50 glow-sm"
                    : "border-white/5 bg-zinc-900/60 text-zinc-400 hover:text-zinc-100 hover:border-white/15"
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 p-4 bg-red-950/50 border border-red-800 rounded-lg text-red-300 text-sm">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Directory Grid */}
      {isLoading ? (
        <div
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6"
          role="status"
          aria-label="Loading stations"
        >
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-80 rounded-2xl border glass animate-pulse" />
          ))}
        </div>
      ) : filteredCards.length === 0 ? (
        <div className="text-center py-16 border border-dashed border-zinc-700/60 rounded-2xl glass p-6 sm:p-8 space-y-4">
          <div className="h-14 w-14 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-500 flex items-center justify-center mx-auto">
            <Radio className="h-7 w-7" />
          </div>
          <div className="space-y-1">
            <h3 className="text-base sm:text-lg font-bold text-zinc-200">
              {stationCards.length === 0
                ? "No Broadcaster Stations Available"
                : "No Stations Match Your Filters"}
            </h3>
            <p className="text-xs sm:text-sm text-zinc-400 max-w-md mx-auto">
              {stationCards.length === 0
                ? "Check back soon or apply to become a host. Verified broadcaster stations appear here automatically."
                : "Try resetting your search query or setting the status filter to All."}
            </p>
          </div>
          {stationCards.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setSearchQuery("");
                setSelectedPlatform("ALL");
                setStatusFilter("ALL");
              }}
            >
              Reset Filters
            </Button>
          )}
        </div>
      ) : (
        // Live stations and offline ones in their own bands, so the stations
        // you can send a song to right now never mix in with the rest
        <div className="space-y-10">
          {[
            { key: "live", title: "Live now", cards: filteredCards.filter((c) => c.isLive) },
            { key: "offline", title: "Offline stations", cards: filteredCards.filter((c) => !c.isLive) },
          ]
            .filter((band) => band.cards.length > 0)
            .map((band, bandIndex, bands) => (
              <section
                key={band.key}
                aria-labelledby={bands.length > 1 ? `stations-${band.key}` : undefined}
                className="space-y-4"
              >
                {/* A heading only when there's more than one band to tell apart */}
                {bands.length > 1 && (
                  <h2
                    id={`stations-${band.key}`}
                    className="flex items-center gap-2.5 text-lg sm:text-xl font-bold text-zinc-50"
                  >
                    {band.key === "live" && (
                      <span className="h-2 w-2 rounded-full bg-live animate-pulse" aria-hidden="true" />
                    )}
                    {band.title}
                    <span className="text-sm font-semibold tabular-nums text-zinc-500">{band.cards.length}</span>
                  </h2>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4 sm:gap-6">
                  {band.cards.map((station, i) => (
                    <div
                      key={station.id}
                      className="qt-rise-in"
                      style={{ "--i": Math.min(i + bandIndex * 3, 8) } as React.CSSProperties}
                    >
                      <LiveStationCard station={station} />
                    </div>
                  ))}
                </div>
              </section>
            ))}
        </div>
      )}
    </div>
  );
}

