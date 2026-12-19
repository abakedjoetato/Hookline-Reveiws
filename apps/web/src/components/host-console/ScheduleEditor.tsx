"use client";

import * as React from "react";
import { CalendarClock, Check, Loader2, Plus, Trash2 } from "lucide-react";
import type { ScheduleSlotInput } from "@platform/types";
import { api } from "@/lib/api";
import { invalidateShared, SHARED_KEYS } from "@/lib/shared-data";
import { allTimeZones, deviceTimeZone } from "@/lib/viewer-time-zone";
import {
  ImageUpload,
  imageUrlForKey,
  pictureTarget,
} from "@/components/ImageUpload";
import { EventPoster } from "@/components/follows/EventPoster";

const DAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];
const LENGTHS = [30, 60, 90, 120, 150, 180, 240, 300, 360];
const MAX = 14;

const toTime = (m: number) =>
  `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromTime = (v: string) => {
  const [h, m] = v.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
const lengthLabel = (m: number) =>
  m < 60 ? `${m} min` : `${m / 60} hr`.replace(".5 hr", "½ hr");

/** Today's date (YYYY-MM-DD) in a time zone */
const todayIn = (timeZone: string) => {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
};
const dayOf = (date: string) => new Date(`${date}T12:00:00Z`).getUTCDay();
const prettyZone = (tz: string) => tz.replace(/_/g, " ").replace(/\//g, " / ");

/**
 * Host's schedule: weekly times and one-off shows, in the host's own time
 * zone. Visitors see them converted to theirs, and followers get a reminder
 * 15 minutes before each one.
 */
export function ScheduleEditor({
  hostName = "You",
  photoUrl,
}: {
  hostName?: string;
  photoUrl?: string | null;
}) {
  const [timeZone, setTimeZone] = React.useState<string>(() =>
    deviceTimeZone(),
  );
  const zones = React.useMemo(() => allTimeZones(), []);
  const [slots, setSlots] = React.useState<ScheduleSlotInput[] | null>(null);
  const [savedZone, setSavedZone] = React.useState<string | null>(null);
  const [state, setState] = React.useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    api.host
      .getSchedule()
      .then((rows) => {
        const zone = rows[0]?.timeZone ?? null;
        setSavedZone(zone);
        if (zone) setTimeZone(zone);
        setSlots(
          rows
            .map((r) => ({
              dayOfWeek: r.dayOfWeek,
              startMinute: r.startMinute,
              durationMinutes: r.durationMinutes,
              title: r.title ?? "",
              date: r.date ?? null,
              description: r.description ?? "",
              posterImageKey: r.posterImageKey ?? null,
            }))
            // Weekly times first, by day; then one-off shows by date
            .sort(
              (a, b) =>
                Number(!!a.date) - Number(!!b.date) ||
                (a.date && b.date
                  ? a.date.localeCompare(b.date)
                  : a.dayOfWeek - b.dayOfWeek) ||
                a.startMinute - b.startMinute,
            ),
        );
      })
      .catch((e: any) => setError(e?.message || "Couldn't load your schedule"));
  }, []);

  const update = (i: number, patch: Partial<ScheduleSlotInput>) => {
    setState("idle");
    setSlots((s) => s!.map((x, j) => (j === i ? { ...x, ...patch } : x)));
  };

  const save = async () => {
    if (!slots) return;
    setState("saving");
    setError(null);
    try {
      await api.host.setSchedule(timeZone, slots);
      invalidateShared(SHARED_KEYS.schedule);
      setSavedZone(timeZone);
      setState("saved");
    } catch (e: any) {
      setError(e?.message || "Couldn't save");
      setState("idle");
    }
  };

  if (!slots)
    return error ? (
      <p className="text-sm text-rose-400">{error}</p>
    ) : (
      <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />
    );

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-violet-400" /> Schedule
        </h3>
        <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
          Add the times you go live every week, and any one-off shows. Visitors
          see each time converted to their own time zone, and people who follow
          you get a reminder 15 minutes before.
        </p>
        <label className="mt-3 flex items-center gap-2 text-xs text-zinc-400 flex-wrap">
          Your time zone
          <select
            aria-label="Your time zone"
            value={timeZone}
            onChange={(e) => {
              setState("idle");
              setTimeZone(e.target.value);
            }}
            className="h-8 max-w-[16rem] rounded-md border border-zinc-700 bg-zinc-950 px-2 text-xs text-zinc-100"
          >
            {(zones.includes(timeZone) ? zones : [timeZone, ...zones]).map(
              (z) => (
                <option key={z} value={z}>
                  {prettyZone(z)}
                </option>
              ),
            )}
          </select>
        </label>
        {savedZone && savedZone !== timeZone && (
          <p className="text-xs text-amber-300 mt-1">
            Saved in {prettyZone(savedZone)}. Saving now keeps the same clock
            times in {prettyZone(timeZone)}.
          </p>
        )}
      </div>

      {slots.length === 0 ? (
        <p className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-400">
          No schedule yet. Add the days you usually go live, or a one-off show.
        </p>
      ) : (
        <ul className="space-y-2">
          {slots.map((s, i) => (
            <li
              key={i}
              className={`rounded-lg border p-2 space-y-3 ${s.date ? "border-violet-500/40 bg-violet-500/5" : "border-zinc-800 bg-zinc-900/50"}`}
            >
              <div className="grid grid-cols-2 sm:grid-cols-[auto_1fr_auto_auto_1.3fr_auto] gap-2 items-center">
                <select
                  aria-label="How often"
                  value={s.date ? "once" : "weekly"}
                  onChange={(e) => {
                    if (e.target.value === "once") {
                      // Next date that falls on the row's current weekday
                      const today = todayIn(timeZone);
                      const ahead = (s.dayOfWeek - dayOf(today) + 7) % 7;
                      const d = new Date(`${today}T12:00:00Z`);
                      d.setUTCDate(d.getUTCDate() + ahead);
                      update(i, { date: d.toISOString().slice(0, 10) });
                    } else {
                      update(i, { date: null });
                    }
                  }}
                  className="h-9 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100"
                >
                  <option value="weekly">Every week</option>
                  <option value="once">Event (one date)</option>
                </select>
                {s.date ? (
                  <input
                    aria-label="Date"
                    type="date"
                    value={s.date}
                    min={todayIn(timeZone)}
                    onChange={(e) =>
                      e.target.value &&
                      update(i, {
                        date: e.target.value,
                        dayOfWeek: dayOf(e.target.value),
                      })
                    }
                    className="h-9 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 [color-scheme:dark]"
                  />
                ) : (
                  <select
                    aria-label="Day"
                    value={s.dayOfWeek}
                    onChange={(e) =>
                      update(i, { dayOfWeek: Number(e.target.value) })
                    }
                    className="h-9 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100"
                  >
                    {DAYS.map((d, n) => (
                      <option key={d} value={n}>
                        {d}
                      </option>
                    ))}
                  </select>
                )}
                <input
                  aria-label="Start time"
                  type="time"
                  value={toTime(s.startMinute)}
                  onChange={(e) =>
                    update(i, { startMinute: fromTime(e.target.value) })
                  }
                  className="h-9 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 [color-scheme:dark]"
                />
                <select
                  aria-label="Length"
                  value={s.durationMinutes}
                  onChange={(e) =>
                    update(i, { durationMinutes: Number(e.target.value) })
                  }
                  className="h-9 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100"
                >
                  {(LENGTHS.includes(s.durationMinutes)
                    ? LENGTHS
                    : [...LENGTHS, s.durationMinutes].sort((a, b) => a - b)
                  ).map((m) => (
                    <option key={m} value={m}>
                      {lengthLabel(m)}
                    </option>
                  ))}
                </select>
                <input
                  aria-label={s.date ? "Event name" : "Title (optional)"}
                  value={s.title ?? ""}
                  maxLength={60}
                  placeholder={s.date ? "Event name" : "Title (optional)"}
                  onChange={(e) => update(i, { title: e.target.value })}
                  className="h-9 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100"
                />
                <button
                  type="button"
                  aria-label="Remove"
                  onClick={() => {
                    setState("idle");
                    setSlots((x) => x!.filter((_, j) => j !== i));
                  }}
                  className="h-9 w-9 inline-flex items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-800 hover:text-rose-300"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              {s.date && (
                <div className="grid gap-3 sm:grid-cols-[9rem_1fr] items-start">
                  <div className="space-y-2">
                    <EventPoster
                      posterUrl={imageUrlForKey(s.posterImageKey)}
                      title={s.title}
                      hostName={hostName}
                      photoUrl={photoUrl}
                      className="aspect-[4/5] w-full"
                    />
                  </div>
                  <div className="space-y-2">
                    <textarea
                      aria-label="What's the event about?"
                      rows={3}
                      maxLength={500}
                      value={s.description ?? ""}
                      placeholder="What's the event about? (optional)"
                      onChange={(e) =>
                        update(i, { description: e.target.value })
                      }
                      className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-2 py-2 text-sm text-zinc-100 resize-none"
                    />
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-zinc-300">
                        Poster
                      </p>
                      <ImageUpload
                        value={imageUrlForKey(s.posterImageKey)}
                        shape="square"
                        label="poster"
                        getTarget={pictureTarget(api, "event-poster", "key")}
                        onChange={(key) => update(i, { posterImageKey: key })}
                      />
                      <p className="text-[11px] text-zinc-400 leading-relaxed">
                        Tall images (4:5) fit best. With no poster, your station
                        uses the design shown here, made from the event name,
                        your photo and the site colours.
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          disabled={slots.length >= MAX}
          onClick={() => {
            setState("idle");
            const last = slots[slots.length - 1];
            setSlots([
              ...slots,
              {
                dayOfWeek: last ? (last.dayOfWeek + 1) % 7 : 5,
                startMinute: last?.startMinute ?? 20 * 60,
                durationMinutes: last?.durationMinutes ?? 120,
                title: "",
                date: null,
              },
            ]);
          }}
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-700 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
        >
          <Plus className="h-3.5 w-3.5" /> Add a time
        </button>
        <button
          type="button"
          onClick={save}
          disabled={state === "saving"}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-violet-600 text-xs font-bold text-white hover:bg-violet-500 disabled:opacity-50"
        >
          {state === "saving" ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : state === "saved" ? (
            <Check className="h-3.5 w-3.5" />
          ) : null}
          {state === "saved" ? "Saved" : "Save schedule"}
        </button>
        {error && <p className="text-xs text-rose-400">{error}</p>}
      </div>
    </div>
  );
}
