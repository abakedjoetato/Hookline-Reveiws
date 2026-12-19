"use client";

import * as React from "react";
import { Button, Badge, Card } from "@platform/ui";
import {
  UserSubmissionSummary,
  QueueStatus,
} from "@platform/types";
import {
  Send,
  Music,
  Clock,
  Sparkles,
  RefreshCw,
  AlertCircle,
  Radio,
  ChevronRight,
  Repeat,
} from "lucide-react";
import Link from "next/link";
import { api } from "../../lib/api";
import { UpgradeModal } from "../../components/UpgradeModal";
import { ChangeSongDialog } from "../../components/ChangeSongDialog";
import { QueuePositionPill } from "../../components/QueuePositionPill";

export default function UserSubmissionsPage() {
  const [submissions, setSubmissions] = React.useState<UserSubmissionSummary[]>([]);
  const [isLoading, setIsLoading] = React.useState(true);
  const [isRefreshing, setIsRefreshing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [activeFilter, setActiveFilter] = React.useState<string>("ALL");

  const [selectedSubmissionForUpgrade, setSelectedSubmissionForUpgrade] =
    React.useState<UserSubmissionSummary | null>(null);
  const [isUpgradeModalOpen, setIsUpgradeModalOpen] = React.useState(false);
  const [changeTarget, setChangeTarget] = React.useState<UserSubmissionSummary | null>(null);

  const fetchSubmissions = async (silent = false) => {
    if (!silent) setIsLoading(true);
    else setIsRefreshing(true);
    setError(null);

    try {
      const data = await api.submissions.getMine();
      setSubmissions(data);
    } catch (err: any) {
      setError(err?.message || "Failed to load submission history");
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  };

  React.useEffect(() => {
    fetchSubmissions();
  }, []);

  // Keep place in line fresh while a song is waiting in a live
  const anyWaiting = submissions.some((s) => s.queuePosition);
  React.useEffect(() => {
    if (!anyWaiting) return;
    const t = setInterval(() => {
      if (document.visibilityState === "visible") fetchSubmissions(true);
    }, 30_000);
    return () => clearInterval(t);
  }, [anyWaiting]);

  // Back from Stripe's checkout page (?payment=success|cancelled&payment_id=…)
  const [paymentNotice, setPaymentNotice] = React.useState<{ tone: "success" | "info"; text: string } | null>(null);
  React.useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get("payment");
    const paymentId = params.get("payment_id");
    if (!outcome) return;
    // Tidy the address bar so a refresh doesn't repeat this
    window.history.replaceState(null, "", window.location.pathname);

    if (outcome === "success") {
      setPaymentNotice({
        tone: "success",
        text: "Payment received. Your song moves into the priority line as soon as Stripe confirms it, usually within a few seconds.",
      });
      // Stripe confirms in the background; refresh a couple of times to pick it up
      const t1 = setTimeout(() => fetchSubmissions(true), 3000);
      const t2 = setTimeout(() => fetchSubmissions(true), 10000);
      return () => {
        clearTimeout(t1);
        clearTimeout(t2);
      };
    }
    if (outcome === "cancelled") {
      setPaymentNotice({ tone: "info", text: "Payment cancelled. You weren't charged." });
      if (paymentId) {
        api.submissions
          .cancelCheckout(paymentId)
          .catch(() => undefined)
          .finally(() => setTimeout(() => fetchSubmissions(true), 2000));
      }
    }
  }, []);

  const filteredSubmissions = React.useMemo(() => {
    return submissions.filter((sub) => {
      if (activeFilter === "IN_QUEUE") {
        return (
          sub.currentQueueStatus === QueueStatus.QUEUED ||
          sub.currentQueueStatus === QueueStatus.NEXT ||
          sub.currentQueueStatus === QueueStatus.PLAYING
        );
      }
      if (activeFilter === "PRIORITY") {
        return sub.isPriority;
      }
      if (activeFilter === "PLAYED") {
        return (
          sub.currentQueueStatus === QueueStatus.COMPLETED ||
          sub.currentQueueStatus === QueueStatus.SKIPPED ||
          sub.currentQueueStatus === QueueStatus.MOVED_TO_HISTORY
        );
      }
      return true;
    });
  }, [submissions, activeFilter]);

  const formatDuration = (seconds: number) => {
    if (!seconds || seconds <= 0) return "--:--";
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  const getStatusBadge = (status: QueueStatus | string) => {
    switch (status) {
      case QueueStatus.PLAYING:
        return <Badge variant="success">Currently Playing</Badge>;
      case QueueStatus.NEXT:
        return <Badge variant="warning">Up Next</Badge>;
      case QueueStatus.QUEUED:
        return <Badge variant="info">In Live Queue</Badge>;
      case QueueStatus.COMPLETED:
        return <Badge variant="secondary">Completed / Reviewed</Badge>;
      case QueueStatus.SKIPPED:
        return <Badge variant="secondary">Skipped</Badge>;
      case QueueStatus.MOVED_TO_HISTORY:
        return <Badge variant="secondary">Archived</Badge>;
      case QueueStatus.REJECTED:
      case QueueStatus.REMOVED:
        return <Badge variant="danger">Disqualified</Badge>;
      default:
        return <Badge variant="secondary">{status}</Badge>;
    }
  };

  const handleOpenUpgrade = (sub: UserSubmissionSummary) => {
    setSelectedSubmissionForUpgrade(sub);
    setIsUpgradeModalOpen(true);
  };

  const filterTabs = [
    { id: "ALL", label: `All (${submissions.length})` },
    {
      id: "IN_QUEUE",
      label: `In Queue (${
        submissions.filter(
          (s) =>
            s.currentQueueStatus === QueueStatus.QUEUED ||
            s.currentQueueStatus === QueueStatus.NEXT ||
            s.currentQueueStatus === QueueStatus.PLAYING,
        ).length
      })`,
    },
    {
      id: "PRIORITY",
      label: `Priority (${submissions.filter((s) => s.isPriority).length})`,
    },
    {
      id: "PLAYED",
      label: `Completed (${
        submissions.filter(
          (s) =>
            s.currentQueueStatus === QueueStatus.COMPLETED ||
            s.currentQueueStatus === QueueStatus.SKIPPED ||
            s.currentQueueStatus === QueueStatus.MOVED_TO_HISTORY,
        ).length
      })`,
    },
  ];

  return (
    <div className="space-y-6 sm:space-y-8 pb-8">
      {paymentNotice && (
        <div
          role="status"
          className={`flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            paymentNotice.tone === "success"
              ? "border-emerald-700/60 bg-emerald-950/40 text-emerald-200"
              : "border-zinc-700 bg-zinc-900 text-zinc-200"
          }`}
        >
          <span>{paymentNotice.text}</span>
          <button
            type="button"
            onClick={() => setPaymentNotice(null)}
            className="text-xs font-semibold opacity-70 hover:opacity-100"
            aria-label="Dismiss"
          >
            ✕
          </button>
        </div>
      )}

      {/* Header */}
      <div className="relative flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-2">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -left-10 -top-16 -z-10 h-56 w-[min(36rem,90vw)] rounded-full bg-violet-600/15 blur-3xl"
        />
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-[0.2em] text-violet-300">Your songs in line</p>
          <h1 className="text-3xl sm:text-5xl font-bold text-zinc-50">My Submissions</h1>
          <p className="text-sm text-zinc-400 max-w-xl">
            Track your song review status, queue positions, and priority upgrades across all stations
          </p>
        </div>

        <Link href="/hosts" className="self-start sm:self-auto">
          <Button variant="primary" size="sm" className="gap-2 min-h-[44px]">
            <Radio className="h-4 w-4" />
            Find Live Stations
          </Button>
        </Link>
      </div>

      {/* Filter Tabs */}
      {submissions.length > 0 && (
        <div className="sticky top-[4.5rem] sm:top-[5.25rem] z-30 flex items-center gap-1.5 overflow-x-auto scrollbar-none rounded-2xl border glass-blur p-2 shadow-[0_12px_40px_-20px_rgb(0_0_0/0.9)]">
          {filterTabs.map((tab) => {
            const isSelected = activeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveFilter(tab.id)}
                aria-pressed={isSelected}
                className={`px-3.5 py-2 rounded-full text-xs font-semibold whitespace-nowrap transition-all min-h-[38px] cursor-pointer border ${
                  isSelected
                    ? "border-violet-400/50 bg-violet-500/20 text-zinc-50 glow-sm"
                    : "border-transparent text-zinc-400 hover:text-zinc-100 hover:bg-white/5"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => fetchSubmissions(true)}
            disabled={isLoading || isRefreshing}
            aria-label="Refresh your submissions"
            title="Refresh"
            className="ml-auto shrink-0 flex h-[38px] w-[38px] items-center justify-center rounded-full text-zinc-400 hover:text-zinc-100 hover:bg-white/5 disabled:opacity-50"
          >
            <RefreshCw className={`h-4 w-4 ${isRefreshing ? "animate-spin" : ""}`} />
          </button>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 p-4 bg-red-950/50 border border-red-800 rounded-lg text-red-300 text-sm">
          <AlertCircle className="h-5 w-5 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Submissions List */}
      {isLoading ? (
        <div className="space-y-2.5" role="status" aria-label="Loading your submissions">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 rounded-2xl border glass animate-pulse" />
          ))}
        </div>
      ) : submissions.length === 0 ? (
        <div className="text-center py-16 border border-dashed border-zinc-700/60 rounded-2xl glass p-8 space-y-4">
          <div className="h-14 w-14 rounded-full bg-zinc-900 text-zinc-500 flex items-center justify-center mx-auto">
            <Send className="h-7 w-7" />
          </div>
          <div className="space-y-1">
            <h3 className="text-lg font-bold text-zinc-100">
              No Submissions Yet
            </h3>
            <p className="text-sm text-zinc-400 max-w-sm mx-auto">
              You haven't submitted any tracks to live sessions yet. Check out currently broadcasting hosts and join their queues!
            </p>
          </div>
          <Link href="/hosts">
            <Button variant="primary" className="gap-2 min-h-[44px]">
              <Radio className="h-4 w-4" /> Browse Live Stations
            </Button>
          </Link>
        </div>
      ) : filteredSubmissions.length === 0 ? (
        <div className="text-center py-12 border border-dashed border-zinc-700/60 rounded-2xl glass p-6 space-y-2">
          <p className="text-sm font-semibold text-zinc-300">
            No submissions in this filter category
          </p>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setActiveFilter("ALL")}
          >
            Show All Submissions
          </Button>
        </div>
      ) : (
        <div className="space-y-3">
          <p className="px-2 text-xs font-semibold text-zinc-500">
            Showing {filteredSubmissions.length} of {submissions.length} submissions
          </p>

          <div className="space-y-3">
            {filteredSubmissions.map((sub, index) => {
              const isQueued = sub.currentQueueStatus === "QUEUED";
              const canUpgrade = isQueued && sub.sessionStatus !== "ENDED";

              return (
                <Card
                  key={sub.id}
                  className={`qt-rise-in p-4 sm:p-5 space-y-4 transition-all hover:border-white/15 ${
                    sub.currentQueueStatus === QueueStatus.PLAYING ? "border-violet-400/40 glow-sm" : ""
                  }`}
                  style={{ "--i": Math.min(index, 10) } as React.CSSProperties}
                >
                  <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                  <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1 w-full sm:w-auto">
                    {sub.artworkUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={sub.artworkUrl}
                        alt=""
                        className="h-14 w-14 rounded-xl object-cover bg-zinc-800 shrink-0 shadow-lg"
                      />
                    ) : (
                      <div className="h-14 w-14 flex items-center justify-center bg-gradient-to-br from-violet-500/30 to-violet-800/30 text-violet-300 rounded-xl shrink-0 ring-1 ring-inset ring-white/10">
                        <Music className="h-6 w-6" />
                      </div>
                    )}

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h4 className="font-bold text-sm sm:text-base text-zinc-100 truncate">
                          {sub.songName}
                        </h4>

                        {sub.isPriority ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded-full bg-violet-500/15 text-violet-200 border border-violet-400/40">
                            <Sparkles className="h-3 w-3" />
                            {sub.tierName || "Priority"}
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded-full bg-zinc-800/80 text-zinc-400 border border-white/5">
                            Free Line
                          </span>
                        )}

                        {getStatusBadge(sub.currentQueueStatus)}
                        {sub.songChangedAt && sub.canChangeSong && (
                          <span className="text-[11px] font-semibold text-sky-300">Changed</span>
                        )}
                      </div>

                      <div className="flex items-center gap-2 text-xs text-zinc-400 mt-1 flex-wrap">
                        <span className="text-zinc-300 font-medium">
                          {sub.artistName}
                        </span>
                        <span>•</span>
                        <Link
                          href={`/session/${sub.liveSessionId}`}
                          className="text-violet-400 hover:text-violet-300 font-medium flex items-center gap-1"
                        >
                          {sub.stationName}
                        </Link>
                        <span>•</span>
                        <span className="flex items-center gap-1 text-zinc-500">
                          <Clock className="h-3 w-3" />
                          {formatDuration(sub.durationSeconds)}
                        </span>
                      </div>
                      {sub.queuePosition && (
                        <div className="mt-2">
                          <QueuePositionPill position={sub.queuePosition} />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Actions & Links */}
                  <div className="flex items-center gap-2 self-end sm:self-center shrink-0 w-full sm:w-auto justify-end flex-wrap">
                    {sub.canChangeSong && (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setChangeTarget(sub)}
                        className="gap-1.5 text-xs min-h-[40px]"
                      >
                        <Repeat className="h-3.5 w-3.5" />
                        Change song
                      </Button>
                    )}
                    {canUpgrade && (
                      <Button
                        variant={sub.isPriority ? "outline" : "primary"}
                        size="sm"
                        onClick={() => handleOpenUpgrade(sub)}
                        className="gap-1.5 text-xs min-h-[40px]"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        {sub.isPriority ? "Move to a higher tier" : "Upgrade to Priority"}
                      </Button>
                    )}

                    <Link href={`/session/${sub.liveSessionId}`} className="w-full sm:w-auto">
                      <Button variant="outline" size="sm" className="gap-1 text-xs w-full sm:w-auto min-h-[40px]">
                        View Station <ChevronRight className="h-3.5 w-3.5" />
                      </Button>
                    </Link>
                  </div>
                  </div>

                  <QueueProgress status={sub.currentQueueStatus} />
                </Card>
              );
            })}
          </div>
        </div>
      )}

      <ChangeSongDialog
        submission={changeTarget}
        onClose={() => setChangeTarget(null)}
        onChanged={(text) => {
          setPaymentNotice({ tone: "success", text });
          fetchSubmissions(true);
        }}
      />

      {/* Upgrade Modal */}
      <UpgradeModal
        isOpen={isUpgradeModalOpen}
        onClose={() => setIsUpgradeModalOpen(false)}
        submission={selectedSubmissionForUpgrade}
        onUpgradeSuccess={() => {
          fetchSubmissions(true);
        }}
      />
    </div>
  );
}

/** Where a song is on its way to the stream, as a row of steps. */
function QueueProgress({ status }: { status?: string | null }) {
  const steps = ["Submitted", "In line", "Up next", "Playing", "Played"];
  const reached: Record<string, number> = {
    [QueueStatus.QUEUED]: 1,
    [QueueStatus.CARRIED_OVER]: 1,
    [QueueStatus.NEXT]: 2,
    [QueueStatus.PLAYING]: 3,
    [QueueStatus.PAUSED]: 3,
    [QueueStatus.COMPLETED]: 4,
    [QueueStatus.MOVED_TO_HISTORY]: 4,
  };
  const at = status ? reached[status] : undefined;
  // Songs that left the line another way (skipped, removed, refunded) just keep their status label
  if (at === undefined) return null;

  return (
    <ol className="grid grid-cols-5 gap-1.5" aria-label={`Progress: ${steps[at]}`}>
      {steps.map((label, i) => {
        const done = i < at;
        const current = i === at;
        return (
          <li key={label} className="space-y-1.5">
            <div
              className={`h-1.5 rounded-full transition-colors ${
                done
                  ? "bg-violet-500"
                  : current
                    ? "bg-gradient-to-r from-violet-500 to-violet-300 text-violet-400 shadow-[0_0_10px_currentColor] animate-qt-glow"
                    : "bg-zinc-800"
              }`}
            />
            <p
              className={`text-[11px] sm:text-[11px] font-semibold truncate ${
                current ? "text-zinc-50" : done ? "text-zinc-400" : "text-zinc-500"
              }`}
              aria-current={current ? "step" : undefined}
            >
              {label}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
