"use client";

import * as React from "react";

/**
 * The time zone a visitor sees show times in. It starts as their device's
 * zone, and they can change it if that guess is wrong (it's kept on this
 * device). Every component using this hook stays in step.
 */
const STORAGE_KEY = "qt-viewer-tz";
const EVENT = "qt-viewer-tz-change";

export function deviceTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function isTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

function readSaved(): string | null {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    return saved && isTimeZone(saved) ? saved : null;
  } catch {
    return null;
  }
}

/** The visitor's chosen time zone, or their device's (browser only). */
export function currentViewerTimeZone(): string {
  return readSaved() ?? deviceTimeZone();
}

/** [time zone, set it (null goes back to the device's)] */
export function useViewerTimeZone(): [string, (tz: string | null) => void] {
  const [zone, setZone] = React.useState<string>("UTC");
  React.useEffect(() => {
    const sync = () => setZone(readSaved() ?? deviceTimeZone());
    sync();
    window.addEventListener(EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const set = React.useCallback((tz: string | null) => {
    try {
      if (!tz || tz === deviceTimeZone())
        window.localStorage.removeItem(STORAGE_KEY);
      else if (isTimeZone(tz)) window.localStorage.setItem(STORAGE_KEY, tz);
    } catch {
      // Private mode: the change still applies until the page reloads
    }
    window.dispatchEvent(new Event(EVENT));
    if (tz && isTimeZone(tz)) setZone(tz);
  }, []);
  return [zone, set];
}

/** Every time zone the browser knows, for the picker. */
export function allTimeZones(): string[] {
  try {
    const list = (
      Intl as unknown as { supportedValuesOf?: (k: string) => string[] }
    ).supportedValuesOf?.("timeZone");
    if (list?.length) return list;
  } catch {
    // Older browsers fall through to a short list
  }
  return [
    "America/St_Johns",
    "America/Halifax",
    "America/New_York",
    "America/Chicago",
    "America/Denver",
    "America/Los_Angeles",
    "America/Anchorage",
    "Pacific/Honolulu",
    "America/Sao_Paulo",
    "Europe/London",
    "Europe/Paris",
    "Europe/Berlin",
    "Africa/Lagos",
    "Africa/Johannesburg",
    "Asia/Dubai",
    "Asia/Kolkata",
    "Asia/Singapore",
    "Asia/Tokyo",
    "Australia/Sydney",
    "Pacific/Auckland",
    "UTC",
  ];
}

/** "AST", "GMT+5:30": the short name of a zone right now. */
export function zoneShortName(tz: string, at = new Date()): string {
  try {
    return (
      new Intl.DateTimeFormat(undefined, {
        timeZone: tz,
        timeZoneName: "short",
      })
        .formatToParts(at)
        .find((p) => p.type === "timeZoneName")?.value ?? tz
    );
  } catch {
    return tz;
  }
}

/** Weekday number (0 = Sunday) and minutes after midnight of a moment, in a zone. */
export function partsInZone(
  at: Date,
  tz: string,
): { weekday: number; minutes: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(at);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  const weekday = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
    get("weekday"),
  );
  return {
    weekday: Math.max(0, weekday),
    minutes: Number(get("hour")) * 60 + Number(get("minute")),
  };
}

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

/** "Fri 8:00 PM", in the viewer's chosen time zone */
export function showTime(iso: string, timeZone: string): string {
  const d = new Date(iso);
  const sameDay =
    d.toLocaleDateString("en-CA", { timeZone }) === new Date().toLocaleDateString("en-CA", { timeZone });
  const time = d.toLocaleTimeString(undefined, { timeZone, hour: "numeric", minute: "2-digit" });
  return sameDay ? `today ${time}` : `${d.toLocaleDateString(undefined, { timeZone, weekday: "short" })} ${time}`;
}
