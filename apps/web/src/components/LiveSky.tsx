"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowRight, CalendarClock, ExternalLink, Radio, Sparkles } from "lucide-react";
import { Button } from "@platform/ui";
import {
  QueueStatus,
  Role,
  type PublicLiveSessionDetail,
  type PublicLiveSessionSummary,
  type PublicQueueEntry,
  type StationSummary,
} from "@platform/types";
import { api } from "../lib/api";
import { useAuth } from "@/providers/AuthProvider";
import { imageUrlForKey } from "./ImageUpload";
import { FollowButton } from "./follows/FollowButton";
import { EventPoster } from "./follows/EventPoster";
import { countdown } from "./follows/EventPosters";
import { fromNow, useViewerTimeZone } from "@/lib/viewer-time-zone";
import { lineColors } from "@/components/queue-lines/lines";

/** How many orbs float around the middle before the rest fold into a "+N" orb. */
const MAX_ORBS = 8;
/** Songs shown around a host who is the only one live. */
const MAX_SONG_ORBS = 6;
/** Off-air hosts shown further out around a host who is the only one live. */
const MAX_OUTER_HOSTS = 4;
/** Bars in the equalizer ring around the middle. */
const RING_BARS = 44;

/**
 * Glow colours for the orbs, all built from the admin theme so every preset
 * gets its own sky. Trusted hosts get gold instead, like their ring elsewhere.
 */
const TINTS = [
  "var(--color-brand-primary)",
  "var(--color-brand-accent)",
  "var(--color-brand-live)",
  "color-mix(in oklab, var(--color-brand-primary) 55%, var(--color-brand-live))",
  "color-mix(in oklab, var(--color-brand-accent) 55%, var(--color-brand-success))",
  "color-mix(in oklab, var(--color-brand-accent) 60%, white)",
];
const TRUSTED_TINT = "#f5c84b";

const PLATFORM_LABEL: Record<string, string> = {
  TWITCH: "Twitch",
  YOUTUBE: "YouTube",
  KICK: "Kick",
  TIKTOK: "TikTok",
};

/** Small, stable pseudo-random number from a string, so layouts don't jump between renders. */
function seeded(text: string, salt: number): number {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 1000) / 1000;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function polar(angleDeg: number, radius: number) {
  const a = (angleDeg * Math.PI) / 180;
  return { x: 50 + Math.cos(a) * radius, y: 50 + Math.sin(a) * radius };
}

/** "3 hours ago", "yesterday", "5 days ago". */
function formatAgo(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60_000);
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  if (minutes < 60) return rtf.format(-Math.max(1, minutes), "minute");
  if (minutes < 60 * 24) return rtf.format(-Math.round(minutes / 60), "hour");
  return rtf.format(-Math.round(minutes / (60 * 24)), "day");
}

/** "Fri 8:00 PM", in the viewer's chosen time zone */
function showTime(iso: string, timeZone: string): string {
  const d = new Date(iso);
  const sameDay =
    d.toLocaleDateString("en-CA", { timeZone }) === new Date().toLocaleDateString("en-CA", { timeZone });
  const time = d.toLocaleTimeString(undefined, { timeZone, hour: "numeric", minute: "2-digit" });
  return sameDay ? `today ${time}` : `${d.toLocaleDateString(undefined, { timeZone, weekday: "short" })} ${time}`;
}

/** "Next live Fri 8:00 PM (in 2 days)", or when they were last on */
function offAirLine(s: StationSummary, timeZone: string): string {
  if (s.nextLiveAt) return `Next live ${showTime(s.nextLiveAt, timeZone)} (${fromNow(s.nextLiveAt)})`;
  return s.lastLiveAt ? `Last live ${formatAgo(s.lastLiveAt)}` : "No show times set yet";
}

/**
 * Off-air hosts in the order the sky shows them: whoever is on next first
 * (from their schedules), then everyone else, most recently live first.
 */
