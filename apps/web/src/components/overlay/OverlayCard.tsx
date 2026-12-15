"use client";

import * as React from "react";
import { Music } from "lucide-react";
import "@fontsource-variable/space-grotesk";
import "@fontsource-variable/syne";
import "@fontsource-variable/unbounded";
import "@fontsource-variable/tilt-neon";
import "@fontsource/instrument-serif/400.css";
import "@fontsource/instrument-serif/400-italic.css";
import "@fontsource/bebas-neue";
import type { OverlayStyle } from "@/lib/overlay-styles";

/**
 * Stream overlay card designs (used by /overlay/<station> and the previews in
 * the host's overlay settings). Every design shows the song name and artist.
 * Fonts are bundled with the site, not loaded from Google, so OBS always has them.
 */

export type OverlayLayout = "wide" | "square";

export interface OverlayCardProps {
  style: OverlayStyle;
  layout: OverlayLayout;
  songName: string;
  artistName: string;
  tier: { name: string; color: string; priority: boolean } | null;
  /** Tier color for priority songs, else the site accent */
  accent: string;
  /** Images to try in order; a placeholder shows if none load */
  artwork: string[];
  /** "Waiting for tracks": calmer, nothing spins or bounces */
  idle?: boolean;
}

/** All overlay card designs. Every one shows the song name and artist name. */
export function OverlayCard(props: OverlayCardProps) {
  // Each new song mounts a fresh card (keyed by entry), so it animates in
  const [shown, setShown] = React.useState(false);
  React.useEffect(() => {
    const t = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(t);
  }, []);
  const enter = `transition-all duration-700 ease-out ${
    shown ? (props.idle ? "opacity-90" : "opacity-100") + " translate-y-0 scale-100" : "opacity-0 translate-y-3 scale-[0.98]"
  }`;

  const Design = DESIGNS[props.style] ?? GlassCard;
  return (
    <div className={enter} style={{ ["--accent" as any]: props.accent }}>
      <Design {...props} />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Shared bits                                                          */
/* ------------------------------------------------------------------ */

const FONT = {
  grotesk: "'Space Grotesk Variable', system-ui, sans-serif",
  syne: "'Syne Variable', system-ui, sans-serif",
  unbounded: "'Unbounded Variable', system-ui, sans-serif",
  neon: "'Tilt Neon Variable', system-ui, sans-serif",
  serif: "'Instrument Serif', Georgia, serif",
  bebas: "'Bebas Neue', Impact, sans-serif",
};

function TierBadge({
  tier,
  variant = "solid",
  className = "",
}: {
  tier: OverlayCardProps["tier"];
  variant?: "solid" | "glass" | "outline" | "glow";
  className?: string;
}) {
  if (!tier) return null;
  const c = tier.color;
  const styles: Record<string, React.CSSProperties> = {
    solid: { background: c, color: "#0a0a0a", boxShadow: `0 2px 10px ${c}55` },
    glass: { background: `${c}2e`, color: "#fff", border: `1px solid ${c}99`, backdropFilter: "blur(6px)" },
    outline: { color: c, border: `1.5px solid ${c}` },
    glow: { color: "#fff", border: `1.5px solid ${c}`, boxShadow: `0 0 8px ${c}, inset 0 0 6px ${c}88`, textShadow: `0 0 6px ${c}` },
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-[3px] text-[11px] font-bold uppercase tracking-[0.12em] leading-none whitespace-nowrap ${className}`}
      style={{ fontFamily: FONT.grotesk, ...styles[variant] }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: variant === "solid" ? "#0a0a0a" : c }} />
      {tier.name}
    </span>
  );
}

/** Tries each image in turn and falls back to a placeholder if none load. */
function Artwork({
  sources,
  className = "",
  iconSize = "h-10 w-10",
  style,
}: {
  sources: string[];
  className?: string;
  iconSize?: string;
  style?: React.CSSProperties;
}) {
  const [index, setIndex] = React.useState(0);
  // A new song starts from its own art again (a broken image on the last song
  // must not leave this one without the default art)
  const key = sources.join("|");
  React.useEffect(() => setIndex(0), [key]);
  const src = sources[index];
  if (!src) {
    return (
      <div
        className={`${className} flex items-center justify-center`}
        style={{ background: "linear-gradient(135deg, var(--accent), #1e1b4b)", ...style }}
      >
        <Music className={`${iconSize} text-white/85`} aria-hidden />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      className={`${className} object-cover bg-zinc-900`}
      style={style}
      onError={() => setIndex((i) => i + 1)}
    />
  );
}

/** Animated equalizer bars (decorative; the overlay doesn't hear the audio). */
function Bars({ count, idle, className = "", height = 28 }: { count: number; idle?: boolean; className?: string; height?: number }) {
  return (
    <div className={`flex items-end gap-[3px] ${className}`} style={{ height }} aria-hidden>
      {Array.from({ length: count }).map((_, i) => (
        <span
          key={i}
          className="w-[4px] rounded-full origin-bottom"
          style={{
            height: "100%",
            background: "linear-gradient(to top, var(--accent), #fff)",
            opacity: 0.9,
            transform: idle ? "scaleY(0.18)" : undefined,
            animation: idle ? undefined : `ov-eq ${0.7 + ((i * 37) % 9) / 10}s ease-in-out ${-((i * 53) % 10) / 10}s infinite alternate`,
          }}
        />
      ))}
    </div>
  );
}

export const OVERLAY_KEYFRAMES = `
@keyframes ov-eq { 0% { transform: scaleY(.15) } 50% { transform: scaleY(.7) } 100% { transform: scaleY(1) } }
@keyframes ov-spin { to { transform: rotate(360deg) } }
@keyframes ov-sheen { 0% { transform: translateX(-120%) skewX(-20deg) } 60%,100% { transform: translateX(320%) skewX(-20deg) } }
@keyframes ov-aurora { 0% { transform: scale(1.6) rotate(0deg) } 100% { transform: scale(1.9) rotate(8deg) } }
@keyframes ov-flicker { 0%,19%,21%,62%,64%,100% { opacity: 1 } 20%,63% { opacity: .78 } }
@keyframes ov-pulse { 0%,100% { box-shadow: 0 0 14px var(--accent), 0 0 40px color-mix(in srgb, var(--accent) 45%, transparent), inset 0 0 14px color-mix(in srgb, var(--accent) 40%, transparent) }
  50% { box-shadow: 0 0 20px var(--accent), 0 0 60px color-mix(in srgb, var(--accent) 60%, transparent), inset 0 0 20px color-mix(in srgb, var(--accent) 55%, transparent) } }
`;

const clamp2 = "line-clamp-2 break-words";

/* ------------------------------------------------------------------ */
/* 1. Glass: frosted panel                                              */
/* ------------------------------------------------------------------ */

function GlassCard({ layout, songName, artistName, tier, artwork }: OverlayCardProps) {
  const panel =
    "relative overflow-hidden border border-white/25 bg-white/[0.12] backdrop-blur-2xl shadow-[0_20px_50px_-12px_rgba(0,0,0,0.6)]";
  const shine = (
    <span className="pointer-events-none absolute inset-0 bg-gradient-to-br from-white/25 via-white/0 to-white/5" aria-hidden />
  );
  if (layout === "square") {
    return (
      <div className={`${panel} w-80 rounded-[28px] p-3`} style={{ fontFamily: FONT.grotesk }}>
        {shine}
        <div className="relative">
          <Artwork sources={artwork} className="aspect-square w-full rounded-[20px]" iconSize="h-16 w-16" />
          <TierBadge tier={tier} variant="solid" className="absolute left-3 top-3" />
        </div>
        <div className="relative px-2 pb-1 pt-3">
          <p className={`text-[22px] font-bold leading-[1.1] tracking-[-0.02em] text-white ${clamp2}`}>{songName}</p>
          <p className="mt-1 truncate text-[15px] font-medium text-white/75">{artistName}</p>
        </div>
      </div>
    );
  }
  return (
    <div className={`${panel} flex w-[34rem] items-center gap-4 rounded-[26px] p-3 pr-6`} style={{ fontFamily: FONT.grotesk }}>
      {shine}
      <Artwork sources={artwork} className="relative h-24 w-24 shrink-0 rounded-[18px]" />
      <div className="relative min-w-0 flex-1">
        <TierBadge tier={tier} variant="glass" className="mb-1.5" />
        <p className={`text-[24px] font-bold leading-[1.1] tracking-[-0.02em] text-white ${clamp2}`}>{songName}</p>
        <p className="mt-0.5 truncate text-[16px] font-medium text-white/75">{artistName}</p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 2. Aurora: the artwork's colors, blurred into a glowing backdrop     */
/* ------------------------------------------------------------------ */

function AuroraCard({ layout, songName, artistName, tier, artwork, idle }: OverlayCardProps) {
  const backdrop = (
    <>
      <Artwork
        sources={artwork}
        className="absolute inset-0 h-full w-full blur-2xl saturate-[1.8]"
        style={{ animation: idle ? undefined : "ov-aurora 9s ease-in-out infinite alternate", transform: "scale(1.6)" }}
      />
      <span className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/45 to-black/20" aria-hidden />
    </>
  );
  const title = { fontFamily: FONT.syne };
  if (layout === "square") {
    return (
      <div className="relative w-80 overflow-hidden rounded-[28px] shadow-2xl ring-1 ring-white/15">
        {backdrop}
        <div className="relative p-4">
          <Artwork sources={artwork} className="aspect-square w-full rounded-2xl shadow-[0_18px_40px_-10px_rgba(0,0,0,0.8)]" iconSize="h-16 w-16" />
          <div className="mt-4">
            <TierBadge tier={tier} variant="solid" />
            <p className={`mt-2 text-[24px] font-extrabold leading-[1.05] text-white ${clamp2}`} style={title}>
              {songName}
            </p>
            <p className="mt-1 truncate text-[15px] font-medium text-white/80" style={{ fontFamily: FONT.grotesk }}>
              {artistName}
            </p>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="relative w-[34rem] overflow-hidden rounded-[26px] shadow-2xl ring-1 ring-white/15">
      {backdrop}
      <div className="relative flex items-center gap-4 p-3.5 pr-6">
        <Artwork sources={artwork} className="h-24 w-24 shrink-0 rounded-2xl shadow-[0_12px_30px_-8px_rgba(0,0,0,0.8)]" />
        <div className="min-w-0 flex-1">
          <TierBadge tier={tier} variant="solid" className="mb-2" />
          <p className={`text-[25px] font-extrabold leading-[1.05] text-white ${clamp2}`} style={title}>
            {songName}
          </p>
          <p className="mt-1 truncate text-[16px] font-medium text-white/80" style={{ fontFamily: FONT.grotesk }}>
            {artistName}
          </p>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 3. Visualizer: dark card with a live-looking equalizer               */
/* ------------------------------------------------------------------ */

function VisualizerCard({ layout, songName, artistName, tier, artwork, idle }: OverlayCardProps) {
  const title = { fontFamily: FONT.unbounded };
  const frame = "relative overflow-hidden bg-[#0b0b10]/92 ring-1 ring-white/10 shadow-2xl";
  if (layout === "square") {
    return (
      <div className={`${frame} w-80 rounded-3xl`}>
        <div className="relative">
          <Artwork sources={artwork} className="aspect-square w-full" iconSize="h-16 w-16" />
          <span className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#0b0b10] to-transparent" aria-hidden />
          <Bars count={34} idle={idle} height={46} className="absolute inset-x-4 bottom-2" />
          <TierBadge tier={tier} variant="solid" className="absolute left-3 top-3" />
        </div>
        <div className="px-4 pb-4 pt-2">
          <p className={`text-[19px] font-semibold leading-[1.15] tracking-[-0.01em] text-white ${clamp2}`} style={title}>
            {songName}
          </p>
          <p className="mt-1.5 truncate text-[12px] font-medium uppercase tracking-[0.18em]" style={{ color: "var(--accent)", fontFamily: FONT.grotesk }}>
            {artistName}
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className={`${frame} w-[34rem] rounded-3xl`}>
      <div className="relative flex items-center gap-4 p-3 pr-5">
        <div className="relative shrink-0">
          <Artwork sources={artwork} className="h-24 w-24 rounded-2xl" />
          <span
            className="absolute -inset-[3px] rounded-[18px] opacity-80"
            style={{ boxShadow: "0 0 0 2px var(--accent), 0 0 18px var(--accent)" }}
            aria-hidden
          />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-3">
            <TierBadge tier={tier} variant="solid" />
            <Bars count={18} idle={idle} height={22} />
          </div>
          <p className={`mt-1.5 text-[20px] font-semibold leading-[1.15] tracking-[-0.01em] text-white ${clamp2}`} style={title}>
            {songName}
          </p>
          <p className="mt-1 truncate text-[12px] font-medium uppercase tracking-[0.18em]" style={{ color: "var(--accent)", fontFamily: FONT.grotesk }}>
            {artistName}
          </p>
        </div>
      </div>
      <Bars count={92} idle={idle} height={10} className="absolute inset-x-0 bottom-0 justify-between px-1 opacity-60" />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 4. Neon: glowing sign                                                */
/* ------------------------------------------------------------------ */

function NeonCard({ layout, songName, artistName, tier, artwork, idle }: OverlayCardProps) {
  const glowText: React.CSSProperties = {
    fontFamily: FONT.neon,
    color: "#fff",
    textShadow: "0 0 4px #fff, 0 0 12px var(--accent), 0 0 28px var(--accent)",
    animation: idle ? undefined : "ov-flicker 7s infinite",
  };
  const frame = "relative rounded-3xl border-2 bg-black/85";
  const frameStyle: React.CSSProperties = {
    borderColor: "var(--accent)",
    animation: idle ? undefined : "ov-pulse 2.8s ease-in-out infinite",
    boxShadow: "0 0 14px var(--accent)",
  };
  if (layout === "square") {
    return (
      <div className={`${frame} w-80 p-4`} style={frameStyle}>
        <Artwork sources={artwork} className="aspect-square w-full rounded-2xl" iconSize="h-16 w-16" style={{ boxShadow: "0 0 18px var(--accent)" }} />
        <div className="mt-4 text-center">
          <TierBadge tier={tier} variant="glow" />
          <p className={`mt-2.5 text-[26px] font-semibold leading-[1.1] ${clamp2}`} style={glowText}>
            {songName}
          </p>
          <p className="mt-1.5 truncate text-[14px] font-semibold uppercase tracking-[0.25em] text-white/85" style={{ fontFamily: FONT.grotesk }}>
            {artistName}
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className={`${frame} flex w-[34rem] items-center gap-5 p-3.5 pr-6`} style={frameStyle}>
      <Artwork sources={artwork} className="h-24 w-24 shrink-0 rounded-2xl" style={{ boxShadow: "0 0 16px var(--accent)" }} />
      <div className="min-w-0 flex-1">
        <TierBadge tier={tier} variant="glow" className="mb-2" />
        <p className={`text-[27px] font-semibold leading-[1.08] ${clamp2}`} style={glowText}>
          {songName}
        </p>
        <p className="mt-1 truncate text-[13px] font-semibold uppercase tracking-[0.25em] text-white/85" style={{ fontFamily: FONT.grotesk }}>
          {artistName}
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 5. Vinyl: a record sliding out of its sleeve                         */
/* ------------------------------------------------------------------ */

function Record({ artwork, size, idle }: { artwork: string[]; size: number; idle?: boolean }) {
  return (
    <div
      className="relative shrink-0 rounded-full shadow-[0_10px_30px_rgba(0,0,0,0.6)]"
      style={{
        width: size,
        height: size,
        background:
          "repeating-radial-gradient(circle at center, #111 0 2px, #1c1c1c 2px 3px), radial-gradient(circle, #222, #050505)",
        animation: idle ? undefined : "ov-spin 3.2s linear infinite",
      }}
      aria-hidden
    >
      <span className="absolute inset-0 rounded-full bg-[conic-gradient(from_30deg,transparent_0_20%,rgba(255,255,255,0.12)_25%,transparent_32%,transparent_70%,rgba(255,255,255,0.08)_75%,transparent_82%)]" />
      <Artwork
        sources={artwork}
        className="absolute rounded-full"
        iconSize="h-5 w-5"
        style={{ inset: size * 0.3, width: size * 0.4, height: size * 0.4 }}
      />
      <span className="absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-zinc-200" />
    </div>
  );
}

function VinylCard({ layout, songName, artistName, tier, artwork, idle }: OverlayCardProps) {
  const title: React.CSSProperties = { fontFamily: FONT.serif, fontStyle: "italic" };
  const paper = "relative overflow-hidden bg-[#f4efe6] text-[#18140f] shadow-[0_20px_50px_-12px_rgba(0,0,0,0.7)]";
  if (layout === "square") {
    return (
      <div className={`${paper} w-80 rounded-[22px] p-4`}>
        <div className="relative h-[190px]">
          <div className="absolute right-0 top-1/2 -translate-y-1/2">
            <Record artwork={artwork} size={176} idle={idle} />
          </div>
          <Artwork sources={artwork} className="relative h-[190px] w-[190px] rounded-md shadow-[6px_0_18px_rgba(0,0,0,0.35)]" iconSize="h-14 w-14" />
        </div>
        <div className="mt-4">
          <TierBadge tier={tier} variant="solid" />
          <p className={`mt-2 text-[30px] leading-[1] ${clamp2}`} style={title}>
            {songName}
          </p>
          <p className="mt-1.5 truncate text-[12px] font-semibold uppercase tracking-[0.22em] text-[#18140f]/70" style={{ fontFamily: FONT.grotesk }}>
            {artistName}
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className={`${paper} flex w-[34rem] items-center rounded-[22px] p-3 pr-6`}>
      <div className="relative h-24 w-[9.5rem] shrink-0">
        <div className="absolute left-[3.25rem] top-1/2 -translate-y-1/2">
          <Record artwork={artwork} size={92} idle={idle} />
        </div>
        <Artwork sources={artwork} className="relative h-24 w-24 rounded-md shadow-[6px_0_14px_rgba(0,0,0,0.35)]" />
      </div>
      <div className="min-w-0 flex-1 pl-2">
        <TierBadge tier={tier} variant="solid" className="mb-1" />
        <p className={`text-[31px] leading-[1] ${clamp2}`} style={title}>
          {songName}
        </p>
        <p className="mt-1 truncate text-[12px] font-semibold uppercase tracking-[0.22em] text-[#18140f]/70" style={{ fontFamily: FONT.grotesk }}>
          {artistName}
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* 6. Chrome: glossy black with a light sweep                           */
/* ------------------------------------------------------------------ */

function ChromeCard({ layout, songName, artistName, tier, artwork, idle }: OverlayCardProps) {
  const frame =
    "relative overflow-hidden bg-[linear-gradient(160deg,#2a2a31_0%,#0c0c10_45%,#18181d_100%)] ring-1 ring-white/15 shadow-[0_24px_50px_-12px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.25)]";
  const sheen = idle ? null : (
    <span
      className="pointer-events-none absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-white/20 to-transparent"
      style={{ animation: "ov-sheen 5s ease-in-out infinite" }}
      aria-hidden
    />
  );
  const gloss = <span className="pointer-events-none absolute inset-x-0 top-0 h-1/2 bg-gradient-to-b from-white/[0.09] to-transparent" aria-hidden />;
  const title: React.CSSProperties = {
    fontFamily: FONT.bebas,
    backgroundImage: "linear-gradient(180deg,#ffffff 0%,#e4e4e7 55%,#a1a1aa 100%)",
    WebkitBackgroundClip: "text",
    backgroundClip: "text",
    color: "transparent",
    letterSpacing: "0.02em",
  };
  const accentBar = <span className="absolute left-0 top-0 h-full w-1.5" style={{ background: "var(--accent)" }} aria-hidden />;
  if (layout === "square") {
    return (
      <div className={`${frame} w-80 rounded-2xl`}>
        {gloss}
        {sheen}
        <Artwork sources={artwork} className="aspect-square w-full" iconSize="h-16 w-16" />
        <div className="relative px-5 pb-4 pt-3">
          {accentBar}
          <TierBadge tier={tier} variant="outline" />
          <p className={`mt-1.5 text-[38px] leading-[0.95] ${clamp2}`} style={title}>
            {songName}
          </p>
          <p className="mt-1 truncate text-[14px] font-medium text-zinc-300" style={{ fontFamily: FONT.grotesk }}>
            {artistName}
          </p>
        </div>
      </div>
    );
  }
  return (
    <div className={`${frame} flex w-[34rem] items-center gap-4 rounded-2xl p-3 pl-5 pr-6`}>
      {gloss}
      {sheen}
      {accentBar}
      <Artwork sources={artwork} className="relative h-24 w-24 shrink-0 rounded-lg ring-1 ring-white/20" />
      <div className="relative min-w-0 flex-1">
        <TierBadge tier={tier} variant="outline" />
        <p className={`mt-1 text-[40px] leading-[0.95] ${clamp2}`} style={title}>
          {songName}
        </p>
        <p className="mt-0.5 truncate text-[15px] font-medium text-zinc-300" style={{ fontFamily: FONT.grotesk }}>
          {artistName}
        </p>
      </div>
    </div>
  );
}

const DESIGNS: Record<OverlayStyle, React.FC<OverlayCardProps>> = {
  glass: GlassCard,
  aurora: AuroraCard,
  visualizer: VisualizerCard,
  neon: NeonCard,
  vinyl: VinylCard,
  chrome: ChromeCard,
};
