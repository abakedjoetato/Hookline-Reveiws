"use client";

import * as React from "react";
import { CalendarClock } from "lucide-react";
import type { ScheduleSlot } from "@platform/types";
import {
  fromNow,
  partsInZone,
  useViewerTimeZone,
} from "@/lib/viewer-time-zone";
import { TimeZonePicker } from "./TimeZonePicker";

export { fromNow };

const time = (d: Date, timeZone: string) =>
  d.toLocaleTimeString(undefined, {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
  });
const weekday = (d: Date, timeZone: string) =>
  d.toLocaleDateString(undefined, { timeZone, weekday: "long" });
const dateLabel = (d: Date, timeZone: string) =>
  d.toLocaleDateString(undefined, {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
  });

/** The host's schedule (weekly times and one-off shows), shown in the visitor's chosen time zone */
export function ScheduleCard({
  schedule,
  isLive,
}: {
  schedule: ScheduleSlot[];
  isLive: boolean;
}) {
  const [zone] = useViewerTimeZone();
  const [now, setNow] = React.useState<number | null>(null);
  React.useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 60_000);
    return () => clearInterval(t);
  }, []);
  if (!schedule.length || now === null) return null;

  const rows = schedule.map((s) => {
    const start = new Date(s.nextStartsAt);
    const end = new Date(start.getTime() + s.durationMinutes * 60000);
    return { ...s, start, end, local: partsInZone(start, zone) };
  });
  // Weekly times Sunday→Saturday in the visitor's week; one-off shows by date
  const weekly = rows
    .filter((r) => !r.date)
    .sort(
      (a, b) =>
        a.local.weekday - b.local.weekday || a.local.minutes - b.local.minutes,
    );
  const oneOff = rows
    .filter((r) => r.date)
    .sort((a, b) => a.start.getTime() - b.start.getTime());
  const next = [...rows].sort(
    (a, b) => a.start.getTime() - b.start.getTime(),
  )[0];

  const Row = ({ r, label }: { r: (typeof rows)[number]; label: string }) => (
    <li className="flex items-baseline justify-between gap-3 py-1.5 text-sm">
      <span className="font-semibold text-zinc-200 w-28 shrink-0">{label}</span>
      <span className="text-zinc-300 tabular-nums">
        {time(r.start, zone)} – {time(r.end, zone)}
      </span>
      <span className="flex-1 text-right text-xs text-zinc-500 truncate">
        {r.title ?? ""}
      </span>
    </li>
  );

  return (
    <section
      className="rounded-xl border border-zinc-800 bg-zinc-950/70 p-4 space-y-3"
      aria-label="Schedule"
    >
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-2">
          <CalendarClock className="h-3.5 w-3.5 text-violet-400" /> Schedule
        </p>
        <TimeZonePicker />
      </div>
      {!isLive && next && (
        <p className="text-sm text-zinc-200">
          <span className="text-zinc-500">Next live: </span>
          <b>
            {next.date
              ? dateLabel(next.start, zone)
              : weekday(next.start, zone)}{" "}
            at {time(next.start, zone)}
          </b>{" "}
          <span className="text-violet-300">
            ({fromNow(next.nextStartsAt, now)})
          </span>
        </p>
      )}
      {weekly.length > 0 && (
        <ul className="divide-y divide-zinc-800/70">
          {weekly.map((r) => (
            <Row key={r.id} r={r} label={weekday(r.start, zone)} />
          ))}
        </ul>
      )}
      {oneOff.length > 0 && (
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500 mb-1">
            Events
          </p>
          <ul className="divide-y divide-zinc-800/70">
            {oneOff.map((r) => (
              <Row key={r.id} r={r} label={dateLabel(r.start, zone)} />
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
