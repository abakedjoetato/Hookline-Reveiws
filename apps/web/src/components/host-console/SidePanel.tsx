"use client";

import * as React from "react";
import Link from "next/link";
import { OverlayPreview } from "@/components/overlay/OverlayPreview";
import { OVERLAY_STYLES, type OverlayStyle } from "@/lib/overlay-styles";
import type { HostQueueEntry, HostTopSupportersResponse } from "@platform/types";
import { Check, ChevronDown, Copy, History, MonitorPlay, HeartHandshake, Loader2 } from "lucide-react";
import { api } from "@/lib/api";
import { formatUsd } from "@/lib/money";
import { LiveEarningsCard } from "@/components/LiveEarningsCard";
import { timeAgo } from "./useConsoleData";

interface SidePanelProps {
  isLive: boolean;
  sessionId: string | null;
  stationSlug: string;
  history: HostQueueEntry[];
  supporters: HostTopSupportersResponse | null;
  onSupportersChanged: () => void;
}

export function SidePanel({ isLive, sessionId, stationSlug, history, supporters, onSupportersChanged }: SidePanelProps) {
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

      <Section icon={<HeartHandshake className="h-3.5 w-3.5 text-rose-400" />} title="Top supporters">
        <TopSupporters data={supporters} onChanged={onSupportersChanged} />
      </Section>

      <OverlayQuickLink stationSlug={stationSlug} />
    </aside>
  );
}

/**
 * The host's top 3 supporters (most paid for priority, after refunds), with
 * amounts only the host sees, and a switch to show names on the station page.
 */
function TopSupporters({ data, onChanged }: { data: HostTopSupportersResponse | null; onChanged: () => void }) {
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const toggle = async (show: boolean) => {
    setSaving(true);
    setError(null);
    try {
      await api.host.updateStation({ showTopSupporters: show });
      onChanged();
    } catch (err: any) {
      setError(err?.message || "Couldn't save");
    } finally {
      setSaving(false);
    }
  };
  return (
    <div className="px-4 pb-4 space-y-3">
      {!data || data.items.length === 0 ? (
        <p className="text-xs text-zinc-500">Artists who pay for priority with you will rank here.</p>
      ) : (
        <ol className="space-y-2">
          {data.items.map((s) => (
            <li key={`${s.rank}-${s.artistName}`} className="flex items-center gap-3">
              <span className="h-6 w-6 shrink-0 rounded-md bg-rose-400/15 text-rose-300 text-xs font-black flex items-center justify-center">
                {s.rank}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-zinc-200 truncate">{s.artistName}</p>
                <p className="text-[11px] text-zinc-500">
                  {s.prioritySongs} priority song{s.prioritySongs === 1 ? "" : "s"}
                </p>
              </div>
              <span className="text-xs font-semibold text-emerald-400 tabular-nums shrink-0">{formatUsd(s.totalPaidCents)}</span>
            </li>
          ))}
        </ol>
      )}
      <label className="flex items-start gap-2 text-xs text-zinc-300 cursor-pointer">
        <input
          type="checkbox"
          checked={data?.enabled ?? true}
          disabled={!data || saving}
          onChange={(e) => toggle(e.target.checked)}
          className="mt-0.5 h-4 w-4 rounded border-zinc-600 bg-zinc-900 accent-rose-500"
        />
        <span>
          Show on my station page {saving && <Loader2 className="inline h-3 w-3 animate-spin" />}
          <span className="block text-[11px] text-zinc-500">
            Names only. Amounts stay private, and artists can opt out.
          </span>
        </span>
      </label>
      {error && <p className="text-[11px] text-rose-400">{error}</p>}
    </div>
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

const OVERLAY_PREFS_KEY = "thequeue.overlay";

function OverlayQuickLink({ stationSlug }: { stationSlug: string }) {
  const [layout, setLayout] = React.useState<"wide" | "square">("wide");
  const [style, setStyle] = React.useState<OverlayStyle>("glass");
  const [showTier, setShowTier] = React.useState(true);
  const [copied, setCopied] = React.useState(false);

  // Remember the host's last pick on this computer
  React.useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(OVERLAY_PREFS_KEY) || "{}");
      if (saved.layout === "wide" || saved.layout === "square") setLayout(saved.layout);
      if (OVERLAY_STYLES.some((s) => s.id === saved.style)) setStyle(saved.style);
      if (typeof saved.showTier === "boolean") setShowTier(saved.showTier);
    } catch {
      /* storage unavailable */
    }
  }, []);
  React.useEffect(() => {
    try {
      localStorage.setItem(OVERLAY_PREFS_KEY, JSON.stringify({ layout, style, showTier }));
    } catch {
      /* storage unavailable */
    }
  }, [layout, style, showTier]);

  const params = new URLSearchParams({ layout, style });
  if (!showTier) params.set("tier", "0");
  const path = `/overlay/${stationSlug}?${params.toString()}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${path}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked */
    }
  };
  const current = OVERLAY_STYLES.find((s) => s.id === style)!;

  return (
    <section className="p-4 space-y-3">
      <div className="flex items-center gap-2">
        <MonitorPlay className="h-3.5 w-3.5 text-violet-300" />
        <span className="text-xs font-bold uppercase tracking-wider text-zinc-300">Stream overlay</span>
      </div>
      <p className="text-xs text-zinc-500 leading-relaxed">
        Shows the loaded song&apos;s artwork, title, artist and priority on a see-through background. Add it as a
        browser source in OBS or TikTok Live Studio.
      </p>

      <OverlayPreview style={style} layout={layout} showTier={showTier} />

      <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
        <label className="block">
          <span className="text-[11px] font-semibold text-zinc-400">Design</span>
          <select
            value={style}
            onChange={(e) => setStyle(e.target.value as OverlayStyle)}
            className="mt-1 w-full h-9 px-2 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-100 focus:outline-none focus:border-violet-500"
          >
            {OVERLAY_STYLES.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <div className="inline-flex rounded-lg border border-zinc-800 p-0.5 h-9" role="group" aria-label="Overlay shape">
          {(["wide", "square"] as const).map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => setLayout(l)}
              aria-pressed={layout === l}
              className={`px-3 rounded-md text-[11px] font-semibold capitalize ${
                layout === l ? "bg-zinc-800 text-zinc-100" : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              {l}
            </button>
          ))}
        </div>
      </div>
      <p className="-mt-1 text-[11px] text-zinc-500">{current.blurb}</p>

      <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
        <input
          type="checkbox"
          checked={showTier}
          onChange={(e) => setShowTier(e.target.checked)}
          className="h-4 w-4 rounded border-zinc-600 bg-zinc-900 accent-violet-500"
        />
        Show priority tier (in the tier&apos;s color)
      </label>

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
          Open
        </Link>
      </div>
      <p className="text-[11px] text-zinc-500">
        Browser source size: {layout === "wide" ? "620 × 180" : "360 × 520"}. Changing the design means copying the
        new link into OBS.
      </p>
    </section>
  );
}

/** "Mark played" and "Load next" store played songs as MOVED_TO_HISTORY. */
function isPlayed(status: string) {
  return status === "MOVED_TO_HISTORY" || status === "COMPLETED";
}
