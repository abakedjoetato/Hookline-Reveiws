"use client";

import { ListenLive, useOnSiteAudio } from "@/components/ListenLive";
import { LiveChat } from "@/components/LiveChat";
import * as React from "react";
import { useParams, notFound } from "next/navigation";
import Link from "next/link";
import { Button, Card } from "@platform/ui";
import { PublicStationDetail, PublicQueueEntry, TopSupportersResponse, HostRatingSummary, MyQueuePosition, UserSubmissionSummary } from "@platform/types";
import type { BattleState, GuestSubmitStatus } from "@platform/types";
import { RESERVED_SLUGS } from "@platform/validation";
import { api } from "@/lib/api";
import {
  Radio,
  Send,
  AlertCircle,
  Loader2,
  Tv,
  ArrowLeft,
  Clock,
  Music,
  ShieldCheck,
  Users,
  Headphones,
  Heart,
  CheckCircle2,
  X,
  Flag,
} from "lucide-react";
import { PublicQueueView } from "@/components/PublicQueueView";
import { OwnSongActions } from "@/components/OwnSongActions";
import { ChangeSongDialog } from "@/components/ChangeSongDialog";
import { UpgradeModal } from "@/components/UpgradeModal";
import { SubmissionModal } from "@/components/SubmissionModal";
import { GuestSubmitDialog } from "@/components/GuestSubmitDialog";
import { useLiveNudge } from "@/hooks/useLiveNudge";
import { QueuePositionPill } from "@/components/QueuePositionPill";
import { PlayedSongs } from "@/components/queue-lines/PlayedSongs";
import { OnAirMoment } from "@/components/queue-lines/OnAirMoment";
import { lineColors, NEUTRAL_LINE } from "@/components/queue-lines/lines";
import { useAuth } from "@/providers/AuthProvider";
import { TopSupportersCard } from "@/components/TopSupportersCard";
import { HostPicksCard } from "@/components/HostPicksCard";
import { SkipSaleBanner } from "@/components/SkipSale";
import { RateHostCard } from "@/components/RateHostCard";
import { FollowButton } from "@/components/follows/FollowButton";
import { ScheduleCard } from "@/components/follows/ScheduleCard";
import { EventPosters } from "@/components/follows/EventPosters";
import { ReportDialog } from "@/components/ReportDialog";
import { BadgeList, GOLD_RING, StarsDisplay, TopHostPlaque } from "@/components/badges/Badges";
import { imageUrlForKey } from "@/components/ImageUpload";
import { TipDialog } from "@/components/TipDialog";
import { SongWarsCard, SongWarsChip } from "@/components/battles/SongWarsCard";

const QUEUE_REFRESH_MS = 8_000;
const STATION_REFRESH_MS = 30_000;

function platformLabel(platform?: string) {
  switch (platform) {
    case "TWITCH":
      return "Twitch";
    case "YOUTUBE":
      return "YouTube";
    case "TIKTOK":
      return "TikTok";
    case "KICK":
      return "Kick";
    case "FACEBOOK":
      return "Facebook";
    default:
      return "their stream";
  }
}