function byNextShow(stations: StationSummary[]): StationSummary[] {
  return [...stations].sort((a, b) => {
    if (a.nextLiveAt && b.nextLiveAt) return a.nextLiveAt.localeCompare(b.nextLiveAt);
    if (a.nextLiveAt || b.nextLiveAt) return a.nextLiveAt ? -1 : 1;
    return (b.lastLiveAt ?? "").localeCompare(a.lastLiveAt ?? "");
  });
}

/** Re-renders every second while a countdown is close, otherwise every minute */
function useTick(fast: boolean) {
  const [, setTick] = React.useState(0);
  React.useEffect(() => {
    const t = setInterval(() => setTick((n) => n + 1), fast ? 1000 : 60_000);
    return () => clearInterval(t);
  }, [fast]);
}

type Orb = {
  key: string;
  x: number;
  y: number;
  /** Width as a percentage of the sky */
  size: number;
  tint: string;
  label: string;
  photo?: string | null;
  text: string;
  count?: number;
  dim?: boolean;
  /** Small badge on the orb, e.g. for a host with an event coming up */
  badge?: string;
  /** Draw a flowing line from this orb into the middle */
  spoke?: boolean;
  onPick?: () => void;
  href?: string;
};

/**
 * The home page's "live sky". The host in the middle sits inside a ring of
 * equalizer bars, and orbs float around it:
 * - Two or more live: the other live hosts, sized by how many songs are in
 *   their line. Tap one to swap it into the middle.
 * - One live: the songs in that host's line (up next closest and biggest),
 *   with a few off-air hosts further out.
 * - Nobody live: the sky goes quiet. Off-air hosts float dimmed, the middle
 *   shows whoever is on next (from their schedules) with a countdown, and
 *   each orb carries its next show time. Hosts with an event coming up get
 *   an "Event" badge, and the event's poster shows under the middle.
 */
