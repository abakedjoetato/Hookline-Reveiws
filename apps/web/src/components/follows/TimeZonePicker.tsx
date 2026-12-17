"use client";

import * as React from "react";
import { Globe2 } from "lucide-react";
import {
  allTimeZones,
  deviceTimeZone,
  useViewerTimeZone,
  zoneShortName,
} from "@/lib/viewer-time-zone";

const pretty = (tz: string) => tz.replace(/_/g, " ").replace(/\//g, " / ");

/**
 * "Your time (AST) · Change": shows which zone times are in, and lets a
 * visitor pick another if their device guessed wrong.
 */
export function TimeZonePicker({ className = "" }: { className?: string }) {
  const [zone, setZone] = useViewerTimeZone();
  const [open, setOpen] = React.useState(false);
  const zones = React.useMemo(() => (open ? allTimeZones() : []), [open]);
  const device = React.useMemo(() => (open ? deviceTimeZone() : ""), [open]);

  if (open) {
    return (
      <span className={`inline-flex items-center gap-1.5 ${className}`}>
        <Globe2 className="h-3.5 w-3.5 text-zinc-500" />
        <select
          autoFocus
          aria-label="Show times in"
          value={zone}
          onChange={(e) => {
            setZone(e.target.value || null);
            setOpen(false);
          }}
          onBlur={() => setOpen(false)}
          className="h-7 max-w-[13rem] rounded-md border border-zinc-700 bg-zinc-950 px-1.5 text-[11px] text-zinc-100"
        >
          {device && (
            <option value={device}>My device ({pretty(device)})</option>
          )}
          {(zones.includes(zone) ? zones : [zone, ...zones]).map((z) => (
            <option key={z} value={z}>
              {pretty(z)}
            </option>
          ))}
        </select>
      </span>
    );
  }
  return (
    <button
      type="button"
      onClick={() => setOpen(true)}
      title={`Times are shown in ${pretty(zone)}. Tap to change.`}
      className={`inline-flex items-center gap-1 text-[11px] text-zinc-500 hover:text-zinc-200 ${className}`}
    >
      <Globe2 className="h-3 w-3" />
      Your time ({zoneShortName(zone)}){" "}
      <span className="underline underline-offset-2">Change</span>
    </button>
  );
}
