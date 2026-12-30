"use client";

import * as React from "react";
import Link from "next/link";
import { OverlayPreview } from "@/components/overlay/OverlayPreview";
import { AlertPopup, UpNextList, WIDGET_KEYFRAMES } from "@/components/overlay/StreamWidgets";
import { useTheme } from "@/providers/ThemeProvider";
import { OVERLAY_STYLES, type OverlayStyle } from "@/lib/overlay-styles";
import type { HostQueueEntry, HostTopSupportersResponse } from "@platform/types";
import { Activity, Check, ChevronDown, Copy, History, MonitorPlay, HeartHandshake, Loader2 } from "lucide-react";
import { ActivityFeed } from "./ActivityFeed";
import { api } from "@/lib/api";
import { formatUsd } from "@/lib/money";
import { LiveEarningsCard } from "@/components/LiveEarningsCard";
import { timeAgo } from "./useConsoleData";
import { copyLink } from "@/lib/share";
import { LiveChat } from "@/components/LiveChat";
import { MessageCircle } from "lucide-react";

interface SidePanelProps {
  isLive: boolean;
  sessionId: string | null;
  stationSlug: string;
  history: HostQueueEntry[];
  supporters: HostTopSupportersResponse | null;
  onSupportersChanged: () => void;
  /** The live (or last live) the Activity tab reads; changes reload it */
  activitySessionId?: string | null;
  activityKey?: unknown;
  /** The host streams on TheQueue: their live has chat */
  chat?: boolean;
}

export function SidePanel({
  isLive,
  sessionId,
  stationSlug,
  history,
  supporters,
  onSupportersChanged,
  activitySessionId,
  activityKey,
  chat = false,
}: SidePanelProps) {
  // Tabs keep the rail short: the chat, the live's money and supporters, the whole history, or what happened
  const showChat = chat && isLive && Boolean(sessionId);
  const [tab, setTab] = React.useState<"chat" | "live" | "history" | "activity">(showChat ? "chat" : "live");
  // Chat goes away when the live ends
  React.useEffect(() => {
    if (!showChat && tab === "chat") setTab("live");
  }, [showChat, tab]);
  const activityFor = activitySessionId ?? sessionId;
  return (
    <aside className="flex flex-col min-h-0 h-full bg-zinc-950/60" aria-label="Session details">
      <div role="tablist" aria-label="Session details" className="flex items-end gap-0.5 px-2 pt-3 border-b border-zinc-800 shrink-0 overflow-x-auto">
        {showChat && (
          <RailTab active={tab === "chat"} onClick={() => setTab("chat")} id="rail-chat">
            <MessageCircle className="h-3.5 w-3.5" /> Chat
          </RailTab>
        )}
        <RailTab active={tab === "live"} onClick={() => setTab("live")} id="rail-live">
          <HeartHandshake className="h-3.5 w-3.5" /> {isLive ? "This live" : "Station"}
        </RailTab>
        <RailTab active={tab === "history"} onClick={() => setTab("history")} id="rail-history">
          <History className="h-3.5 w-3.5" /> History <span className="tabular-nums text-zinc-400">{history.length}</span>
        </RailTab>
        {activityFor && (
          <RailTab active={tab === "activity"} onClick={() => setTab("activity")} id="rail-activity">
            <Activity className="h-3.5 w-3.5" /> Activity
          </RailTab>
        )}
      </div>

      <div
        role="tabpanel"
        aria-labelledby={`rail-${tab}`}
        className={`flex-1 min-h-0 ${tab === "chat" ? "overflow-hidden" : "overflow-y-auto"}`}
      >
        {tab === "chat" && showChat && sessionId ? (
          <LiveChat sessionId={sessionId} slug={stationSlug} fill />
        ) : tab === "live" ? (
          <>
            {isLive && sessionId && (
              <div className="p-3 border-b border-zinc-800">
                <LiveEarningsCard liveSessionId={sessionId} />
              </div>
            )}
            <Section icon={<HeartHandshake className="h-3.5 w-3.5 text-rose-400" />} title="Top supporters">
              <TopSupporters data={supporters} onChanged={onSupportersChanged} />
            </Section>
            <OverlayQuickLink stationSlug={stationSlug} />
          </>
        ) : tab === "activity" && activityFor ? (
          <ActivityFeed
            key={activityFor}
            viewer="host"
            refreshKey={activityKey}
            load={(before) => api.liveSessions.getActivity(activityFor, before)}
          />
        ) : (
          <FullHistory history={history} isLive={isLive} />
        )}
      </div>
    </aside>
  );
}