export function LiveSky({ sessions, isLoading }: { sessions: PublicLiveSessionSummary[]; isLoading: boolean }) {
  const { user } = useAuth();
  const isHost = Boolean(user?.roles?.includes(Role.HOST));
  const [zone] = useViewerTimeZone();

  // Off-air hosts, needed when fewer than two are live
  const needStations = !isLoading && sessions.length < 2;
  const [stations, setStations] = React.useState<StationSummary[] | null>(null);
  React.useEffect(() => {
    if (!needStations || stations) return;
    api.stations
      .list()
      .then(setStations)
      .catch(() => setStations([]));
  }, [needStations, stations]);
  const offAir = React.useMemo(
    () => byNextShow((stations ?? []).filter((s) => !s.isLive && !sessions.some((l) => l.stationId === s.id))),
    [stations, sessions],
  );

  const mode: "loading" | "many" | "solo" | "off" | "empty" = isLoading
    ? "loading"
    : sessions.length >= 2
      ? "many"
      : sessions.length === 1
        ? "solo"
        : stations === null
          ? "loading"
          : offAir.length > 0
            ? "off"
            : "empty";

  // Who's in the middle, and who sits in each orbit slot (live hosts, or off-air hosts)
  const pool = React.useMemo(
    () => (mode === "many" ? sessions.map((s) => s.id) : mode === "off" ? offAir.map((s) => s.id) : []),
    [mode, sessions, offAir],
  );
  const poolKey = pool.join(",");
  const [centerId, setCenterId] = React.useState<string | null>(null);
  const [slots, setSlots] = React.useState<string[]>([]);
  React.useEffect(() => {
    const ids = new Set(pool);
    const nextCenter = centerId && ids.has(centerId) ? centerId : (pool[0] ?? null);
    setCenterId(nextCenter);
    setSlots((current) => {
      const kept = current.filter((id) => ids.has(id) && id !== nextCenter);
      const missing = pool.filter((id) => id !== nextCenter && !kept.includes(id));
      return [...kept, ...missing].slice(0, MAX_ORBS);
    });
    // Runs when the pool changes; centerId is read only to keep the same host
    // in the middle across refreshes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [poolKey]);

  const bringToCenter = (slot: number) => {
    const picked = slots[slot];
    if (!picked || !centerId) return;
    setSlots((s) => s.map((id, i) => (i === slot ? centerId : id)));
    setCenterId(picked);
  };

  const liveCenter: PublicLiveSessionSummary | null =
    mode === "solo" ? sessions[0] : mode === "many" ? (sessions.find((s) => s.id === centerId) ?? null) : null;
  const offCenter: StationSummary | null = mode === "off" ? (offAir.find((s) => s.id === centerId) ?? null) : null;

  // The song playing on the live host in the middle, remembered per session
  const [details, setDetails] = React.useState<Record<string, PublicLiveSessionDetail | null>>({});
  const liveCenterId = liveCenter?.id ?? null;
  React.useEffect(() => {
    if (!liveCenterId || liveCenterId in details) return;
    let cancelled = false;
    api.liveSessions
      .getPublicById(liveCenterId)
      .then((d) => !cancelled && setDetails((m) => ({ ...m, [liveCenterId]: d })))
      .catch(() => !cancelled && setDetails((m) => ({ ...m, [liveCenterId]: null })));
    return () => {
      cancelled = true;
    };
  }, [liveCenterId, details]);

  // The songs in line when only one host is live
  const soloId = mode === "solo" ? sessions[0].id : null;
  const [queue, setQueue] = React.useState<{ id: string; entries: PublicQueueEntry[] } | null>(null);
  React.useEffect(() => {
    if (!soloId || queue?.id === soloId) return;
    api.liveSessions
      .getPublicQueue(soloId)
      .then((entries) => setQueue({ id: soloId, entries }))
      .catch(() => setQueue({ id: soloId, entries: [] }));
  }, [soloId, queue]);

  // ---- Lay out the orbs -------------------------------------------------
  const orbs: Orb[] = [];
  if (mode === "many") {
    const byId = new Map(sessions.map((s) => [s.id, s]));
    const live = slots.map((id) => byId.get(id)).filter((s): s is PublicLiveSessionSummary => !!s);
    const hidden = Math.max(0, sessions.length - 1 - live.length);
    const count = live.length + (hidden > 0 ? 1 : 0);
    const maxQueue = Math.max(1, ...sessions.map((s) => s.queueCount ?? 0));
    live.forEach((s, i) => {
      const p = polar(-90 + (360 / count) * i + (seeded(s.id, 1) - 0.5) * 18, i % 2 === 0 ? 40 : 45);
      orbs.push({
        key: `${i}-${s.id}`,
        ...p,
        size: 11 + 6 * Math.sqrt((s.queueCount ?? 0) / maxQueue),
        tint: s.trusted ? TRUSTED_TINT : TINTS[i % TINTS.length],
        label: `Show ${s.stationName}, ${s.queueCount ?? 0} songs in line`,
        photo: imageUrlForKey(s.profileImageKey),
        text: initials(s.stationName),
        count: s.queueCount ?? 0,
        spoke: true,
        onPick: () => bringToCenter(i),
      });
    });
    if (hidden > 0) {
      orbs.push({
        key: "more",
        ...polar(-90 + (360 / count) * live.length, 42),
        size: 12,
        tint: "var(--color-brand-accent)",
        label: `See all ${sessions.length} live stations`,
        text: `+${hidden}`,
        href: "/hosts",
      });
    }
  } else if (mode === "solo") {
    const host = sessions[0];
    const songs = (queue?.id === host.id ? queue.entries : [])
      .filter((e) => e.status !== QueueStatus.PLAYING && e.status !== QueueStatus.PAUSED)
      .slice(0, MAX_SONG_ORBS);
    // Each song glows in the color of the line it waits in
    const colors = lineColors(host.lines ?? []);
    songs.forEach((e, i) => {
      const n = i + 1;
      const name = e.songName && e.artistName ? `${e.songName} by ${e.artistName}` : e.songName || "a song";
      orbs.push({
        key: `song-${e.id}`,
        ...polar(-90 + (360 / Math.max(songs.length, 1)) * i, 39),
        size: 15 - (i * 5) / Math.max(MAX_SONG_ORBS - 1, 1),
        tint: (e.lineId && colors.get(e.lineId)) || TINTS[(i * 2) % TINTS.length],
        label: n === 1 ? `Up next: ${name}` : `Number ${n} in line: ${name}`,
        text: n === 1 ? "Next" : `#${n}`,
        spoke: true,
        href: `/${host.stationSlug}`,
      });
    });
    offAir.slice(0, MAX_OUTER_HOSTS).forEach((s, i) => {
      orbs.push({
        key: `host-${s.id}`,
        ...polar(-45 + 90 * i + (seeded(s.id, 5) - 0.5) * 20, 47),
        size: 10,
        tint: s.trusted ? TRUSTED_TINT : TINTS[(i + 1) % TINTS.length],
        label: `${s.stationName}, off air. ${offAirLine(s, zone)}`,
        photo: imageUrlForKey(s.profileImageKey),
        text: initials(s.stationName),
        dim: true,
        badge: s.nextEvent ? "Event" : undefined,
        href: `/${s.slug}`,
      });
    });
  } else if (mode === "off") {
    const byId = new Map(offAir.map((s) => [s.id, s]));
    const hosts = slots.map((id) => byId.get(id)).filter((s): s is StationSummary => !!s);
    hosts.forEach((s, i) => {
      // Hosts on within a day glow a little bigger
      const soon = s.nextLiveAt && new Date(s.nextLiveAt).getTime() - Date.now() < 86_400_000;
      orbs.push({
        key: `${i}-${s.id}`,
        ...polar(-90 + (360 / hosts.length) * i + (seeded(s.id, 1) - 0.5) * 18, i % 2 === 0 ? 40 : 45),
        size: soon ? 13.5 : 11.5,
        tint: s.trusted ? TRUSTED_TINT : TINTS[i % TINTS.length],
        label: `Show ${s.stationName}. ${offAirLine(s, zone)}`,
        photo: imageUrlForKey(s.profileImageKey),
        text: initials(s.stationName),
        dim: !soon,
        badge: s.nextEvent ? "Event" : s.nextLiveAt ? showTime(s.nextLiveAt, zone).replace(/^today /, "") : undefined,
        onPick: () => bringToCenter(i),
      });
    });
  }

  // ---- Loading and truly empty -------------------------------------------
  if (mode === "loading") {
    return (
      <div className="mx-auto w-full max-w-[30rem]" aria-hidden="true">
        <div className="relative aspect-square">
          <div className="absolute inset-[19%] rounded-full border glass animate-pulse" />
        </div>
        <div className="mx-auto mt-2 h-24 max-w-sm rounded-2xl border glass animate-pulse" />
      </div>
    );
  }

  if (mode === "empty") {
    return (
      <div className="mx-auto w-full max-w-[30rem] text-center">
        <div className="relative aspect-square" aria-hidden="true">
          <Ring idle seed="empty" />
          <div className="absolute inset-[28%] flex items-center justify-center rounded-full border border-white/10 bg-zinc-900/70">
            <Radio className="h-10 w-10 text-zinc-500" />
          </div>
        </div>
        <p className="font-display text-xl font-bold text-zinc-100">Nobody's on air right now</p>
        <p className="mt-1 text-sm text-zinc-400 max-w-xs mx-auto">When hosts go live, they'll light up here.</p>
        {isHost && (
          <Link href="/host/studio" className="mt-4 inline-block">
            <Button variant="primary" className="gap-2 min-h-[48px]">
              <Radio className="h-4 w-4" /> Go live
            </Button>
          </Link>
        )}
      </div>
    );
  }

  // ---- The sky -----------------------------------------------------------
  const center = liveCenter
    ? {
        id: liveCenter.id,
        name: liveCenter.stationName,
        slug: liveCenter.stationSlug,
        photo: imageUrlForKey(liveCenter.profileImageKey),
      }
    : offCenter
      ? {
          id: offCenter.id,
          name: offCenter.stationName,
          slug: offCenter.slug,
          photo: imageUrlForKey(offCenter.profileImageKey),
        }
      : null;
  if (!center) return null;
  const isLive = Boolean(liveCenter);
  const nextAt = offCenter?.nextLiveAt ? new Date(offCenter.nextLiveAt).getTime() : null;

  return (
    <div className="mx-auto w-full max-w-[30rem]">
      <div className="relative aspect-square">
        {/* Constellation lines, with dots flowing in toward the middle */}
        <svg
          aria-hidden="true"
          viewBox="0 0 100 100"
          className="pointer-events-none absolute inset-0 h-full w-full overflow-visible"
        >
          {orbs.map((p, i) => {
            const next = orbs[(i + 1) % orbs.length];
            const dx = p.x - 50;
            const dy = p.y - 50;
            const len = Math.hypot(dx, dy) || 1;
            return (
              <g key={p.key}>
                {p.spoke && (
                  <line
                    className="qt-sky-spoke"
                    x1={p.x - (dx / len) * (p.size / 2)}
                    y1={p.y - (dy / len) * (p.size / 2)}
                    x2={50 + (dx / len) * 32}
                    y2={50 + (dy / len) * 32}
                    style={{ animationDelay: `${-seeded(p.key, 2) * 3}s` }}
                  />
                )}
                {orbs.length > 2 && Boolean(p.dim) === Boolean(next.dim) && (
                  <line className="qt-sky-link" x1={p.x} y1={p.y} x2={next.x} y2={next.y} />
                )}
              </g>
            );
          })}
        </svg>

        <Ring idle={!isLive} seed={center.id} />
        <Link
          key={center.id}
          href={`/${center.slug}`}
          aria-label={`Open ${center.name}`}
          className={`qt-sky-core absolute inset-[28%] overflow-hidden rounded-full bg-gradient-to-br from-violet-500 to-violet-800 text-white ${
            isLive ? "" : "is-off-air"
          }`}
        >
          {center.photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={center.photo} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full w-full items-center justify-center font-display text-5xl font-bold">
              {initials(center.name)}
            </span>
          )}
        </Link>
        {liveCenter ? (
          <span className="absolute left-1/2 top-[73%] -translate-x-1/2 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full bg-live px-3 py-1 text-[11px] font-black uppercase tracking-wider text-white glow-live">
            <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse" /> Live on{" "}
            {PLATFORM_LABEL[liveCenter.primaryStreamingPlatform] ?? liveCenter.primaryStreamingPlatform}
          </span>
        ) : (
          <OffAirPill nextAt={nextAt} />
        )}

        {orbs.map((o) => {
          const face = (
            <>
              <span className="qt-sky-orb-face">
                {o.photo ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={o.photo} alt="" className="h-full w-full object-cover" />
                ) : (
                  <span className="text-[0.7rem] sm:text-sm font-bold">{o.text}</span>
                )}
              </span>
              {(o.count ?? 0) > 0 && (
                <span className="qt-sky-orb-count" aria-hidden="true">
                  {o.count}
                </span>
              )}
              {o.badge && (
                <span className="qt-sky-orb-badge" aria-hidden="true">
                  {o.badge}
                </span>
              )}
            </>
          );
          const style = {
            left: `${o.x}%`,
            top: `${o.y}%`,
            width: `${o.size}%`,
            "--tint": o.tint,
            "--drift": `${7 + seeded(o.key, 3) * 6}s`,
            "--delay": `${-seeded(o.key, 4) * 8}s`,
          } as React.CSSProperties;
          const className = `qt-sky-orb absolute ${o.dim ? "is-dim" : ""}`;
          return o.onPick ? (
            <button
              key={o.key}
              type="button"
              onClick={o.onPick}
              aria-label={o.label}
              title={o.label}
              className={className}
              style={style}
            >
              {face}
            </button>
          ) : (
            <Link
              key={o.key}
              href={o.href ?? "/hosts"}
              aria-label={o.label}
              title={o.label}
              className={className}
              style={style}
            >
              {face}
            </Link>
          );
        })}
      </div>

      {liveCenter ? (
        <LiveInfo session={liveCenter} detail={details[liveCenter.id]} manyLive={mode === "many"} />
      ) : offCenter ? (
        <OffAirInfo station={offCenter} isHost={isHost} timeZone={zone} />
      ) : null}
    </div>
  );
}

