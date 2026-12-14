"use client";

import * as React from "react";
import { CalendarClock } from "lucide-react";
import type { ScheduleSlot } from "@platform/types";

const time = (d: Date) => d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

/** "in 3 hr", "in 2 days" */
export function fromNow(iso: string, now = Date.now()) {
  const mins = Math.round((new Date(iso).getTime() - now) / 60000);
  if (mins < 1) return "now";
  if (mins < 60) return `in ${mins} min`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `in ${hrs} hr`;
  const days = Math.round(hrs / 24);
  return `in ${days} day${days === 1 ? "" : "s"}`;
}

/** The host's weekly schedule, shown in the visitor's own time zone */
export function ScheduleCard({ schedule, isLive }: { schedule: ScheduleSlot[]; isLive: boolean }) {
  const [now, setNow] = React.useState<number | null>(null);
  React.useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  if (!schedule.length || now === null) return null;

  const zone = new Intl.DateTimeFormat(undefined, { timeZoneName: "short" })
    .formatToParts(new Date())
    .find((p) => p.type === "timeZoneName")?.value;
  // Sorted by when they next happen; list them Sunday→Saturday in the visitor's week
  const rows = schedule
    .map((s) => {
      const start = new Date(s.nextStartsAt);
      const end = new Date(start.getTime() + s.durationMinutes * 60000);
      return { ...s, start, end, localDay: start.getDay() };
    })
    .sort((a, b) => a.localDay - b.localDay || a.start.getHours() * 60 + a.start.getMinutes() - (b.start.getHours() * 60 + b.start.getMinutes()));
  const next = [...rows].sort((a, b) => a.start.getTime() - b.start.getTime())[0];

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3" aria-label="Schedule">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-2">
          <CalendarClock className="h-3.5 w-3.5 text-violet-400" /> Schedule
        </p>
        {zone && <span className="text-[11px] text-zinc-500">Your time ({zone})</span>}
      </div>
      {!isLive && next && (
        <p className="text-sm text-zinc-200">
          <span className="text-zinc-500">Next live: </span>
          <b>
            {next.start.toLocaleDateString(undefined, { weekday: "long" })} at {time(next.start)}
          </b>{" "}
          <span className="text-violet-300">({fromNow(next.nextStartsAt, now)})</span>
        </p>
      )}
      <ul className="divide-y divide-zinc-800/70">
        {rows.map((r) => (
          <li key={r.id} className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
            <span className="font-semibold text-zinc-200 w-24 shrink-0">
              {r.start.toLocaleDateString(undefined, { weekday: "long" })}
            </span>
            <span className="text-zinc-300 tabular-nums">
              {time(r.start)} – {time(r.end)}
            </span>
            <span className="flex-1 text-right text-xs text-zinc-500 truncate">{r.title ?? ""}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