function RailTab({ active, onClick, id, children }: { active: boolean; onClick: () => void; id: string; children: React.ReactNode }) {
  return (
    <button
      type="button"
      role="tab"
      id={id}
      aria-selected={active}
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 h-9 px-2.5 whitespace-nowrap rounded-t-lg text-xs font-semibold border-b-2 -mb-px ${
        active ? "border-violet-500 text-zinc-100 bg-zinc-900/60" : "border-transparent text-zinc-400 hover:text-zinc-200"
      }`}
    >
      {children}
    </button>
  );
}

/** Every song played, skipped or removed, newest first, with a search and counts */
function FullHistory({ history, isLive }: { history: HostQueueEntry[]; isLive: boolean }) {
  const [q, setQ] = React.useState("");
  const words = q.trim().toLowerCase();
  const rows = words
    ? history.filter((e) => [e.songName, e.artistName, e.submitterName].some((v) => String(v ?? "").toLowerCase().includes(words)))
    : history;
  const played = history.filter((e) => isPlayed(e.status)).length;
  const skipped = history.filter((e) => e.status === "SKIPPED").length;
  if (history.length === 0) {
    return (
      <p className="px-4 py-6 text-xs text-zinc-400">
        {isLive ? "Played and skipped tracks appear here." : "Nothing played this broadcast."}
      </p>
    );
  }
  return (
    <div>
      <div className="px-4 pt-3 pb-2 space-y-2">
        <p className="text-xs text-zinc-400">
          <span className="font-semibold text-emerald-400">{played} played</span> ·{" "}
          <span className="font-semibold text-amber-400">{skipped} skipped</span> · {history.length - played - skipped} removed
        </p>
        <label className="block">
          <span className="sr-only">Search history</span>
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search history…"
            className="w-full h-9 px-3 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-violet-500"
          />
        </label>
      </div>
      {rows.length === 0 ? (
        <p className="px-4 pb-4 text-xs text-zinc-400">No matches.</p>
      ) : (
        <ul className="divide-y divide-zinc-800/70">
          {rows.map((e) => (
            <li key={e.id} className="px-4 py-2.5 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm text-zinc-200 truncate">{e.songName}</p>
                <p className="text-[11px] text-zinc-400 truncate">
                  {e.artistName} · from {e.submitterName}
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-[11px] text-zinc-400">{timeAgo(e.endedAt)}</p>
                <p
                  className={`text-[11px] font-semibold ${
                    isPlayed(e.status) ? "text-emerald-400" : e.status === "SKIPPED" ? "text-amber-400" : "text-zinc-400"
                  }`}
                >
                  {isPlayed(e.status) ? "Played" : e.status === "SKIPPED" ? "Skipped" : "Removed"}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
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
        <p className="text-xs text-zinc-400">Artists who pay for priority with you will rank here.</p>
      ) : (
        <ol className="space-y-2">
          {data.items.map((s) => (
            <li key={`${s.rank}-${s.artistName}`} className="flex items-center gap-3">
              <span className="h-6 w-6 shrink-0 rounded-md bg-rose-400/15 text-rose-300 text-xs font-black flex items-center justify-center">
                {s.rank}
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-sm text-zinc-200 truncate">{s.artistName}</p>
                <p className="text-[11px] text-zinc-400">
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
          <span className="block text-[11px] text-zinc-400">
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
        <ChevronDown className={`h-3.5 w-3.5 text-zinc-400 transition-transform ${open ? "" : "-rotate-90"}`} />
        {icon}
        <span className="text-xs font-bold uppercase tracking-wider text-zinc-300 flex-1">{title}</span>
        {count !== undefined && <span className="text-[11px] text-zinc-400 tabular-nums">{count}</span>}
      </button>
      {open && children}
    </section>
  );
}

const OVERLAY_PREFS_KEY = "thequeue.overlay";

type OverlayKind = "now" | "next" | "alerts";

const OVERLAY_KINDS: { id: OverlayKind; label: string; blurb: string }[] = [
  { id: "now", label: "Now playing", blurb: "The loaded song's artwork, title, artist and priority." },
  { id: "next", label: "Up next", blurb: "The next few songs in your queue, with their priority tier." },
  { id: "alerts", label: "Alerts", blurb: "Pops up with a chime when someone tips or buys a priority spot." },
];

const SAMPLE_UP_NEXT = [
  { id: "1", songName: "Glass Rivers", artistName: "Havenwell", isPriority: true, tierName: "Gold", colorSlot: "TIER_COLOR_2" },
  { id: "2", songName: "Night Bus Home", artistName: "Mara Quinn", isPriority: false, tierName: "Free line", colorSlot: "FREE_LINE" },
  { id: "3", songName: "Static Bloom", artistName: "Lowlight", isPriority: false, tierName: "Free line", colorSlot: "FREE_LINE" },
  { id: "4", songName: "Paper Moons", artistName: "June & the Wires", isPriority: false, tierName: "Free line", colorSlot: "FREE_LINE" },
  { id: "5", songName: "Afterglow", artistName: "Kites", isPriority: false, tierName: "Free line", colorSlot: "FREE_LINE" },
];

const SAMPLE_ALERT = {
  id: "sample",
  kind: "TIP" as const,
  name: "Mara",
  amountCents: 1000,
  currency: "USD",
  message: "Love the show!",
  tierName: null,
  colorSlot: null,
  songName: null,
  at: "",
};

/** Shrinks a full-size overlay widget to fit the side panel */
function ScaledPreview({ width, children }: { width: number; children: React.ReactNode }) {
  const box = React.useRef<HTMLDivElement>(null);
  const inner = React.useRef<HTMLDivElement>(null);
  const [scale, setScale] = React.useState(0.5);
  const [height, setHeight] = React.useState(0);
  React.useEffect(() => {
    const el = box.current;
    const content = inner.current;
    if (!el || !content) return;
    const fit = () => {
      setScale(Math.min(1, (el.clientWidth - 16) / width));
      setHeight(content.offsetHeight);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    ro.observe(content);
    return () => ro.disconnect();
  }, [width]);
  return (
    <div
      ref={box}
      className="overflow-hidden rounded-lg p-2"
      style={{ background: "repeating-conic-gradient(#27272a 0% 25%, #18181b 0% 50%) 50% / 16px 16px" }}
      aria-label="Overlay preview"
    >
      <div style={{ height: height * scale }}>
        <div ref={inner} style={{ transform: `scale(${scale})`, transformOrigin: "top left", width }}>
          {children}
        </div>
      </div>
    </div>
  );
}

function OverlayQuickLink({ stationSlug }: { stationSlug: string }) {
  const { defaultArtworkUrl } = useTheme();
  const [kind, setKind] = React.useState<OverlayKind>("now");
  const [layout, setLayout] = React.useState<"wide" | "square">("wide");
  const [style, setStyle] = React.useState<OverlayStyle>("glass");
  const [showTier, setShowTier] = React.useState(true);
  const [count, setCount] = React.useState(3);
  const [showAmount, setShowAmount] = React.useState(true);
  const [sound, setSound] = React.useState(true);
  const [copied, setCopied] = React.useState(false);
  const [testState, setTestState] = React.useState<"idle" | "sending" | "sent" | "error">("idle");

  // Remember the host's last pick on this computer
  React.useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(OVERLAY_PREFS_KEY) || "{}");
      if (saved.layout === "wide" || saved.layout === "square") setLayout(saved.layout);
      if (OVERLAY_STYLES.some((s) => s.id === saved.style)) setStyle(saved.style);
      if (typeof saved.showTier === "boolean") setShowTier(saved.showTier);
      if (OVERLAY_KINDS.some((k) => k.id === saved.kind)) setKind(saved.kind);
      if (Number.isInteger(saved.count) && saved.count >= 1 && saved.count <= 5) setCount(saved.count);
      if (typeof saved.showAmount === "boolean") setShowAmount(saved.showAmount);
      if (typeof saved.sound === "boolean") setSound(saved.sound);
    } catch {
      /* storage unavailable */
    }
  }, []);
  React.useEffect(() => {
    try {
      localStorage.setItem(OVERLAY_PREFS_KEY, JSON.stringify({ layout, style, showTier, kind, count, showAmount, sound }));
    } catch {
      /* storage unavailable */
    }
  }, [layout, style, showTier, kind, count, showAmount, sound]);

  const params = new URLSearchParams({ style });
  let path: string;
  if (kind === "next") {
    params.set("count", String(count));
    if (!showTier) params.set("tier", "0");
    path = `/overlay/${stationSlug}/up-next?${params.toString()}`;
  } else if (kind === "alerts") {
    if (!showAmount) params.set("amount", "0");
    if (!sound) params.set("sound", "0");
    path = `/overlay/${stationSlug}/alerts?${params.toString()}`;
  } else {
    params.set("layout", layout);
    if (!showTier) params.set("tier", "0");
    path = `/overlay/${stationSlug}?${params.toString()}`;
  }
  const size =
    kind === "next" ? `440 × ${110 + count * 54}` : kind === "alerts" ? "600 × 180" : layout === "wide" ? "620 × 180" : "360 × 520";

  const copy = async () => {
    if ((await copyLink(`${window.location.origin}${path}`)) === "copied") {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };
  const sendTest = async () => {
    setTestState("sending");
    try {
      await api.host.sendOverlayTestAlert();
      setTestState("sent");
    } catch {
      setTestState("error");
    }
    setTimeout(() => setTestState("idle"), 4000);
  };
  const current = OVERLAY_STYLES.find((s) => s.id === style)!;
  const kindInfo = OVERLAY_KINDS.find((k) => k.id === kind)!;

  return (
    <section className="p-4 space-y-3">
      <div className="flex items-center gap-2">
        <MonitorPlay className="h-3.5 w-3.5 text-violet-300" />
        <span className="text-xs font-bold uppercase tracking-wider text-zinc-300">Stream overlays</span>
      </div>

      <div className="grid grid-cols-3 rounded-lg border border-zinc-800 p-0.5" role="tablist" aria-label="Overlay">
        {OVERLAY_KINDS.map((k) => (
          <button
            key={k.id}
            type="button"
            role="tab"
            aria-selected={kind === k.id}
            onClick={() => setKind(k.id)}
            className={`h-8 rounded-md text-[11px] font-semibold ${
              kind === k.id ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-300"
            }`}
          >
            {k.label}
          </button>
        ))}
      </div>
      <p className="text-xs text-zinc-400 leading-relaxed">
        {kindInfo.blurb} See-through background: add it as a browser source in OBS or TikTok Live Studio.
      </p>

      {kind === "now" && <OverlayPreview style={style} layout={layout} showTier={showTier} />}
      {kind === "next" && (
        <ScaledPreview width={440}>
          <div className="p-5">
            <UpNextList items={SAMPLE_UP_NEXT.slice(0, count)} style={style} showTier={showTier} waiting={count + 4} emptyText="" defaultArtworkUrl={defaultArtworkUrl} />
          </div>
        </ScaledPreview>
      )}
      {kind === "alerts" && (
        <ScaledPreview width={600}>
          <style>{WIDGET_KEYFRAMES}</style>
          <div className="p-5">
            <AlertPopup alert={SAMPLE_ALERT} style={style} showAmount={showAmount} />
          </div>
        </ScaledPreview>
      )}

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
        {kind === "now" && (
          <div className="inline-flex rounded-lg border border-zinc-800 p-0.5 h-9" role="group" aria-label="Overlay shape">
            {(["wide", "square"] as const).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setLayout(l)}
                aria-pressed={layout === l}
                className={`px-3 rounded-md text-[11px] font-semibold capitalize ${
                  layout === l ? "bg-zinc-800 text-zinc-100" : "text-zinc-400 hover:text-zinc-300"
                }`}
              >
                {l}
              </button>
            ))}
          </div>
        )}
        {kind === "next" && (
          <label className="block">
            <span className="text-[11px] font-semibold text-zinc-400">Songs</span>
            <select
              value={count}
              onChange={(e) => setCount(Number(e.target.value))}
              className="mt-1 h-9 px-2 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-100"
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      {kind === "now" && <p className="-mt-1 text-[11px] text-zinc-400">{current.blurb}</p>}

      {kind !== "alerts" ? (
        <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
          <input
            type="checkbox"
            checked={showTier}
            onChange={(e) => setShowTier(e.target.checked)}
            className="h-4 w-4 rounded border-zinc-600 bg-zinc-900 accent-violet-500"
          />
          Show priority tier (in the tier&apos;s color)
        </label>
      ) : (
        <div className="space-y-2">
          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={showAmount}
              onChange={(e) => setShowAmount(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-600 bg-zinc-900 accent-violet-500"
            />
            Show amounts
          </label>
          <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
            <input
              type="checkbox"
              checked={sound}
              onChange={(e) => setSound(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-600 bg-zinc-900 accent-violet-500"
            />
            Play a chime
          </label>
        </div>
      )}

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
      {kind === "alerts" && (
        <button
          type="button"
          onClick={sendTest}
          disabled={testState === "sending"}
          className="w-full inline-flex items-center justify-center gap-1.5 h-9 rounded-lg border border-violet-500/50 text-xs font-semibold text-violet-200 hover:bg-violet-500/10 disabled:opacity-50"
        >
          {testState === "sent"
            ? "Test alert sent. Check your overlay."
            : testState === "error"
              ? "Couldn't send. Try again."
              : testState === "sending"
                ? "Sending…"
                : "Send test alert"}
        </button>
      )}
      <p className="text-[11px] text-zinc-400">
        Browser source size: {size}.{kind === "alerts" ? " Turn on “Control audio via OBS” to hear the chime." : ""} Changing
        a setting means copying the new link into OBS.
      </p>
    </section>
  );
}

/** "Mark played" and "Load next" store played songs as MOVED_TO_HISTORY. */
function isPlayed(status: string) {
  return status === "MOVED_TO_HISTORY" || status === "COMPLETED";
}
