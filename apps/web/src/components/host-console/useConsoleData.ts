"use client";

import * as React from "react";
import type { HostQueueResponse, PublicLiveSessionDetail } from "@platform/types";
import { api } from "@/lib/api";

/**
 * Loads one piece of console data and keeps it fresh without ever blanking
 * the UI: `loading` is only true until the first response arrives, and every
 * later reload (on `refreshKey` changes or `reload()`) swaps data in place.
 *
 * The queue and the player each use their own instance, so a queue refresh
 * never re-renders or restarts the player and vice versa.
 */
function useQuietResource<T>(
  key: string | null,
  fetcher: (key: string) => Promise<T>,
  refreshKey: number,
) {
  const [data, setData] = React.useState<T | null>(null);
  const [loading, setLoading] = React.useState(Boolean(key));
  const [error, setError] = React.useState<string | null>(null);
  const fetcherRef = React.useRef(fetcher);
  fetcherRef.current = fetcher;
  const inFlight = React.useRef(false);

  const reload = React.useCallback(async () => {
    if (!key || inFlight.current) return;
    inFlight.current = true;
    try {
      const next = await fetcherRef.current(key);
      setData(next);
      setError(null);
    } catch (err: any) {
      setError(err?.message || "Could not refresh");
    } finally {
      inFlight.current = false;
      setLoading(false);
    }
  }, [key]);

  // Reset when the session changes (going live / ending)
  React.useEffect(() => {
    setData(null);
    setLoading(Boolean(key));
    setError(null);
  }, [key]);

  React.useEffect(() => {
    reload();
  }, [reload, refreshKey]);

  return { data, loading, error, reload };
}

export function useHostQueue(sessionId: string | null, refreshKey: number) {
  return useQuietResource<HostQueueResponse>(
    sessionId,
    (id) => api.liveSessions.getHostQueue(id),
    refreshKey,
  );
}

export function useNowPlaying(sessionId: string | null, refreshKey: number) {
  return useQuietResource<PublicLiveSessionDetail>(
    sessionId,
    (id) => api.liveSessions.getPublicById(id),
    refreshKey,
  );
}

export function formatDuration(seconds?: number | null): string {
  if (!seconds || seconds <= 0 || !Number.isFinite(seconds)) return "--:--";
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

export function timeAgo(iso?: string | Date | null): string {
  if (!iso) return "";
  const diff = Date.now() - new Date(iso).getTime();
  const mins = Math.round(diff / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

/** Tailwind classes for each priority tier colour slot. */
export function tierTint(colorSlot?: string | null, isPriority?: boolean): string {
  if (!isPriority) return "bg-zinc-800 text-zinc-300 border-zinc-700";
  switch (colorSlot) {
    case "TIER_COLOR_1":
      return "bg-violet-500/15 text-violet-200 border-violet-500/40";
    case "TIER_COLOR_2":
      return "bg-amber-500/15 text-amber-200 border-amber-500/40";
    case "TIER_COLOR_3":
      return "bg-emerald-500/15 text-emerald-200 border-emerald-500/40";
    case "TIER_COLOR_4":
      return "bg-rose-500/15 text-rose-200 border-rose-500/40";
    default:
      return "bg-violet-500/15 text-violet-200 border-violet-500/40";
  }
}
