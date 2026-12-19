"use client";

import * as React from "react";
import type { HostQueueResponse } from "@platform/types";
import { Clock, Crown, ListMusic, Radio, Wifi, WifiOff } from "lucide-react";

/**
 * One row under the console's header with the live's state at a glance:
 * time on air, the connection, how many songs wait (paid and free), what's
 * up next and which lines are open. Everything here is read-only; the
 * controls stay where they are.
 */
export function StatusStrip({
  isLive,
  startedAt,
  connected,
  reconnectAttempts,
  queue,
  lines,
}: {
  isLive: boolean;
  startedAt?: string | Date | null;
  connected: boolean;
  reconnectAttempts: number;
  queue: HostQueueResponse | null;
  lines: { submissionsOpen: boolean; freeLineOpen: boolean; paidSubmissionsOpen: boolean };
}) {
  const onAir = useElapsed(isLive ? startedAt : null);
  if (!isLive) return null;
  const waiting = (queue?.active ?? []).filter((e) => e.status !== "PLAYING");
  const paid = waiting.filter((e) => e.isPriority).length;
  const free = waiting.length - paid;
  const next = waiting[0] ?? null;
  const open = !lines.submissionsOpen
    ? "Submissions closed"
    : lines.freeLineOpen && lines.paidSubmissionsOpen
      ? "All lines open"
      : lines.freeLineOpen
        ? "Free line open, paid closed"
        : lines.paidSubmissionsOpen
          ? "Paid open, free line closed"
          : "Both lines closed";

  return (
    <div
      role="status"
      aria-label="Live status"
      className="flex items-center gap-x-4 gap-y-1 flex-wrap px-4 py-1.5 border-b border-zinc-800 bg-zinc-900/70 text-xs text-zinc-300"
    >
      <Item icon={<Clock className="h-3.5 w-3.5 text-zinc-400" />} label="On air">
        <span className="font-mono tabular-nums text-zinc-100">{onAir}</span>
      </Item>
      <Item
        icon={
          connected ? (
            <Wifi className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <WifiOff className="h-3.5 w-3.5 text-amber-400" />
          )
        }
        label="Connection"
      >
        <span className={connected ? "text-emerald-300" : "text-amber-300"}>
          {connected ? "Live updates on" : reconnectAttempts > 0 ? `Reconnecting (try ${reconnectAttempts})` : "Connecting"}
        </span>
      </Item>
      <Item icon={<ListMusic className="h-3.5 w-3.5 text-zinc-400" />} label="Waiting">
        <span className="text-zinc-100 font-semibold tabular-nums">{waiting.length}</span>
        <span className="text-zinc-400">
          {" "}
          ({paid} paid, {free} free)
        </span>
      </Item>
      {next && (
        <Item icon={<Crown className="h-3.5 w-3.5 text-violet-300" />} label="Up next">
          <span className="text-zinc-100 truncate max-w-[16rem] inline-block align-bottom">
            {next.songName} <span className="text-zinc-400">by {next.artistName}</span>
          </span>
        </Item>
      )}
      <Item icon={<Radio className="h-3.5 w-3.5 text-zinc-400" />} label="Lines">
        <span>{open}</span>
      </Item>
    </div>
  );
}

function Item({ icon, label, children }: { icon: React.ReactNode; label: string; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5 min-w-0" title={label}>
      {icon}
      <span className="sr-only">{label}:</span>
      {children}
    </span>
  );
}

/** "1:23:45" since a time, ticking every second */
function useElapsed(since?: string | Date | null) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!since) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [since]);
  if (!since) return "0:00";
  const secs = Math.max(0, Math.floor((now - new Date(since).getTime()) / 1000));
  const h = Math.floor(secs / 3600);
  const m = Math.floor((secs % 3600) / 60);
  const s = secs % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}