/** The ring of equalizer bars around the middle. It idles in a slow wave when nobody's live. */
function Ring({ idle, seed }: { idle: boolean; seed: string }) {
  return (
    <div className={`qt-sky-ring absolute inset-[19%] ${idle ? "is-idle" : ""}`} aria-hidden="true">
      {Array.from({ length: RING_BARS }, (_, i) => (
        <span key={i} style={{ transform: `rotate(${(360 / RING_BARS) * i}deg)` }}>
          <i
            style={
              idle
                ? { animationDelay: `${-(i / RING_BARS) * 4}s` }
                : {
                    animationDelay: `${-seeded(seed, i) * 1.4}s`,
                    animationDuration: `${0.7 + seeded(seed, i + 99) * 0.8}s`,
                  }
            }
          />
        </span>
      ))}
    </div>
  );
}

function LiveInfo({
  session,
  detail,
  manyLive,
}: {
  session: PublicLiveSessionSummary;
  detail: PublicLiveSessionDetail | null | undefined;
  manyLive: boolean;
}) {
  const track = detail?.currentTrack ?? null;
  const queue = session.queueCount ?? 0;
  return (
    <div key={session.id} className="qt-rise-in -mt-1 space-y-4 text-center">
      <div>
        <p className="font-display text-2xl sm:text-3xl font-bold text-zinc-50 truncate">{session.stationName}</p>
        <p className="text-sm text-zinc-400 truncate">
          by {session.hostName} · {queue} {queue === 1 ? "song" : "songs"} in line
        </p>
      </div>

      <div className="mx-auto flex max-w-sm items-center gap-3 rounded-2xl border border-white/10 bg-zinc-950/60 p-3 text-left backdrop-blur-xl">
        <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-zinc-800">
          {track?.artworkUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={track.artworkUrl} alt="" className="h-full w-full object-cover" />
          ) : (
            <span className="flex h-full w-full items-center justify-center text-violet-300">
              <span className="qt-bars" aria-hidden="true">
                <span />
                <span />
                <span />
                <span />
              </span>
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-zinc-500">Now playing</p>
          {track ? (
            <>
              <p className="truncate font-semibold text-zinc-50 text-glow">{track.songName}</p>
              <p className="truncate text-xs text-zinc-400">{track.artistName}</p>
            </>
          ) : (
            <p className="truncate text-sm text-zinc-300">{session.liveTitle || "Between songs"}</p>
          )}
        </div>
      </div>

      <div className="mx-auto flex max-w-sm gap-2">
        <Link href={`/${session.stationSlug}`} className="flex-1">
          <Button variant="primary" className="w-full gap-2 min-h-[48px]">
            Submit a song <ArrowRight className="h-4 w-4" />
          </Button>
        </Link>
        {session.streamUrl && (
          <a href={session.streamUrl} target="_blank" rel="noopener noreferrer" className="flex-1">
            <Button variant="outline" className="w-full gap-2 min-h-[48px]">
              Watch <ExternalLink className="h-4 w-4" />
            </Button>
          </a>
        )}
      </div>
      <p className="text-xs text-zinc-500">
        {manyLive
          ? "Tap a glowing host to bring them to the middle"
          : queue > 0
            ? "The orbs are the songs in line, with up next at the top"
            : "Be the first song in line"}
      </p>
    </div>
  );
}

/** Under the middle while nobody's live: a countdown to the next show, or "Off air" */
function OffAirPill({ nextAt }: { nextAt: number | null }) {
  const [now, setNow] = React.useState<number | null>(null);
  const close = nextAt !== null && nextAt - Date.now() < 86_400_000;
  React.useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), close ? 1000 : 60_000);
    return () => clearInterval(t);
  }, [close]);
  const left = nextAt !== null && now !== null ? nextAt - now : null;
  if (left !== null && left > 0) {
    return (
      <span className="absolute left-1/2 top-[73%] -translate-x-1/2 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-violet-400/40 bg-zinc-950/90 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-violet-100 tabular-nums glow-sm">
        <CalendarClock className="h-3 w-3" /> On in {countdown(left)}
      </span>
    );
  }
  return (
    <span className="absolute left-1/2 top-[73%] -translate-x-1/2 inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border border-white/10 bg-zinc-900/90 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-zinc-300">
      <span className="h-1.5 w-1.5 rounded-full bg-zinc-500" /> {left !== null ? "Starting soon" : "Off air"}
    </span>
  );
}

