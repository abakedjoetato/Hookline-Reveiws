"use client";

import * as React from "react";
import { Heart, ListMusic, Sparkles, Zap } from "lucide-react";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/tilt-neon";
import "@fontsource/bebas-neue";
import "@fontsource/instrument-serif/400.css";
import type { OverlayAlert, OverlayUpNextItem } from "@platform/types";
import { tierHex, type OverlayStyle } from "@/lib/overlay-styles";
import { SongArt } from "@/components/SongArt";

/**
 * Alerts and Up next for the stream overlays (/overlay/<station>/alerts and
 * /overlay/<station>/up-next) and their previews in the host console. They
 * follow the host's chosen design through its font and frame.
 */

const FONT: Record<OverlayStyle, string> = {
  glass: "'Space Grotesk Variable', system-ui, sans-serif",
  aurora: "'Space Grotesk Variable', system-ui, sans-serif",
  visualizer: "'Space Grotesk Variable', system-ui, sans-serif",
  neon: "'Tilt Neon Variable', system-ui, sans-serif",
  vinyl: "'Instrument Serif', Georgia, serif",
  chrome: "'Space Grotesk Variable', system-ui, sans-serif",
};

const TIP_COLOR = "#10b981";
const TEST_COLOR = "#8b5cf6";

function frame(style: OverlayStyle, accent: string): React.CSSProperties {
  switch (style) {
    case "neon":
      return {
        background: "rgba(8,6,20,0.88)",
        border: `2px solid ${accent}`,
        boxShadow: `0 0 18px ${accent}aa, inset 0 0 14px ${accent}55`,
      };
    case "chrome":
      return {
        background: "linear-gradient(160deg,#1c1c22 0%,#050507 60%,#16161b 100%)",
        border: "1px solid rgba(255,255,255,0.18)",
        boxShadow: "0 18px 40px rgba(0,0,0,0.6)",
      };
    case "aurora":
      return {
        background: `radial-gradient(120% 140% at 0% 0%, ${accent}55 0%, transparent 55%), radial-gradient(120% 140% at 100% 100%, ${accent}33 0%, transparent 60%), rgba(10,10,18,0.82)`,
        border: `1px solid ${accent}66`,
        boxShadow: `0 16px 50px ${accent}44`,
      };
    case "vinyl":
      return {
        background: "linear-gradient(135deg,#f4ecdf 0%,#e8dcc8 100%)",
        border: "1px solid rgba(0,0,0,0.15)",
        boxShadow: "0 16px 36px rgba(0,0,0,0.45)",
        color: "#1d1712",
      };
    default:
      return {
        background: "rgba(14,14,22,0.62)",
        backdropFilter: "blur(16px)",
        WebkitBackdropFilter: "blur(16px)",
        border: "1px solid rgba(255,255,255,0.16)",
        boxShadow: `0 18px 44px rgba(0,0,0,0.45), 0 0 0 1px ${accent}22`,
      };
  }
}

export function formatMoney(cents: number, currency = "USD") {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency, minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100);
  } catch {
    return `$${(cents / 100).toFixed(2)}`;
  }
}

export function alertColor(a: Pick<OverlayAlert, "kind" | "colorSlot">) {
  return a.kind === "TIP" ? TIP_COLOR : a.kind === "TEST" ? TEST_COLOR : tierHex(a.colorSlot);
}

/** "Mara tipped $10" / "Havenwell got a Gold priority spot" */
export function alertHeadline(a: OverlayAlert, showAmount: boolean) {
  const amount = showAmount && a.amountCents ? formatMoney(a.amountCents, a.currency) : null;
  if (a.kind === "TIP" || a.kind === "TEST") return { who: a.name, what: amount ? `tipped ${amount}` : "sent a tip" };
  const tier = a.tierName && a.tierName !== "Priority" ? `${a.tierName} ` : "";
  return { who: a.name, what: `got a ${tier}priority spot${amount ? ` · ${amount}` : ""}` };
}

export const WIDGET_KEYFRAMES = `
@keyframes tq-alert-in { 0% { opacity: 0; transform: translateY(24px) scale(.9) } 60% { opacity: 1; transform: translateY(-4px) scale(1.02) } 100% { transform: translateY(0) scale(1) } }
@keyframes tq-alert-out { to { opacity: 0; transform: translateY(-16px) scale(.97) } }
@keyframes tq-ring { 0% { box-shadow: 0 0 0 0 var(--glow) } 100% { box-shadow: 0 0 0 22px transparent } }
@keyframes tq-shine { 0% { transform: translateX(-120%); opacity: 1 } 90% { opacity: 1 } 100% { transform: translateX(340%); opacity: 0 } }
@keyframes tq-row-in { from { opacity: 0; transform: translateX(-12px) } to { opacity: 1; transform: none } }
`;