export default function StationVanityPage() {
  const params = useParams();
  const hostname = (params?.hostname as string)?.toLowerCase().trim();

  if (RESERVED_SLUGS.includes(hostname as any)) {
    notFound();
  }

  const [station, setStation] = React.useState<PublicStationDetail | null>(null);
  const [queueEntries, setQueueEntries] = React.useState<PublicQueueEntry[]>([]);
  const [supporters, setSupporters] = React.useState<TopSupportersResponse | null>(null);
  const [rating, setRating] = React.useState<HostRatingSummary | null>(null);
  const [reportingHost, setReportingHost] = React.useState(false);
  const [isLoading, setIsLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [isSubmissionModalOpen, setIsSubmissionModalOpen] = React.useState(false);
  // Song Wars (song battles) state, reported by its card, for the banner chip
  const [songWars, setSongWars] = React.useState<BattleState | null>(null);
  const [isTipOpen, setIsTipOpen] = React.useState(false);
  const [tipNotice, setTipNotice] = React.useState<"success" | "cancelled" | null>(null);

  // Back from Stripe's checkout page (?tip=success / ?tip=cancelled&tip_id=…)
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tip = params.get("tip");
    if (tip !== "success" && tip !== "cancelled") return;
    setTipNotice(tip);
    const tipId = params.get("tip_id");
    if (tip === "cancelled" && tipId) api.tips.cancel(tipId).catch(() => {});
    params.delete("tip");
    params.delete("tip_id");
    const rest = params.toString();
    window.history.replaceState(null, "", window.location.pathname + (rest ? `?${rest}` : ""));
  }, []);

  const liveSession = station?.currentSession ?? null;
  // The host streams on TheQueue right now (instead of, or as well as, TikTok/Twitch)
  const onSiteAudio = useOnSiteAudio(liveSession?.id ?? null, Boolean(liveSession?.onSiteAudio));
  // A paused broadcast is still on air: keep showing its queue
  const isLive = Boolean(
    station?.isLive && liveSession && (liveSession.status === "LIVE" || liveSession.status === "PAUSED"),
  );
  const sessionId = isLive ? liveSession!.id : null;
  const showPinnedSubmit = isLive && Boolean(liveSession?.submissionsOpen);

  // Phones pin Submit above the tab bar: leave room for it at the end of the page
  React.useEffect(() => {
    if (!showPinnedSubmit) return;
    const root = document.documentElement;
    root.style.setProperty("--qt-pinned-bottom", "4rem");
    return () => {
      root.style.removeProperty("--qt-pinned-bottom");
    };
  }, [showPinnedSubmit]);

  const fetchStation = React.useCallback(
    async (silent = false) => {
      if (!hostname) return;
      if (!silent) setIsLoading(true);
      try {
        const stationData = await api.stations.getByHostname(hostname);
        setStation(stationData);
        setError(null);
        api.stations.getTopSupporters(hostname).then(setSupporters).catch(() => {});
      } catch (err: any) {
        if (err?.status === 404) notFound();
        if (!silent) setError(err?.message || "Couldn't load this station");
      } finally {
        setIsLoading(false);
      }
    },
    [hostname],
  );

  const { user } = useAuth();
  const [isModerator, setIsModerator] = React.useState(false);
  // Back from Stripe after boosting someone's song (?boost=success|cancelled&payment_id=…)
  const [boostNotice, setBoostNotice] = React.useState<string | null>(null);
  React.useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const outcome = q.get("boost");
    if (!outcome) return;
    const paymentId = q.get("payment_id");
    if (outcome === "success") {
      setBoostNotice("Thanks! The song moves up as soon as your payment goes through, and the host will see you boosted it.");
    } else {
      setBoostNotice("Boost cancelled. You weren't charged.");
      if (paymentId) api.submissions.cancelCheckout(paymentId).catch(() => {});
    }
    window.history.replaceState(null, "", window.location.pathname);
  }, []);
  // Signed out: the host may take songs without an account (free line only)
  const [guestOpen, setGuestOpen] = React.useState(false);
  const [guestStatus, setGuestStatus] = React.useState<GuestSubmitStatus | null>(null);
  const stationSlug = station?.slug ?? hostname;
  const freeLineOpen = Boolean(liveSession?.freeLineOpen);
  React.useEffect(() => {
    if (user || !isLive || !stationSlug) return setGuestStatus(null);
    api.stations.guestStatus(stationSlug).then(setGuestStatus).catch(() => setGuestStatus(null));
  }, [user, isLive, stationSlug, freeLineOpen, liveSession?.submissionsOpen]);
  const openSubmit = () => (!user && guestStatus?.open ? setGuestOpen(true) : setIsSubmissionModalOpen(true));

  React.useEffect(() => {
    if (!user || !hostname) return setIsModerator(false);
    api.mod.check(hostname).then((r) => setIsModerator(r.moderator)).catch(() => setIsModerator(false));
  }, [user, hostname]);
  const [myPositions, setMyPositions] = React.useState<MyQueuePosition[]>([]);
  // Your songs in this live, with what you can do to each (change, upgrade)
  const [mySubs, setMySubs] = React.useState<UserSubmissionSummary[]>([]);
  const [changeTarget, setChangeTarget] = React.useState<UserSubmissionSummary | null>(null);
  const [upgradeTarget, setUpgradeTarget] = React.useState<UserSubmissionSummary | null>(null);
  const [songNotice, setSongNotice] = React.useState<string | null>(null);
  const subForEntry = (queueEntryId: string) => mySubs.find((s) => s.queueEntry?.id === queueEntryId);

  const fetchQueue = React.useCallback(async () => {
    if (!sessionId) return;
    try {
      setQueueEntries((await api.liveSessions.getPublicQueue(sessionId)) || []);
    } catch {
      /* keep showing the last queue we had */
    }
    if (user) {
      api.liveSessions.getMyPositions(sessionId).then(setMyPositions).catch(() => {});
      api.submissions.getMine(sessionId).then(setMySubs).catch(() => {});
    }
  }, [sessionId, user]);

  React.useEffect(() => {
    fetchStation();
    const timer = setInterval(() => fetchStation(true), STATION_REFRESH_MS);
    return () => clearInterval(timer);
  }, [fetchStation]);

  // Live messages: the queue (and the player, when it changes) update as they happen
  const liveConnected = useLiveNudge(sessionId, (kind) => {
    fetchQueue();
    if (kind === "all") fetchStation(true);
  });

  React.useEffect(() => {
    if (!sessionId) {
      setQueueEntries([]);
      return;
    }
    fetchQueue();
    // A slow check while live messages flow; the usual pace while they don't
    const timer = setInterval(fetchQueue, liveConnected ? QUEUE_REFRESH_MS * 4 : QUEUE_REFRESH_MS);
    return () => clearInterval(timer);
  }, [sessionId, fetchQueue, liveConnected]);

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center py-28 space-y-4">
        <Loader2 className="h-10 w-10 animate-spin text-violet-500" />
        <p className="text-sm text-zinc-400">Loading station…</p>
      </div>
    );
  }

  if (error || !station) {
    return (
      <div className="text-center py-16 space-y-4 max-w-md mx-auto px-4">
        <div className="h-14 w-14 rounded-full bg-red-950/50 border border-red-800 text-red-400 flex items-center justify-center mx-auto">
          <AlertCircle className="h-7 w-7" />
        </div>
        <h2 className="text-xl font-bold text-zinc-100">Station not available</h2>
        <p className="text-sm text-zinc-400">{error || "This station couldn't be found."}</p>
        <div className="pt-2 flex items-center justify-center gap-3">
          <Link href="/hosts">
            <Button variant="primary" size="sm" className="gap-2">
              <ArrowLeft className="h-4 w-4" /> Browse stations
            </Button>
          </Link>
          <Button variant="outline" size="sm" onClick={() => fetchStation()}>
            Retry
          </Button>
        </div>
      </div>
    );
  }

  // On air here right now, or the host's chosen platform is TheQueue
  const streamingHere = (isLive && onSiteAudio) || Boolean(station.streamsOnSite);
  const platform = streamingHere ? "TheQueue" : platformLabel(station.primaryStreamingPlatform);
  // Streaming here: no link out to TikTok/Twitch, the player below is the stream
  const streamUrl = streamingHere ? null : liveSession?.streamUrl || station.streamUrl || null;
  const queueHidden = station.publicQueueVisibilityMode === "HIDE_PUBLIC_QUEUE";
  // Each of your songs in the color of the line it waits in
  const liveLines = liveSession?.lines ?? [];
  const colors = lineColors(liveLines);
  const playingId = queueEntries.find((e) => e.status === "PLAYING")?.id ?? liveSession?.currentTrack?.songName ?? "";
  const lineColorOf = (queueEntryId: string) =>
    colors.get(queueEntries.find((e) => e.id === queueEntryId)?.lineId ?? "") ?? NEUTRAL_LINE;

  return (
    <div className="space-y-6 pb-24 md:pb-8">
      <OnAirMoment positions={myPositions} colorOf={lineColorOf} streamUrl={streamUrl} platformLabel={platform} />
      <Link
        href="/hosts"
        className="inline-flex items-center gap-1.5 text-xs text-zinc-400 hover:text-zinc-200 transition-colors min-h-[44px]"
      >
        <ArrowLeft className="h-3.5 w-3.5" /> All stations
      </Link>

      {tipNotice && (
        <div
          role="status"
          className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-sm ${
            tipNotice === "success"
              ? "border-rose-500/40 bg-rose-500/10 text-rose-100"
              : "border-zinc-700 bg-zinc-900 text-zinc-300"
          }`}
        >
          {tipNotice === "success" ? (
            <Heart className="h-4 w-4 shrink-0 fill-current text-rose-400" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-zinc-500" />
          )}
          <span className="flex-1">
            {tipNotice === "success"
              ? `Thanks for the tip! ${station.hostName} will see it in their payments.`
              : "Tip cancelled. You weren't charged."}
          </span>
          <button type="button" onClick={() => setTipNotice(null)} aria-label="Dismiss" className="text-zinc-400 hover:text-zinc-100">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* ── Banner header: station art, photo, name and the main actions ── */}
      <section
        className={`relative overflow-hidden rounded-3xl border glass ${station.trusted ? GOLD_RING : ""}`}
      >
        <div className="relative h-40 sm:h-56 lg:h-64 overflow-hidden">
          {station.bannerImageKey ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={imageUrlForKey(station.bannerImageKey)!}
              alt=""
              className="h-full w-full object-cover"
            />
          ) : (
            <div
              aria-hidden="true"
              className="h-full w-full bg-[radial-gradient(90%_120%_at_0%_0%,var(--color-violet-500)_0%,transparent_60%),radial-gradient(80%_120%_at_100%_100%,var(--color-violet-400)_0%,transparent_55%)] opacity-60"
            />
          )}
          <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-zinc-900 via-zinc-900/40 to-transparent" />
          {isLive && <div aria-hidden="true" className="qt-scan absolute inset-0" />}

          <div className="absolute left-4 top-4 sm:left-6 sm:top-6 flex items-center gap-2 flex-wrap">
            {isLive ? (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-live px-3 py-1 text-xs font-black uppercase tracking-wider text-white glow-live">
                <span className="relative flex h-1.5 w-1.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-white opacity-75" />
                  <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-white" />
                </span>
                Live on {platform}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-950/70 px-3 py-1 text-xs font-bold uppercase tracking-wider text-zinc-400 backdrop-blur">
                <span className="h-1.5 w-1.5 rounded-full bg-zinc-500" /> Offline
              </span>
            )}
            <span className="rounded-full bg-zinc-950/70 px-2.5 py-1 text-xs font-mono text-zinc-300 backdrop-blur">
              /{station.slug}
            </span>
            {isLive && (songWars?.enabled || songWars?.game?.status === "ACTIVE") && <SongWarsChip />}
          </div>
        </div>

        <div className="relative px-4 pb-5 sm:px-8 sm:pb-7">
          <div className="-mt-14 sm:-mt-16 flex flex-col md:flex-row md:items-end gap-4 md:gap-6">
            <div
              className={`h-24 w-24 sm:h-32 sm:w-32 shrink-0 overflow-hidden rounded-3xl border-4 border-zinc-900 bg-gradient-to-br from-violet-500 to-violet-800 flex items-center justify-center text-4xl font-black text-white shadow-2xl ${
                isLive ? "glow" : ""
              }`}
            >
              {station.profileImageKey ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={imageUrlForKey(station.profileImageKey)!} alt="" className="h-full w-full object-cover" />
              ) : (
                station.stationName.charAt(0).toUpperCase()
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-1.5">
              {station.trusted && <TopHostPlaque />}
              <h1 className="text-3xl sm:text-5xl font-bold text-zinc-50 break-words leading-tight">
                {station.stationName}
              </h1>
              <div className="flex items-center gap-x-3 gap-y-1 flex-wrap">
                <p className="text-sm font-medium text-zinc-400">
                  Hosted by <span className="text-violet-300">{station.hostName}</span>
                </p>
                <StarsDisplay rating={rating ?? station.rating} />
              </div>
            </div>

            {/* Main actions */}
            <div className="flex flex-col sm:flex-row gap-2.5 md:shrink-0">
              {isLive && liveSession && (
                <Button
                  variant="primary"
                  size="lg"
                  disabled={!liveSession.submissionsOpen}
                  onClick={openSubmit}
                  className="gap-2 h-12 px-6"
                >
                  <Send className="h-4 w-4" />
                  {liveSession.submissionsOpen ? "Submit a track" : "Submissions paused"}
                </Button>
              )}
              {streamUrl && (
                <a
                  href={streamUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-2 px-5 h-12 rounded-lg border border-white/15 bg-white/5 text-zinc-50 text-sm font-bold hover:bg-white/10 backdrop-blur transition-colors"
                >
                  <Tv className="h-4 w-4" />
                  {isLive ? `Watch on ${platform}` : `Follow on ${platform}`}
                </a>
              )}
            </div>
          </div>

          <div className="mt-4 flex items-center gap-2 flex-wrap">
            <FollowButton hostname={station.slug} hostName={station.hostName} />
            {isModerator && (
              <Link
                href={`/mod/${station.slug}`}
                className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/50 bg-emerald-500/10 px-3 h-8 text-xs font-bold text-emerald-200 hover:bg-emerald-500/20"
              >
                <ShieldCheck className="h-3.5 w-3.5" /> Moderate the queue
              </Link>
            )}
          </div>
        </div>
      </section>

      {/* ── Two columns: the live queue, and everything about taking part ── */}
      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] gap-6 items-start">
        <div className="space-y-6 min-w-0">
          {boostNotice && (
            <p role="status" className="rounded-xl border border-fuchsia-500/40 bg-fuchsia-500/10 p-3 text-sm text-fuchsia-100">
              {boostNotice}
            </p>
          )}

          {/* A collab live: this station shares another host's live and queue */}
          {station.collab && (
            <div role="status" className="rounded-2xl border border-fuchsia-500/40 bg-fuchsia-500/10 p-4 text-sm text-fuchsia-50">
              <p className="font-bold">Collab live</p>
              <p className="mt-1 text-xs text-fuchsia-100/90">
                {station.hostName} is live together with{" "}
                {station.collab.hosts
                  .filter((h) => h.slug !== station.slug)
                  .map((h, i, all) => (
                    <React.Fragment key={h.slug}>
                      {i > 0 && (i === all.length - 1 ? " and " : ", ")}
                      <Link href={`/${h.slug}`} className="font-semibold underline underline-offset-2">
                        {h.hostName}
                      </Link>
                    </React.Fragment>
                  ))}
                . Songs you send here join the shared queue on {station.collab.leadStationName}.
              </p>
            </div>
          )}

          {/* A skip sale the host is running: sale prices and time left (not during a collab, whose prices are the lead's) */}
          {!station.collab && (
            <SkipSaleBanner
              hostname={station.slug}
              initial={station.skipSale}
              onSubmit={isLive && liveSession?.submissionsOpen ? openSubmit : undefined}
            />
          )}

          {/* Your own songs in this live: place in line and rough wait */}
          {isLive && myPositions.length > 0 && (
            <section className="rounded-3xl border border-white/15 glass p-4 sm:p-5" aria-label="Your songs in this live">
              <h2 className="font-display text-lg font-bold text-zinc-50">{myPositions.length === 1 ? "Your song" : "Your songs"}</h2>
              <ul className="mt-3 space-y-4">
                {myPositions.map((p) => (
                  <li
                    key={p.submissionId}
                    className="flex items-center gap-4"
                    style={{ "--line": lineColorOf(p.queueEntryId) } as React.CSSProperties}
                  >
                    <span
                      key={p.position}
                      className="qt-my-place grid h-16 w-16 shrink-0 place-items-center rounded-full font-display text-2xl font-bold tabular-nums"
                      aria-hidden="true"
                    >
                      {p.position === 0 ? <Radio className="h-7 w-7" /> : p.position}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <p className="break-words text-base font-semibold leading-snug text-zinc-50">{p.songName}</p>
                      <div className="flex flex-wrap items-center gap-2">
                        <QueuePositionPill position={p} />
                        <OwnSongActions
                          submission={mySubs.find((s) => s.id === p.submissionId)}
                          onChange={setChangeTarget}
                          onUpgrade={setUpgradeTarget}
                        />
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
              {songNotice && (
                <p role="status" className="mt-3 text-sm text-emerald-300">
                  {songNotice}
                </p>
              )}
            </section>
          )}

          {/* Events: up top while off air, below the queue while live */}
          {!isLive && (
            <EventPosters
              schedule={station.schedule ?? []}
              hostName={station.hostName}
              photoUrl={imageUrlForKey(station.profileImageKey)}
            />
          )}

          {/* Song Wars: battles between songs in the line, when the host has it on */}
          {isLive && liveSession && (
            <SongWarsCard
              sessionId={liveSession.id}
              slug={station.slug}
              submissionsOpen={Boolean(liveSession.submissionsOpen)}
              onSubmit={openSubmit}
              onState={setSongWars}
            />
          )}

          {isLive && liveSession && (
            <ListenLive
              sessionId={liveSession.id}
              onAir={onSiteAudio}
              expected={Boolean(station.streamsOnSite)}
              hostName={station.hostName}
            />
          )}

          {/* Live chat, for hosts who stream on TheQueue */}
          {isLive && liveSession && station.streamsOnSite && <LiveChat sessionId={liveSession.id} slug={station.slug} />}

          {isLive && liveSession ? (
            <PublicQueueView
              entries={queueEntries}
              lines={liveSession.lines}
              currentTrack={liveSession.currentTrack}
              streamUrl={streamUrl}
              platformLabel={platform}
              hidden={queueHidden}
              highlightIds={new Set(myPositions.map((p) => p.queueEntryId))}
              ownActions={(entryId) => (
                <OwnSongActions compact submission={subForEntry(entryId)} onChange={setChangeTarget} onUpgrade={setUpgradeTarget} />
              )}
            />
          ) : (
            <Card className="border-dashed p-8 sm:p-10 text-center space-y-3">
              <div className="h-14 w-14 rounded-2xl bg-zinc-800/80 text-zinc-500 flex items-center justify-center mx-auto">
                <Radio className="h-7 w-7" />
              </div>
              <h3 className="font-display text-xl font-bold text-zinc-100">Not live right now</h3>
              <p className="text-sm text-zinc-400 max-w-sm mx-auto">
                When {station.hostName} goes live on {platform}, the queue and submissions open here.
              </p>
              <div className="pt-2">
                <Link href="/hosts">
                  <Button variant="outline" size="sm" className="gap-2">
                    <Music className="h-4 w-4 text-violet-400" /> See who's live
                  </Button>
                </Link>
              </div>
            </Card>
          )}

          {/* What already played: in this live, or in the last one while offline */}
          <PlayedSongs
            hostname={station.slug}
            hostName={station.hostName}
            lines={isLive ? liveSession?.lines : undefined}
            refreshKey={`${sessionId}/${playingId}`}
            mine={new Set(mySubs.flatMap((s) => (s.queueEntry ? [s.queueEntry.id] : [])))}
          />

          {isLive && (
            <EventPosters
              schedule={station.schedule ?? []}
              hostName={station.hostName}
              photoUrl={imageUrlForKey(station.profileImageKey)}
            />
          )}
        </div>

        {/* Side column */}
        <aside className="space-y-4 lg:sticky lg:top-24">
          {/* Quick facts */}
          <div className="grid grid-cols-3 gap-2.5">
            <div className="rounded-2xl border glass p-3 text-center">
              <Users className="mx-auto h-4 w-4 text-violet-300" />
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-zinc-50">{station.queueCount ?? 0}</p>
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">In queue</p>
            </div>
            <div className="rounded-2xl border glass p-3 text-center">
              <Clock className="mx-auto h-4 w-4 text-violet-300" />
              <p className="mt-1 font-display text-xl font-bold tabular-nums text-zinc-50">
                {Math.floor(station.maxTrackDurationSeconds / 60)}m
                {station.maxTrackDurationSeconds % 60 ? ` ${station.maxTrackDurationSeconds % 60}s` : ""}
              </p>
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Max length</p>
            </div>
            <div className="rounded-2xl border glass p-3 text-center">
              <ShieldCheck className="mx-auto h-4 w-4 text-violet-300" />
              <p
                className={`mt-1 font-display text-base font-bold leading-7 ${
                  station.explicitContentAllowed ? "text-emerald-400" : "text-amber-400"
                }`}
              >
                {station.explicitContentAllowed ? "Explicit OK" : "Clean only"}
              </p>
              <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">Content</p>
            </div>
          </div>

          <Card className="p-5 space-y-4">
            {isLive && liveSession?.liveTitle && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">On stream now</p>
                <p className="mt-1 text-sm text-zinc-100">{liveSession.liveTitle}</p>
              </div>
            )}
            {station.description && (
              <p className="text-sm text-zinc-300 leading-relaxed">{station.description}</p>
            )}
            <ScheduleCard schedule={station.schedule ?? []} isLive={isLive} />
            {station.acceptedContentRules && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">More information</p>
                <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-zinc-300">
                  {station.acceptedContentRules}
                </p>
              </div>
            )}

            {(station.discordUrl || station.tipsEnabled) && (
              <div className="space-y-2.5">
                {/* Discord: only when the host has added an invite */}
                {station.discordUrl && (
                  <a
                    href={station.discordUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-lg bg-[#5865F2] text-white text-sm font-bold hover:bg-[#4752C4] transition-colors"
                  >
                    <DiscordIcon className="h-5 w-5" /> Join {station.hostName}&apos;s Discord
                  </a>
                )}

                {/* Tips work whether or not the host is live */}
                {station.tipsEnabled && (
                  <button
                    type="button"
                    onClick={() => setIsTipOpen(true)}
                    className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-200 text-sm font-bold hover:bg-rose-500/20 transition-colors"
                  >
                    <Heart className="h-4 w-4 fill-current text-rose-400" /> Tip {station.hostName}
                  </button>
                )}
              </div>
            )}
          </Card>

          {/* How it works: the music plays on the host's stream, not here */}
          <div className="rounded-2xl border glass p-5">
            <p className="text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-2">
              <Headphones className="h-3.5 w-3.5 text-violet-400" /> How it works
            </p>
            <ol className="mt-3 space-y-2.5 text-sm text-zinc-300">
              <li className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-violet-500/15 text-xs font-bold text-violet-300">1</span>
                Submit your track here{isLive ? "" : " when the host is live"}.
              </li>
              <li className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-violet-500/15 text-xs font-bold text-violet-300">2</span>
                Follow its place in the queue on this page.
              </li>
              <li className="flex gap-3">
                <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-violet-500/15 text-xs font-bold text-violet-300">3</span>
                <span>
                  Join {station.hostName}'s stream on {platform} to hear it played and reviewed. Tracks
                  don't play on this website.
                </span>
              </li>
            </ol>
          </div>

          {station.hostBadges && station.hostBadges.length > 0 && (
            <section className="rounded-2xl border glass p-5 space-y-3">
              <h2 className="text-base font-bold text-zinc-100">Host badges</h2>
              <BadgeList badges={station.hostBadges} />
            </section>
          )}
        </aside>
      </div>

      {/* Phones: keep Submit in reach while scrolling the queue */}
      {showPinnedSubmit && (
        <div className="md:hidden fixed inset-x-3 qt-above-tabbar z-30">
          <Button
            variant="primary"
            size="lg"
            onClick={openSubmit}
            className="w-full gap-2 h-12 shadow-2xl"
          >
            <Send className="h-4 w-4" /> Submit a track
          </Button>
        </div>
      )}

      {/* The live's own highlights first, then rating, with reporting last */}
      {isLive && liveSession && <HostPicksCard sessionId={liveSession.id} hostName={station.hostName} />}

      <TopSupportersCard data={supporters} hostName={station.hostName} />

      <RateHostCard hostname={station.slug} hostName={station.hostName} onRated={(r) => setRating(r.summary)} />

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setReportingHost(true)}
          className="inline-flex items-center gap-1.5 min-h-[44px] text-xs text-zinc-500 hover:text-rose-300"
        >
          <Flag className="h-3.5 w-3.5" /> Report this host
        </button>
      </div>
      <ReportDialog
        open={reportingHost}
        onClose={() => setReportingHost(false)}
        targetType="HOST"
        targetId={station.slug}
        targetLabel={`${station.stationName} (hosted by ${station.hostName})`}
      />

      {station.tipsEnabled && (
        <TipDialog
          open={isTipOpen}
          onClose={() => setIsTipOpen(false)}
          hostname={station.slug}
          stationName={station.stationName}
          hostName={station.hostName}
        />
      )}

      {isLive && liveSession && station && !user && (
        <GuestSubmitDialog
          slug={stationSlug}
          stationName={station.stationName}
          files={guestStatus?.files}
          isOpen={guestOpen}
          onClose={() => setGuestOpen(false)}
          onSent={() => fetchQueue()}
        />
      )}
      {isLive && liveSession && (
        <SubmissionModal
          isOpen={isSubmissionModalOpen}
          onClose={() => setIsSubmissionModalOpen(false)}
          sessionId={liveSession.id}
          sessionTitle={station.stationName}
          liveTitle={liveSession.liveTitle}
          moreInfo={station.acceptedContentRules}
          lines={liveSession.lines}
          waiting={queueEntries}
          onSubmissionSuccess={() => {
            fetchQueue();
            fetchStation(true);
          }}
        />
      )}
      <ChangeSongDialog
        submission={changeTarget}
        onClose={() => setChangeTarget(null)}
        onChanged={(text) => {
          setSongNotice(text);
          fetchQueue();
        }}
      />
      <UpgradeModal
        isOpen={Boolean(upgradeTarget)}
        onClose={() => setUpgradeTarget(null)}
        submission={upgradeTarget}
        onUpgradeSuccess={() => fetchQueue()}
      />
    </div>
  );
}

/** Discord's logo mark (Clyde), for the Join Discord button */
function DiscordIcon({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
      <path d="M20.32 4.37a19.8 19.8 0 0 0-4.89-1.52.07.07 0 0 0-.08.04c-.21.38-.45.87-.61 1.25a18.27 18.27 0 0 0-5.49 0 12.6 12.6 0 0 0-.62-1.25.08.08 0 0 0-.08-.04 19.74 19.74 0 0 0-4.88 1.52.07.07 0 0 0-.03.03C.53 9.05-.32 13.58.1 18.06a.08.08 0 0 0 .03.05 19.9 19.9 0 0 0 5.99 3.03.08.08 0 0 0 .08-.03c.46-.63.87-1.3 1.23-1.99a.08.08 0 0 0-.04-.1 13.1 13.1 0 0 1-1.87-.9.08.08 0 0 1-.01-.12l.37-.29a.07.07 0 0 1 .08-.01c3.93 1.79 8.18 1.79 12.07 0a.07.07 0 0 1 .08.01l.37.29a.08.08 0 0 1-.01.13c-.6.35-1.22.65-1.87.89a.08.08 0 0 0-.04.11c.36.7.78 1.36 1.23 1.99a.08.08 0 0 0 .08.03 19.84 19.84 0 0 0 6-3.03.08.08 0 0 0 .03-.05c.5-5.18-.84-9.67-3.55-13.66a.06.06 0 0 0-.03-.03zM8.02 15.33c-1.18 0-2.16-1.09-2.16-2.42 0-1.34.96-2.42 2.16-2.42 1.21 0 2.18 1.09 2.16 2.42 0 1.33-.96 2.42-2.16 2.42zm7.97 0c-1.18 0-2.15-1.09-2.15-2.42 0-1.34.95-2.42 2.15-2.42 1.21 0 2.18 1.09 2.16 2.42 0 1.33-.95 2.42-2.16 2.42z" />
    </svg>
  );
}