function OffAirInfo({ station, isHost, timeZone }: { station: StationSummary; isHost: boolean; timeZone: string }) {
  useTick(false);
  const event = station.nextEvent ?? null;
  const hostName = station.hostName ?? station.stationName;
  return (
    <div key={station.id} className="qt-rise-in -mt-1 space-y-4 text-center">
      <div>
        <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-zinc-500">
          {station.nextLiveAt ? "Nobody's live. On next" : "Nobody's live right now"}
        </p>
        <p className="font-display text-2xl sm:text-3xl font-bold text-zinc-50 truncate">{station.stationName}</p>
        <p className="text-sm text-zinc-400 truncate">{offAirLine(station, timeZone)}</p>
      </div>

      {event && (
        <Link
          href={`/${station.slug}`}
          className="mx-auto flex max-w-sm items-center gap-3 rounded-2xl border border-violet-400/30 bg-zinc-950/60 p-2.5 text-left backdrop-blur-xl hover:border-violet-400/60"
        >
          <EventPoster
            posterUrl={event.posterUrl}
            title={event.title}
            hostName={hostName}
            photoUrl={imageUrlForKey(station.profileImageKey)}
            startsAt={event.startsAt}
            timeZone={timeZone}
            className="aspect-[4/5] w-16 shrink-0 !rounded-lg"
          />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-[0.2em] text-violet-300">
              <Sparkles className="h-3 w-3" /> Upcoming event
            </span>
            <span className="block truncate font-semibold text-zinc-50">{event.title?.trim() || `${hostName} live`}</span>
            <span className="block truncate text-xs text-zinc-400">
              {showTime(event.startsAt, timeZone)} ({fromNow(event.startsAt)})
            </span>
          </span>
        </Link>
      )}

      <div className="mx-auto flex max-w-sm flex-col items-center gap-3 rounded-2xl border border-white/10 bg-zinc-950/60 p-4 backdrop-blur-xl">
        <p className="text-sm text-zinc-300">Follow to hear when {station.hostName ?? "this host"} goes live.</p>
        <FollowButton hostname={station.slug} hostName={station.hostName ?? station.stationName} />
      </div>

      <div className="mx-auto flex max-w-sm gap-2">
        <Link href={`/${station.slug}`} className="flex-1">
          <Button variant="outline" className="w-full gap-2 min-h-[48px]">
            Visit station <ArrowRight className="h-4 w-4" />
          </Button>
        </Link>
        {isHost && (
          <Link href="/host/studio" className="flex-1">
            <Button variant="primary" className="w-full gap-2 min-h-[48px]">
              <Radio className="h-4 w-4" /> Go live
            </Button>
          </Link>
        )}
      </div>
      <p className="text-xs text-zinc-500">Tap a host to see when they&apos;re on next</p>
    </div>
  );
}
