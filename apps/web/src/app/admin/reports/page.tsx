"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { REPORT_REASONS, Role } from "@platform/types";
import type { AdminReportItem, ReportAction } from "@platform/types";
import { ArrowLeft, Ban, Check, EyeOff, Flag, Loader2, Music, Radio, Trash2, X } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/providers/AuthProvider";
import { useConfirm } from "@/providers/ConfirmProvider";

const reasonLabel = (r: AdminReportItem) =>
  REPORT_REASONS[r.targetType].find((x) => x.code === r.reason)?.label ?? r.reason;

const STATUS_STYLE: Record<string, string> = {
  OPEN: "bg-rose-500/15 text-rose-200 border-rose-500/40",
  UNDER_REVIEW: "bg-amber-500/15 text-amber-200 border-amber-500/40",
  ACTIONED: "bg-emerald-500/15 text-emerald-200 border-emerald-500/40",
  DISMISSED: "bg-zinc-800 text-zinc-400 border-zinc-700",
};

/** Admin: review reported songs and hosts, and act on them. */
export default function AdminReportsPage() {
  const router = useRouter();
  const { user, isLoading } = useAuth();
  const [tab, setTab] = React.useState<"open" | "closed">("open");
  const [data, setData] = React.useState<{ items: AdminReportItem[]; openCount: number } | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [notes, setNotes] = React.useState<Record<string, string>>({});

  const isAdmin = Boolean(user?.roles?.some((r) => r === Role.OWNER_ADMIN || r === Role.MODERATOR));
  const load = React.useCallback(() => {
    setData(null);
    api.admin
      .getReports(tab)
      .then(setData)
      .catch((e: any) => setError(e?.message || "Couldn't load reports"));
  }, [tab]);

  React.useEffect(() => {
    if (isLoading) return;
    if (!isAdmin) {
      router.push("/");
      return;
    }
    load();
  }, [isLoading, isAdmin, load, router]);

  const ask = useConfirm();
  const act = async (r: AdminReportItem, action: ReportAction) => {
    if (
      action === "SUSPEND_HOST" &&
      !(await ask({
        title: `Suspend ${r.station?.hostName ?? "this host"}?`,
        body: "Their station stops taking submissions.",
        confirmLabel: "Suspend host",
        danger: true,
      }))
    )
      return;
    if (
      action === "HIDE_TRACK" &&
      !(await ask({
        title: `Hide "${r.song?.songName ?? "this song"}"?`,
        body: "It's removed from the queue and archived.",
        confirmLabel: "Hide song",
        danger: true,
      }))
    )
      return;
    setBusy(`${r.id}:${action}`);
    setError(null);
    try {
      await api.admin.resolveReport(r.id, action, notes[r.id]);
      load();
    } catch (e: any) {
      setError(e?.message || "That didn't work");
    } finally {
      setBusy(null);
    }
  };

  const Btn = ({ r, action, children, tone = "zinc" }: { r: AdminReportItem; action: ReportAction; children: React.ReactNode; tone?: "zinc" | "rose" | "amber" }) => (
    <button
      type="button"
      disabled={busy !== null}
      onClick={() => act(r, action)}
      className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg text-xs font-semibold border disabled:opacity-50 ${
        tone === "rose"
          ? "border-rose-600/50 text-rose-200 hover:bg-rose-500/10"
          : tone === "amber"
            ? "border-amber-500/50 text-amber-200 hover:bg-amber-500/10"
            : "border-zinc-700 text-zinc-200 hover:bg-zinc-800"
      }`}
    >
      {busy === `${r.id}:${action}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
      {children}
    </button>
  );

  return (
    <div className="space-y-6 pb-12">
      <div className="space-y-1">
        <Link href="/admin" className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200">
          <ArrowLeft className="h-3.5 w-3.5" /> Admin HQ
        </Link>
        <h1 className="text-2xl font-black text-zinc-50 flex items-center gap-2">
          <Flag className="h-6 w-6 text-rose-400" /> Reports
          {data && data.openCount > 0 && (
            <span className="ml-1 rounded-full bg-rose-600 px-2 py-0.5 text-xs font-bold text-white">{data.openCount} open</span>
          )}
        </h1>
        <p className="text-sm text-zinc-400">Songs and hosts people have reported. Acting on one closes every open report about it.</p>
      </div>

      <div role="tablist" className="inline-flex rounded-xl border glass p-1">
        {(["open", "closed"] as const).map((t) => (
          <button
            key={t}
            role="tab"
            aria-selected={tab === t}
            onClick={() => setTab(t)}
            className={`h-9 px-4 rounded-lg text-sm font-semibold capitalize ${tab === t ? "bg-zinc-100 text-zinc-900" : "text-zinc-400 hover:text-zinc-100"}`}
          >
            {t === "open" ? "Open" : "Closed"}
          </button>
        ))}
      </div>

      {error && <p className="text-sm text-rose-400">{error}</p>}
      {!data ? (
        <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
      ) : data.items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-zinc-800 p-10 text-center text-sm text-zinc-400">
          {tab === "open" ? "No open reports. All clear." : "No closed reports yet."}
        </p>
      ) : (
        <ul className="space-y-3">
          {data.items.map((r) => (
            <li key={r.id} className="rounded-xl border glass p-4 space-y-3">
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`text-[11px] font-bold uppercase px-1.5 py-0.5 rounded border ${STATUS_STYLE[r.status] ?? STATUS_STYLE.DISMISSED}`}>
                      {r.status.replace("_", " ").toLowerCase()}
                    </span>
                    <span className="text-xs font-semibold text-zinc-200">{reasonLabel(r)}</span>
                    {r.timesReported > 1 && (
                      <span className="text-[11px] font-bold text-rose-300">reported {r.timesReported}×</span>
                    )}
                  </div>
                  {r.targetType === "SONG" ? (
                    <p className="mt-1.5 flex items-center gap-1.5 text-sm text-zinc-100">
                      <Music className="h-4 w-4 text-violet-400" />
                      {r.song ? (
                        <>
                          <strong>{r.song.songName}</strong> by {r.song.artistName}
                          <span className="text-zinc-500">
                            · sent by {r.song.submittedBy} to{" "}
                            <Link href={`/${r.song.stationSlug}`} className="text-violet-300 hover:underline">
                              {r.song.stationName}
                            </Link>
                          </span>
                        </>
                      ) : (
                        <span className="text-zinc-500">Song no longer exists</span>
                      )}
                    </p>
                  ) : (
                    <p className="mt-1.5 flex items-center gap-1.5 text-sm text-zinc-100">
                      <Radio className="h-4 w-4 text-amber-400" />
                      {r.station ? (
                        <>
                          <Link href={`/${r.station.stationSlug}`} className="font-bold hover:underline">
                            {r.station.stationName}
                          </Link>
                          <span className="text-zinc-500">· host {r.station.hostName}</span>
                          {r.station.suspended && <span className="text-[11px] font-bold text-rose-300">SUSPENDED</span>}
                        </>
                      ) : (
                        <span className="text-zinc-500">Station no longer exists</span>
                      )}
                    </p>
                  )}
                  {r.details && <p className="mt-1.5 text-sm text-zinc-300 whitespace-pre-line">&ldquo;{r.details}&rdquo;</p>}
                  <p className="mt-1 text-[11px] text-zinc-500">
                    Reported by {r.reporter} · {new Date(r.createdAt).toLocaleString()}
                  </p>
                  {r.moderatorNotes && <p className="mt-1 text-[11px] text-zinc-400">Admin note: {r.moderatorNotes}</p>}
                </div>
              </div>

              {tab === "open" && (
                <div className="space-y-2">
                  <label className="block">
                    <span className="sr-only">Admin note</span>
                    <input
                      value={notes[r.id] ?? ""}
                      onChange={(e) => setNotes((n) => ({ ...n, [r.id]: e.target.value }))}
                      placeholder="Admin note (optional, kept with the report)"
                      className="w-full h-9 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
                    />
                  </label>
                  <div className="flex items-center gap-2 flex-wrap">
                    {r.status === "OPEN" && (
                      <Btn r={r} action="REVIEW">
                        <Check className="h-3.5 w-3.5" /> Mark under review
                      </Btn>
                    )}
                    {r.targetType === "SONG" && r.song && (
                      <>
                        {r.song.waiting && (
                          <Btn r={r} action="REMOVE_FROM_QUEUE" tone="amber">
                            <Trash2 className="h-3.5 w-3.5" /> Remove from queue
                          </Btn>
                        )}
                        <Btn r={r} action="HIDE_TRACK" tone="rose">
                          <EyeOff className="h-3.5 w-3.5" /> Hide track
                        </Btn>
                      </>
                    )}
                    {r.targetType === "HOST" && r.station && !r.station.suspended && (
                      <Btn r={r} action="SUSPEND_HOST" tone="rose">
                        <Ban className="h-3.5 w-3.5" /> Suspend host
                      </Btn>
                    )}
                    <Btn r={r} action="DISMISS">
                      <X className="h-3.5 w-3.5" /> Dismiss
                    </Btn>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
