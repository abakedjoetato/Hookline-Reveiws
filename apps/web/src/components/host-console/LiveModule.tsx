"use client";

import * as React from "react";
import type { HostQueueEntry, HostQueueResponse } from "@platform/types";
import { AlertTriangle, RotateCw } from "lucide-react";

/**
 * One part of the host console (queue, player, side panel). If it breaks,
 * only that part shows a reload button; the rest keeps working, and the
 * live keeps going.
 */
export class LiveModule extends React.Component<
  { name: string; children: React.ReactNode },
  { failed: boolean; attempt: number; detail: string; autoTries: number[] }
> {
  state = { failed: false, attempt: 0, detail: "", autoTries: [] as number[] };
  private retryTimer: ReturnType<typeof setTimeout> | null = null;

  static getDerivedStateFromError(error: unknown) {
    const e = error as { name?: string; message?: string } | null;
    return { failed: true, detail: `${e?.name ?? "Error"}: ${e?.message ?? String(error)}`.slice(0, 300) };
  }

  componentDidCatch(error: unknown) {
    console.error(`Host console: the ${this.props.name} stopped`, error);
    // Bring it back by itself, up to twice a minute, so a one-off hiccup
    // doesn't need a press mid-show
    const now = Date.now();
    const recent = this.state.autoTries.filter((t) => now - t < 60_000);
    if (recent.length < 2) {
      if (this.retryTimer) clearTimeout(this.retryTimer);
      this.retryTimer = setTimeout(() => {
        this.setState((s) => ({ failed: false, attempt: s.attempt + 1, autoTries: [...recent, Date.now()] }));
      }, 1500);
    }
  }

  componentWillUnmount() {
    if (this.retryTimer) clearTimeout(this.retryTimer);
  }

  render() {
    if (!this.state.failed) {
      return <React.Fragment key={this.state.attempt}>{this.props.children}</React.Fragment>;
    }
    return (
      <div role="alert" className="m-3 flex flex-col items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-6 text-center">
        <AlertTriangle className="h-6 w-6 text-amber-300" />
        <p className="text-sm text-zinc-100">
          The {this.props.name} hit a problem. Your live is still running, and the rest of the console works.
        </p>
        <button
          type="button"
          onClick={() => this.setState((s) => ({ failed: false, attempt: s.attempt + 1 }))}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-amber-400 hover:bg-amber-300 text-xs font-bold text-zinc-950"
        >
          <RotateCw className="h-3.5 w-3.5" /> Reload the {this.props.name}
        </button>
        {this.state.detail && (
          <p className="max-w-sm break-words font-mono text-[10px] text-zinc-500 select-all" title="Send this to support">
            {this.state.detail}
          </p>
        )}
      </div>
    );
  }
}

/** What the host just pressed, shown straight away until the server answers */
export type PendingChange = "gone" | "next";

/**
 * The queue as it'll look once the server catches up: skipped and removed
 * songs leave at once, and a song moved up next jumps to the top of its
 * tier. If the server says no, the change is dropped and the real queue
 * shows again.
 */
export function withPending(data: HostQueueResponse | null, pending: Record<string, PendingChange>): HostQueueResponse | null {
  if (!data || Object.keys(pending).length === 0) return data;
  const active = data.active.filter((e) => pending[e.id] !== "gone");
  const promoted = active.filter((e) => pending[e.id] === "next");
  const rest = active.filter((e) => pending[e.id] !== "next");
  const moved: HostQueueEntry[] = [];
  const placed = new Set<string>();
  for (const e of rest) {
    // A song moved up next goes first in its own tier
    for (const p of promoted) {
      if (!placed.has(p.id) && p.priorityRank === e.priorityRank) {
        moved.push(p);
        placed.add(p.id);
      }
    }
    moved.push(e);
  }
  for (const p of promoted) if (!placed.has(p.id)) moved.push(p);
  return { ...data, active: moved };
}
