"use client";

import * as React from "react";
import Link from "next/link";
import { CheckCircle2, ChevronDown, Circle, X } from "lucide-react";
import type { HostStationDetail } from "@platform/types";
import { api } from "@/lib/api";
import { useShared, SHARED_KEYS } from "@/lib/shared-data";

interface Step {
  id: string;
  label: string;
  hint: string;
  done: boolean;
  /** A link, or a console action, to do it */
  href?: string;
  action?: () => void;
  actionLabel: string;
  /** Steps nothing can check: the host ticks them off */
  manual?: boolean;
}

const DISMISS_KEY = (id: string) => `thequeue.host.checklist.hidden.${id}`;
const MANUAL_KEY = (id: string) => `thequeue.host.checklist.done.${id}`;

/**
 * First steps for a new host, checked off from their station as they go:
 * picture and description, payments, a priority tier, a schedule, the
 * overlay and a first live. Hidden for good once done or dismissed.
 */
export function HostChecklist({
  station,
  isLive,
  onOpenSettings,
  onGoLive,
}: {
  station: HostStationDetail;
  isLive: boolean;
  onOpenSettings: (tab: "general" | "tiers" | "schedule") => void;
  onGoLive: () => void;
}) {
  const [hidden, setHidden] = React.useState(true);
  const [open, setOpen] = React.useState(true);
  const [manual, setManual] = React.useState<Record<string, boolean>>({});

  React.useEffect(() => {
    try {
      setHidden(localStorage.getItem(DISMISS_KEY(station.id)) === "1");
      setManual(JSON.parse(localStorage.getItem(MANUAL_KEY(station.id)) || "{}"));
    } catch {
      setHidden(false);
    }
  }, [station.id]);

  // Shared with the pre-show check and tier settings, so each loads once
  const opts = { enabled: !hidden, maxAgeMs: 60_000 };
  const stripeQ = useShared(SHARED_KEYS.stripeStatus, () => api.host.getStripeStatus(), opts);
  const tiersQ = useShared(SHARED_KEYS.priorityTiers, () => api.host.getPriorityTiers(), opts);
  const scheduleQ = useShared(SHARED_KEYS.schedule, () => api.host.getSchedule(), opts);
  const payments = stripeQ.data ? Boolean(stripeQ.data.chargesEnabled) : null;
  const tiers = tiersQ.data ? tiersQ.data.some((x) => x.isActive) : null;
  const schedule = scheduleQ.data ? scheduleQ.data.length > 0 : null;

  const tick = (id: string) => {
    const next = { ...manual, [id]: true };
    setManual(next);
    try {
      localStorage.setItem(MANUAL_KEY(station.id), JSON.stringify(next));
    } catch {
      /* private mode */
    }
  };

  const dismiss = () => {
    setHidden(true);
    try {
      localStorage.setItem(DISMISS_KEY(station.id), "1");
    } catch {
      /* private mode */
    }
  };

  const steps: Step[] = [
    {
      id: "profile",
      label: "Add a picture and a short description",
      hint: "Artists see these on your station page before they send a song.",
      done: Boolean(station.profileImageKey && station.description),
      action: () => onOpenSettings("general"),
      actionLabel: "Open settings",
    },
    {
      id: "payments",
      label: "Set up payments",
      hint: "So artists can pay to move up and send you tips.",
      done: payments === true,
      href: "/host/payments",
      actionLabel: "Set up",
    },
    {
      id: "tiers",
      label: "Add a priority tier",
      hint: "A price artists pay to skip the free line, like $5 Gold.",
      done: tiers === true,
      action: () => onOpenSettings("tiers"),
      actionLabel: "Add a tier",
    },
    {
      id: "schedule",
      label: "Set when you go live",
      hint: "Followers get a reminder, and viewers see it on your station page.",
      done: schedule === true,
      action: () => onOpenSettings("schedule"),
      actionLabel: "Set schedule",
    },
    {
      id: "overlay",
      label: "Add your overlay to your stream",
      hint: "Shows the song playing and up next on stream. Copy its link from the side panel into OBS or TikTok Live Studio.",
      done: Boolean(manual.overlay),
      action: () => tick("overlay"),
      actionLabel: "I've added it",
      manual: true,
    },
    {
      id: "live",
      label: "Go live for the first time",
      hint: "Start your stream, then press Go live here so artists can send songs.",
      done: isLive || Boolean(station.lastLiveSessionId),
      action: onGoLive,
      actionLabel: "Go live",
    },
  ];
  const doneCount = steps.filter((s) => s.done).length;
  if (hidden || doneCount === steps.length) return null;

  return (
    <section aria-label="Getting started" className="mx-3 mt-3 rounded-xl border border-violet-500/40 bg-violet-500/[0.07]">
      <div className="flex items-center gap-3 px-4 py-3">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex min-w-0 flex-1 items-center gap-2 text-left"
        >
          <ChevronDown className={`h-4 w-4 shrink-0 text-violet-300 transition-transform ${open ? "" : "-rotate-90"}`} />
          <span className="text-sm font-bold text-zinc-100">Getting started</span>
          <span className="text-xs text-zinc-400 tabular-nums">
            {doneCount} of {steps.length} done
          </span>
        </button>
        <div className="hidden sm:block h-1.5 w-32 overflow-hidden rounded-full bg-zinc-800" aria-hidden>
          <div className="h-full bg-violet-500" style={{ width: `${(doneCount / steps.length) * 100}%` }} />
        </div>
        <button type="button" onClick={dismiss} aria-label="Hide getting started" className="text-zinc-400 hover:text-zinc-200">
          <X className="h-4 w-4" />
        </button>
      </div>
      {open && (
        <ol className="grid gap-2 px-4 pb-4 sm:grid-cols-2 xl:grid-cols-3">
          {steps.map((s) => (
            <li key={s.id} className="flex gap-2.5 rounded-lg border border-zinc-800 bg-zinc-950/50 p-3">
              {s.done ? (
                <CheckCircle2 className="h-4 w-4 mt-0.5 shrink-0 text-emerald-400" aria-label="Done" />
              ) : (
                <Circle className="h-4 w-4 mt-0.5 shrink-0 text-zinc-500" aria-label="To do" />
              )}
              <div className="min-w-0 flex-1">
                <p className={`text-sm font-semibold ${s.done ? "text-zinc-400 line-through" : "text-zinc-100"}`}>{s.label}</p>
                <p className="text-[11px] text-zinc-400">{s.hint}</p>
                {!s.done &&
                  (s.href ? (
                    <Link href={s.href} className="mt-1.5 inline-block text-xs font-semibold text-violet-300 hover:text-violet-200">
                      {s.actionLabel} →
                    </Link>
                  ) : (
                    <button
                      type="button"
                      onClick={s.action}
                      className="mt-1.5 text-xs font-semibold text-violet-300 hover:text-violet-200"
                    >
                      {s.actionLabel} →
                    </button>
                  ))}
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="px-4 pb-3 text-[11px] text-zinc-400">
        New to the words here?{" "}
        <Link href="/help/glossary" className="font-semibold text-violet-300 hover:underline">
          See what each one means
        </Link>
        .
      </p>
    </section>
  );
}