/** One pop-up: who, what they did, and their message or song */
export function AlertPopup({
  alert,
  style,
  showAmount = true,
  leaving = false,
}: {
  alert: OverlayAlert;
  style: OverlayStyle;
  showAmount?: boolean;
  leaving?: boolean;
}) {
  const color = alertColor(alert);
  const { who, what } = alertHeadline(alert, showAmount);
  const Icon = alert.kind === "TIP" ? Heart : alert.kind === "TEST" ? Sparkles : Zap;
  const light = style === "vinyl";
  const detail = alert.kind === "PRIORITY" ? alert.songName && `“${alert.songName}”` : alert.message;
  const label = alert.kind === "TIP" ? "New tip" : alert.kind === "TEST" ? "Test alert" : "Priority spot";

  return (
    <div
      className="relative w-[560px] overflow-hidden rounded-3xl px-6 py-5 text-white"
      style={{
        ...frame(style, color),
        fontFamily: FONT[style],
        animation: leaving ? "tq-alert-out .6s ease-in forwards" : "tq-alert-in .7s cubic-bezier(.2,.9,.3,1.2) both",
      }}
      role="status"
    >
      {style !== "vinyl" && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-y-0 left-0 w-1/3"
          style={{
            background: "linear-gradient(100deg, transparent, rgba(255,255,255,0.18), transparent)",
            animation: "tq-shine 1.6s ease-out .4s both",
          }}
        />
      )}
      <div className="relative flex items-center gap-4">
        <span
          className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl"
          style={{
            background: `${color}26`,
            border: `2px solid ${color}`,
            ["--glow" as any]: `${color}aa`,
            animation: "tq-ring 1.4s ease-out .3s 2",
          }}
        >
          <Icon className="h-8 w-8" style={{ color }} fill={alert.kind === "TIP" ? color : "none"} aria-hidden />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-bold uppercase tracking-[0.2em]" style={{ color }}>
            {label}
          </p>
          <p className={`mt-0.5 truncate text-2xl font-bold leading-tight ${light ? "text-[#1d1712]" : "text-white"}`}>
            <span style={{ color: light ? "#1d1712" : "#fff" }}>{who}</span>{" "}
            <span className={light ? "text-[#4a3f33]" : "text-white/80"} style={{ fontWeight: 500 }}>
              {what}
            </span>
          </p>
          {detail && (
            <p className={`mt-1 line-clamp-2 text-base leading-snug ${light ? "text-[#4a3f33]" : "text-white/75"}`}>{detail}</p>
          )}
        </div>
      </div>
    </div>
  );
}

/** "Up next" list: the next few songs with their tier */
export function UpNextList({
  items,
  style,
  showTier = true,
  waiting,
  emptyText,
  defaultArtworkUrl,
}: {
  items: OverlayUpNextItem[];
  style: OverlayStyle;
  showTier?: boolean;
  waiting: number;
  emptyText: string;
  /** Site default art for songs without their own */
  defaultArtworkUrl?: string | null;
}) {
  const light = style === "vinyl";
  const accent = items[0]?.isPriority ? tierHex(items[0].colorSlot) : "#8b5cf6";
  const more = waiting - items.length;
  return (
    <div className="w-[400px] overflow-hidden rounded-2xl p-4" style={{ ...frame(style, accent), fontFamily: FONT[style] }}>
      <div className={`mb-2 flex items-center gap-2 ${light ? "text-[#1d1712]" : "text-white"}`}>
        <ListMusic className="h-4 w-4" style={{ color: accent }} aria-hidden />
        <span className="text-xs font-bold uppercase tracking-[0.2em]">Up next</span>
        {waiting > 0 && <span className={`ml-auto text-xs ${light ? "text-[#4a3f33]" : "text-white/60"}`}>{waiting} waiting</span>}
      </div>
      {items.length === 0 ? (
        <p className={`py-2 text-sm ${light ? "text-[#4a3f33]" : "text-white/70"}`}>{emptyText}</p>
      ) : (
        <ol className="space-y-1.5">
          {items.map((it, i) => {
            const c = it.isPriority ? tierHex(it.colorSlot) : "#a1a1aa";
            return (
              <li
                key={it.id}
                className={`flex items-center gap-3 rounded-xl px-2.5 py-2 ${light ? "bg-black/5" : "bg-white/5"}`}
                style={{ animation: `tq-row-in .45s ease-out ${i * 0.08}s both` }}
              >
                <span
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-bold"
                  style={{ background: `${c}33`, color: light ? "#1d1712" : "#fff", border: `1.5px solid ${c}` }}
                >
                  {i + 1}
                </span>
                <span className="h-9 w-9 shrink-0 overflow-hidden rounded-md" style={{ border: `1px solid ${c}66` }}>
                  <SongArt
                    sources={[it.artworkUrl, defaultArtworkUrl]}
                    className="h-full w-full object-cover"
                    fallback={
                      <span className="flex h-full w-full items-center justify-center" style={{ background: `${c}33` }}>
                        <ListMusic className="h-4 w-4" style={{ color: c }} aria-hidden />
                      </span>
                    }
                  />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={`block truncate text-[15px] font-semibold leading-tight ${light ? "text-[#1d1712]" : "text-white"}`}>
                    {it.songName}
                  </span>
                  <span className={`block truncate text-xs ${light ? "text-[#4a3f33]" : "text-white/65"}`}>{it.artistName}</span>
                </span>
                {showTier && it.isPriority && (
                  <span
                    className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
                    style={{ background: c, color: "#0b0b10" }}
                  >
                    {it.tierName}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
      {more > 0 && (
        <p className={`mt-2 text-center text-[11px] ${light ? "text-[#4a3f33]" : "text-white/50"}`}>+ {more} more in the queue</p>
      )}
    </div>
  );
}

/** A short two-note chime for new alerts (OBS plays page audio when "Control audio via OBS" is on) */
export function playChime(kind: OverlayAlert["kind"]) {
  try {
    const Ctx = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return;
    const ctx: AudioContext = new Ctx();
    const notes = kind === "PRIORITY" ? [659.25, 987.77] : [783.99, 1174.66];
    notes.forEach((f, i) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.type = "sine";
      o.frequency.value = f;
      const t = ctx.currentTime + i * 0.14;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
      o.connect(g).connect(ctx.destination);
      o.start(t);
      o.stop(t + 0.55);
    });
    setTimeout(() => ctx.close().catch(() => {}), 1200);
  } catch {
    /* audio not allowed here */
  }
}
