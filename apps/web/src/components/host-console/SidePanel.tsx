"use client";

import * as React from "react";
import Link from "next/link";
import type { HostQueueEntry, WeeklyTop3Response } from "@platform/types";
import { Check, ChevronDown, Copy, History, MonitorPlay, Trophy } from "lucide-react";
import { LiveEarningsCard } from "@/components/LiveEarningsCard";
import { timeAgo } from "./useConsoleData";

interface SidePanelProps {
  isLive: boolean;
  sessionId: string | null;
  stationSlug: string;
  history: HostQueueEntry[];
  top3: WeeklyTop3Response | null;
}

export function SidePanel({ isLive, sessionId, stationSlug, history, top3 }: SidePanelProps) {
  return (
    <aside className="flex flex-col min-h-0 h-full overflow-y-auto bg-zinc-950/60" aria-label="Session details">
      {isLive && sessionId && (
        <div className="p-3 border-b border-zinc-800">
          <LiveEarningsCard liveSessionId={sessionId} />
        </div>
      )}

      <Section icon={<History className="h-3.5 w-3.5 text-amber-400" />} title="Play history" count={history.length}>
        {history.length === 0 ? (
          <p className="px-4 pb-4 text-xs text-zinc-500">
            {isLive ? "Played and skipped tracks appear here." : "Nothing played this broadcast."}
          </p>
        ) : (
          <ul className="divide-y divide-zinc-800/70">
            {history.slice(0, 8).map((e) => (
              <li key={e.id} className="px-4 py-2.5 flex items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-zinc-200 truncate">{e.songName}</p>
                  <p className="text-[11px] text-zinc-500 truncate">{e.artistName}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-[10px] text-zinc-500">{timeAgo(e.endedAt)}</p>
                  <p
                    className={`text-[10px] font-semibold ${
                      isPlayed(e.status) ? "text-emerald-400" : e.status === "SKIPPED" ? "text-amber-400" : "text-zinc-500"
                    }`}
                  >
                    {isPlayed(e.status) ? "Played" : e.status === "SKIPPED" ? "Skipped" : "Removed"}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section icon={<Trophy className="h-3.5 w-3.5 text-amber-300" />} title="Weekly top 3">
        {!top3 || top3.items.length === 0 ? (
          <p className="px-4 pb-4 text-xs text-zinc-500">
            Tracks qualify after 2 minutes of play. Resets weekly.
          </p>
        ) : (
          <ol className="px-4 pb-4 space-y-2">
            {top3.items.map((item) => (
              <li key={item.trackId} className="flex items-center gap-3">
                <span className="h-6 w-6 shrink-0 rounded-md bg-amber-400/15 text-amber-300 text-xs font-black flex items-center justify-center">
                  {item.rank}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm text-zinc-200 truncate">{item.songName}</p>
                  <p className="text-[11px] text-zinc-500 truncate">{item.artistName}</p>
                </div>
                <span className="text-[11px] text-zinc-400 tabular-nums shrink-0">
                  {item.qualifyingPlayCount} play{item.qualifyingPlayCount === 1 ? "" : "s"}
                </span>
              </li>
            ))}
          </ol>
        )}
      </Section>

      <OverlayQuickLink stationSlug={stationSlug} />
    </aside>
  );
}

function Section({
  icon,
  title,
  count,
  children,
}: {
  icon: React.ReactNode;
  title: string;
  count?: number;
  children: React.ReactNode;
}) {
  const [open, setOpen] = React.useState(true);
  return (
    <section className="border-b border-zinc-800">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex items-center gap-2 px-4 py-3 text-left"
      >
        <ChevronDown className={`h-3.5 w-3.5 text-zinc-500 transition-transform ${open ? "" : "-rotate-90"}`} />
        {icon}
        <span className="text-xs font-bold uppercase tracking-wider text-zinc-300 flex-1">{title}</span>
        {count !== undefined && <span className="text-[11px] text-zinc-500 tabular-nums">{count}</span>}
      </button>
      {open && children}
    </section>
  );
}

function OverlayQuickLink({ stationSlug }: { stationSlug: string }) {
  const [layout, setLayout] = React.useState<"wide" | "square">("wide");
  const [copied, setCopied] = React.useState(false);
  const path = `/overlay/${stationSlug}${layout === "square" ? "?layout=square" : ""}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked */
    }
  };
  return (
    <section className="p-4 space-y-3">
      <div className="flex items-center gap-2">
        <MonitorPlay className="h-3.5 w-3.5 text-violet-300" />
        <span className="text-xs font-bold uppercase tracking-wider text-zinc-300">Stream overlay</span>
      </div>
      <p className="text-xs text-zinc-500 leading-relaxed">
        A card with the playing song's artwork, title and artist, on a see-through background. Add it as a
        browser source in OBS or TikTok Live Studio. Shows &quot;Waiting for tracks&quot; when nothing's loaded.
      </p>
      <div className="inline-flex rounded-lg border border-zinc-800 p-0.5" role="group" aria-label="Overlay shape">
        {(["wide", "square"] as const).map((l) => (
          <button
            key={l}
            type="button"
            onClick={() => setLayout(l)}
            aria-pressed={layout === l}
            className={`h-7 px-3 rounded-md text-[11px] font-semibold capitalize ${
              layout === l ? "bg-zinc-800 text-zinc-100" : "text-zinc-500 hover:text-zinc-300"
            }`}
          >
            {l}
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={copy}
          className="flex-1 inline-flex items-center justify-center gap-1.5 h-9 rounded-lg border border-zinc-700 bg-zinc-900 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? "Copied" : "Copy overlay link"}
        </button>
        <Link
          href={path}
          target="_blank"
          className="inline-flex items-center h-9 px-3 rounded-lg text-xs font-semibold text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800"
        >
          Preview
        </Link>
      </div>
    </section>
  );
}

/** "Mark played" and "Load next" store played songs as MOVED_TO_HISTORY. */
function isPlayed(status: string) {
  return status === "MOVED_TO_HISTORY" || status === "COMPLETED";
}
