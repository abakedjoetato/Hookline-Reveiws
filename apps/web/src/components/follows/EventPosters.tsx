"use client";

import * as React from "react";
import { Sparkles } from "lucide-react";
import type { ScheduleSlot } from "@platform/types";
import { useViewerTimeZone, zoneShortName } from "@/lib/viewer-time-zone";
import { EventPoster } from "./EventPoster";
import { TimeZonePicker } from "./TimeZonePicker";

/** "2d 4h", "4h 12m", "12m 05s" */
export function countdown(ms: number) {
  const s = Math.max(0, Math.floor(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}m ${String(sec).padStart(2, "0")}s`;
}

/** Ticks every second, or every minute when nothing is close */
function useNow(fast: boolean) {
  const [now, setNow] = React.useState<number | null>(null);
  React.useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), fast ? 1000 : 60_000);
    return () => clearInterval(t);
  }, [fast]);
  return now;
}

/**
 * A host's upcoming events, shown like promo posters on their station page:
 * the poster, the date and time in the visitor's own time zone, and a countdown.
 */
export function EventPosters({
  schedule,
  hostName,
  photoUrl,
}: {
  schedule: ScheduleSlot[];
  hostName: string;
  photoUrl?: string | null;
}) {
  const [zone] = useViewerTimeZone();
  const events = schedule
    .filter((s) => s.date)
    .sort((a, b) => a.nextStartsAt.localeCompare(b.nextStartsAt));
  const soon =
    events.length > 0 &&
    new Date(events[0].nextStartsAt).getTime() - Date.now() < 86_400_000;
  const now = useNow(soon);
  if (!events.length || now === null) return null;

  const [first, ...rest] = events;
  const when = (e: ScheduleSlot) => {
    const start = new Date(e.nextStartsAt);
    const end = new Date(start.getTime() + e.durationMinutes * 60000);
    const date = start.toLocaleDateString(undefined, {
      timeZone: zone,
      weekday: "long",
      month: "long",
      day: "numeric",
    });
    const t = (d: Date) =>
      d.toLocaleTimeString(undefined, {
        timeZone: zone,
        hour: "numeric",
        minute: "2-digit",
      });
    return {
      start,
      end,
      label: `${date} · ${t(start)} – ${t(end)} ${zoneShortName(zone, start)}`,
    };
  };
  const status = (e: ScheduleSlot) => {
    const { start, end } = when(e);
    if (now >= start.getTime() && now < end.getTime())
      return { text: "On now", live: true };
    return {
      text: `Starts in ${countdown(start.getTime() - now)}`,
      live: false,
    };
  };

  const f = when(first);
  const fs = status(first);
  return (
    <section aria-label="Upcoming events" className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <h2 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-zinc-300">
          <Sparkles className="h-4 w-4 text-violet-300" />{" "}
          {events.length === 1 ? "Upcoming event" : "Upcoming events"}
        </h2>
        <TimeZonePicker />
      </div>

      <article className="qt-event-feature grid gap-4 rounded-3xl border glass p-3 sm:grid-cols-[minmax(0,15rem)_1fr] sm:p-4">
        <EventPoster
          posterUrl={first.posterUrl}
          title={first.title}
          hostName={hostName}
          photoUrl={photoUrl}
          startsAt={first.nextStartsAt}
          timeZone={zone}
          className="aspect-[4/5] w-full max-w-[18rem] mx-auto sm:max-w-none"
        />
        <div className="flex flex-col justify-center gap-3 p-1">
          <p className="font-display text-2xl font-black leading-tight text-zinc-50">
            {first.title?.trim() || `${hostName} live`}
          </p>
          <p className="text-sm text-zinc-300">{f.label}</p>
          {first.description && (
            <p className="text-sm leading-relaxed text-zinc-400 whitespace-pre-line">
              {first.description}
            </p>
          )}
          <p
            className={`inline-flex w-fit items-center gap-2 rounded-full px-3 py-1.5 text-sm font-bold tabular-nums ${
              fs.live
                ? "bg-live text-white glow-live"
                : "border border-violet-400/40 bg-violet-500/15 text-violet-100"
            }`}
          >
            {fs.live && (
              <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
            )}
            {fs.text}
          </p>
        </div>
      </article>

      {rest.length > 0 && (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {rest.map((e) => {
            const w = when(e);
            const st = status(e);
            return (
              <li key={e.id} className="space-y-2">
                <EventPoster
                  posterUrl={e.posterUrl}
                  title={e.title}
                  hostName={hostName}
                  photoUrl={photoUrl}
                  startsAt={e.nextStartsAt}
                  timeZone={zone}
                  className="aspect-[4/5] w-full"
                />
                <p className="text-sm font-semibold text-zinc-100 truncate">
                  {e.title?.trim() || `${hostName} live`}
                </p>
                <p className="text-xs text-zinc-400">{w.label}</p>
                <p
                  className={`text-xs font-semibold tabular-nums ${st.live ? "text-rose-300" : "text-violet-300"}`}
                >
                  {st.text}
                </p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
