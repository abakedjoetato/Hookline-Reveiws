"use client";

import * as React from "react";
import { CalendarClock, Check, Loader2, Plus, Trash2 } from "lucide-react";
import type { ScheduleSlotInput } from "@platform/types";
import { api } from "@/lib/api";

const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const LENGTHS = [30, 60, 90, 120, 150, 180, 240, 300, 360];
const MAX = 14;

const toTime = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const fromTime = (v: string) => {
  const [h, m] = v.split(":").map(Number);
  return (h || 0) * 60 + (m || 0);
};
const lengthLabel = (m: number) => (m < 60 ? `${m} min` : `${m / 60} hr`.replace(".5 hr", "½ hr"));

/**
 * Host's weekly schedule. Times are in the host's own time zone; visitors see
 * them converted to theirs, and followers get a reminder 15 minutes before.
 */
export function ScheduleEditor() {
  const timeZone = React.useMemo(() => Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC", []);
  const [slots, setSlots] = React.useState<ScheduleSlotInput[] | null>(null);
  const [savedZone, setSavedZone] = React.useState<string | null>(null);
  const [state, setState] = React.useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    api.host
      .getSchedule()
      .then((rows) => {
        setSavedZone(rows[0]?.timeZone ?? null);
        setSlots(
          rows
            .map((r) => ({ dayOfWeek: r.dayOfWeek, startMinute: r.startMinute, durationMinutes: r.durationMinutes, title: r.title ?? "" }))
            .sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startMinute - b.startMinute),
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
      setSavedZone(timeZone);
      setState("saved");
    } catch (e: any) {
      setError(e?.message || "Couldn't save");
      setState("idle");
    }
  };

  if (!slots) return error ? <p className="text-sm text-rose-400">{error}</p> : <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />;

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
          <CalendarClock className="h-4 w-4 text-violet-400" /> Weekly schedule
        </h3>
        <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
          Shows on your station page in each visitor&apos;s own time. People who follow you get a reminder 15 minutes before
          each one. Times below are in your time zone: <b className="text-zinc-200">{timeZone}</b>.
        </p>
        {savedZone && savedZone !== timeZone && (
          <p className="text-xs text-amber-300 mt-1">
            Saved in {savedZone}. Saving now switches it to {timeZone}.
          </p>
        )}
      </div>

      {slots.length === 0 ? (
        <p className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">
          No schedule yet. Add the days you usually go live.
        </p>
      ) : (
        <ul className="space-y-2">
          {slots.map((s, i) => (
            <li key={i} className="grid grid-cols-2 sm:grid-cols-[1fr_auto_auto_1.3fr_auto] gap-2 items-center rounded-lg border border-zinc-800 bg-zinc-900/50 p-2">
              <select
                aria-label="Day"
                value={s.dayOfWeek}
                onChange={(e) => update(i, { dayOfWeek: Number(e.target.value) })}
                className="h-9 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100"
              >
                {DAYS.map((d, n) => (
                  <option key={d} value={n}>
                    {d}
                  </option>
                ))}
              </select>
              <input
                aria-label="Start time"
                type="time"
                value={toTime(s.startMinute)}
                onChange={(e) => update(i, { startMinute: fromTime(e.target.value) })}
                className="h-9 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 [color-scheme:dark]"
              />
              <select
                aria-label="Length"
                value={s.durationMinutes}
                onChange={(e) => update(i, { durationMinutes: Number(e.target.value) })}
                className="h-9 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100"
              >
                {(LENGTHS.includes(s.durationMinutes) ? LENGTHS : [...LENGTHS, s.durationMinutes].sort((a, b) => a - b)).map((m) => (
                  <option key={m} value={m}>
                    {lengthLabel(m)}
                  </option>
                ))}
              </select>
              <input
                aria-label="Title (optional)"
                value={s.title ?? ""}
                maxLength={60}
                placeholder="Title (optional)"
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
                className="h-9 w-9 inline-flex items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-800 hover:text-rose-300"
              >
                <Trash2 className="h-4 w-4" />
              </button>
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
            setSlots([...slots, { dayOfWeek: last ? (last.dayOfWeek + 1) % 7 : 5, startMinute: last?.startMinute ?? 20 * 60, durationMinutes: last?.durationMinutes ?? 120, title: "" }]);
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
          {state === "saving" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : state === "saved" ? <Check className="h-3.5 w-3.5" /> : null}
          {state === "saved" ? "Saved" : "Save schedule"}
        </button>
        {error && <p className="text-xs text-rose-400">{error}</p>}
      </div>
    </div>
  );
}
