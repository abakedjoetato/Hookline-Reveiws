"use client";

import * as React from "react";
import { useParams, notFound } from "next/navigation";
import Link from "next/link";
import { Button, Badge, Card } from "@platform/ui";
import { PublicStationDetail, PublicQueueEntry, TopSupportersResponse, HostRatingSummary, MyQueuePosition, UserSubmissionSummary } from "@platform/types";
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
import { QueuePositionPill } from "@/components/QueuePositionPill";
import { useAuth } from "@/providers/AuthProvider";
import { TopSupportersCard } from "@/components/TopSupportersCard";
import { RateHostCard } from "@/components/RateHostCard";
import { FollowButton } from "@/components/follows/FollowButton";
import { ScheduleCard } from "@/components/follows/ScheduleCard";
import { ReportDialog } from "@/components/ReportDialog";
import { BadgeList, GOLD_RING, StarsDisplay, TopHostPlaque } from "@/components/badges/Badges";
import { imageUrlForKey } from "@/components/ImageUpload";
import { TipDialog } from "@/components/TipDialog";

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
  // A paused broadcast is still on air: keep showing its queue
  const isLive = Boolean(
    station?.isLive && liveSession && (liveSession.status === "LIVE" || liveSession.status === "PAUSED"),
  );
  const sessionId = isLive ? liveSession!.id : null;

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

  React.useEffect(() => {
    if (!sessionId) {
      setQueueEntries([]);
      return;
    }
    fetchQueue();
    const timer = setInterval(fetchQueue, QUEUE_REFRESH_MS);
    return () => clearInterval(timer);
  }, [sessionId, fetchQueue]);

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

  const platform = platformLabel(station.primaryStreamingPlatform);
  const streamUrl = liveSession?.streamUrl || station.streamUrl || null;
  const queueHidden = station.publicQueueVisibilityMode === "HIDE_PUBLIC_QUEUE";

  return (
    <div className="space-y-6 pb-20 md:pb-8">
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

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-6 items-start">
        {/* ── Station info + how to take part ── */}
        <div className="space-y-6">
          <Card className="border-zinc-800 bg-gradient-to-b from-zinc-900 to-zinc-950 p-5 sm:p-6 space-y-5 overflow-hidden">
            {station.bannerImageKey && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={imageUrlForKey(station.bannerImageKey)!}
                alt=""
                className="-mx-5 sm:-mx-6 -mt-5 sm:-mt-6 mb-1 h-36 sm:h-44 w-[calc(100%+2.5rem)] sm:w-[calc(100%+3rem)] max-w-none object-cover"
              />
            )}
            <div className="flex items-center gap-2 flex-wrap">
              {isLive ? (
                <Badge variant="success" className="gap-1.5 text-[11px] font-bold">
                  <span className="relative flex h-2 w-2">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                    <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                  </span>
                  LIVE ON {platform.toUpperCase()}
                </Badge>
              ) : (
                <Badge variant="secondary" className="gap-1.5 text-[11px]">
                  <span className="h-2 w-2 rounded-full bg-zinc-500" />
                  OFFLINE
                </Badge>
              )}
              <span className="text-xs font-mono px-2 py-0.5 rounded bg-violet-950/60 text-violet-300 border border-violet-800/40">
                /{station.slug}
              </span>
            </div>

            <div className="flex items-center gap-4">
              {station.profileImageKey && (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={imageUrlForKey(station.profileImageKey)!}
                  alt=""
                  className={`h-16 w-16 shrink-0 rounded-full object-cover border border-zinc-700 ${station.trusted ? GOLD_RING : ""}`}
                />
              )}
              <div className="min-w-0">
              {station.trusted && <TopHostPlaque className="mb-1.5" />}
              <h1 className="text-3xl sm:text-4xl font-black text-zinc-50 tracking-tight break-words">
                {station.stationName}
              </h1>
              <p className="text-sm font-semibold text-violet-400 mt-1">Hosted by {station.hostName}</p>
              <div className="mt-1.5">
                <StarsDisplay rating={rating ?? station.rating} />
              </div>
              </div>
            </div>

            <FollowButton hostname={station.slug} hostName={station.hostName} />
            {isModerator && (
              <Link
                href={`/mod/${station.slug}`}
                className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/50 bg-emerald-500/10 px-3 h-8 text-xs font-bold text-emerald-200 hover:bg-emerald-500/20"
              >
                <ShieldCheck className="h-3.5 w-3.5" /> Moderate the queue
              </Link>
            )}

            {isLive && liveSession?.liveTitle && (
              <p className="text-sm text-zinc-200">
                <span className="text-zinc-500">On stream now: </span>
                {liveSession.liveTitle}
              </p>
            )}

            {station.description && (
              <p className="text-sm text-zinc-300 leading-relaxed">{station.description}</p>
            )}

            <ScheduleCard schedule={station.schedule ?? []} isLive={isLive} />

            {/* Primary actions */}
            <div className="flex flex-col sm:flex-row gap-3">
              {streamUrl && (
                <a
                  href={streamUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 h-12 rounded-lg bg-zinc-100 text-zinc-900 text-sm font-bold hover:bg-white transition-colors"
                >
                  <Tv className="h-4 w-4" />
                  {isLive ? `Watch & listen on ${platform}` : `Follow on ${platform}`}
                </a>
              )}
              {isLive && liveSession && (
                <Button
                  variant="primary"
                  size="lg"
                  disabled={!liveSession.submissionsOpen}
                  onClick={() => setIsSubmissionModalOpen(true)}
                  className="flex-1 gap-2 h-12"
                >
                  <Send className="h-4 w-4" />
                  {liveSession.submissionsOpen ? "Submit a track" : "Submissions paused"}
                </Button>
              )}
            </div>

            {boostNotice && (
              <p role="status" className="rounded-xl border border-fuchsia-500/40 bg-fuchsia-500/10 p-3 text-sm text-fuchsia-100">
                {boostNotice}
              </p>
            )}

            {/* Your own songs in this live: place in line and rough wait */}
            {isLive && myPositions.length > 0 && (
              <div className="rounded-xl border border-violet-500/30 bg-violet-500/5 p-3 space-y-2" aria-label="Your songs in this live">
                <p className="text-xs font-bold uppercase tracking-wider text-violet-300">Your songs in line</p>
                <ul className="space-y-2">
                  {myPositions.map((p) => (
                    <li key={p.submissionId} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-zinc-100 truncate">{p.songName}</span>
                        <QueuePositionPill position={p} />
                      </div>
                      <OwnSongActions
                        submission={mySubs.find((s) => s.id === p.submissionId)}
                        onChange={setChangeTarget}
                        onUpgrade={setUpgradeTarget}
                      />
                    </li>
                  ))}
                </ul>
                {songNotice && (
                  <p role="status" className="text-xs text-emerald-300">
                    {songNotice}
                  </p>
                )}
              </div>
            )}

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

            {/* How it works: the music plays on the host's stream, not here */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
              <p className="text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-2">
                <Headphones className="h-3.5 w-3.5 text-violet-400" /> How it works
              </p>
              <ol className="mt-3 space-y-2 text-sm text-zinc-300">
                <li className="flex gap-2">
                  <span className="text-violet-400 font-bold">1</span>
                  Submit your track here{isLive ? "" : " when the host is live"}.
                </li>
                <li className="flex gap-2">
                  <span className="text-violet-400 font-bold">2</span>
                  Follow its place in the queue on this page.
                </li>
                <li className="flex gap-2">
                  <span className="text-violet-400 font-bold">3</span>
                  Join {station.hostName}'s stream on {platform} to hear it played and reviewed. Tracks
                  don't play on this website.
                </li>
              </ol>
            </div>

            <div className="flex items-center gap-x-4 gap-y-2 flex-wrap pt-1 text-xs text-zinc-400">
              <span className="flex items-center gap-1.5">
                <Clock className="h-3.5 w-3.5 text-zinc-500" />
                Max length{" "}
                <span className="text-zinc-200 font-semibold">
                  {Math.floor(station.maxTrackDurationSeconds / 60)}m
                  {station.maxTrackDurationSeconds % 60 ? ` ${station.maxTrackDurationSeconds % 60}s` : ""}
                </span>
              </span>
              <span className="flex items-center gap-1.5">
                <Users className="h-3.5 w-3.5 text-zinc-500" />
                In queue{" "}
                <span className="text-zinc-200 font-semibold tabular-nums">
                  {station.queueCount ?? 0}
                </span>
              </span>
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-zinc-500" />
                <span className={station.explicitContentAllowed ? "text-emerald-400" : "text-amber-400"}>
                  {station.explicitContentAllowed ? "Explicit OK" : "Clean only"}
                </span>
              </span>
            </div>
            {station.acceptedContentRules && (
              <div className="pt-1">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">More information</p>
                <p className="mt-1 whitespace-pre-line text-xs leading-relaxed text-zinc-300">
                  {station.acceptedContentRules}
                </p>
              </div>
            )}
          </Card>
        </div>

        {/* ── Live queue ── */}
        <div className="space-y-6 lg:sticky lg:top-24">
          {isLive && liveSession ? (
            <PublicQueueView
              entries={queueEntries}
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
            <Card className="border-dashed border-zinc-800 p-8 text-center space-y-3 bg-zinc-900/30">
              <div className="h-12 w-12 rounded-full bg-zinc-900 border border-zinc-800 text-zinc-500 flex items-center justify-center mx-auto">
                <Radio className="h-6 w-6" />
              </div>
              <h3 className="text-base font-bold text-zinc-200">Not live right now</h3>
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
        </div>
      </div>

      {station.hostBadges && station.hostBadges.length > 0 && (
        <section className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 space-y-3">
          <h2 className="text-base font-black text-zinc-100">Host badges</h2>
          <BadgeList badges={station.hostBadges} />
        </section>
      )}

      <RateHostCard hostname={station.slug} hostName={station.hostName} onRated={(r) => setRating(r.summary)} />

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setReportingHost(true)}
          className="inline-flex items-center gap-1.5 text-xs text-zinc-500 hover:text-rose-300"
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

      <TopSupportersCard data={supporters} hostName={station.hostName} />

      {station.tipsEnabled && (
        <TipDialog
          open={isTipOpen}
          onClose={() => setIsTipOpen(false)}
          hostname={station.slug}
          stationName={station.stationName}
          hostName={station.hostName}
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
