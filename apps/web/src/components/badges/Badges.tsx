"use client";

import * as React from "react";
import type { Badge, BadgeCategory, BadgeTier, HostRatingSummary } from "@platform/types";
import {
  Award,
  CalendarClock,
  Crown,
  Disc3,
  Gem,
  Heart,
  Music2,

  Send,
  Star,
  StarHalf,
  Trophy,
  Zap, Sparkles } from "lucide-react";

/** Bronze → silver → gold → platinum → diamond */
const TIER_STYLE: Record<BadgeTier, { ring: string; bg: string; text: string; name: string }> = {
  1: { ring: "ring-orange-700/60", bg: "from-orange-900/50 to-orange-950/30", text: "text-orange-300", name: "Bronze" },
  2: { ring: "ring-zinc-300/50", bg: "from-zinc-600/40 to-zinc-800/30", text: "text-zinc-100", name: "Silver" },
  3: { ring: "ring-amber-400/60", bg: "from-amber-600/35 to-amber-900/25", text: "text-amber-200", name: "Gold" },
  4: { ring: "ring-cyan-300/60", bg: "from-cyan-700/35 to-slate-900/30", text: "text-cyan-100", name: "Platinum" },
  5: { ring: "ring-fuchsia-300/70", bg: "from-fuchsia-600/35 via-violet-700/30 to-sky-700/30", text: "text-fuchsia-100", name: "Diamond" },
};

const ICON: Record<BadgeCategory, React.ElementType> = {
  submissions: Send,
  plays: Music2,
  member: CalendarClock,
  priority: Zap,
  chart: Trophy,
  "chart-first": Crown,
  tips: Heart,
  "host-time": CalendarClock,
  "host-plays": Disc3,
  picks: Sparkles,
  "top-host": Crown,
  rating: Star,
  custom: Award,
};

/** The badge's picture: admin artwork when uploaded (shown whole, no ring), otherwise the default design */
export function BadgeIcon({ badge, size = "md" }: { badge: Badge; size?: "md" | "lg" | "xl" }) {
  const t = TIER_STYLE[badge.tier];
  const Icon = ICON[badge.category] ?? Award;
  const box = size === "xl" ? "h-24 w-24 sm:h-28 sm:w-28" : size === "lg" ? "h-14 w-14" : "h-8 w-8";
  if (badge.imageUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={badge.imageUrl}
        alt=""
        className={`${box} shrink-0 object-contain ${size === "xl" ? "drop-shadow-[0_6px_18px_rgba(0,0,0,0.55)]" : ""}`}
      />
    );
  }
  const iconSize = size === "xl" ? "h-11 w-11 sm:h-12 sm:w-12" : size === "lg" ? "h-7 w-7" : "h-4 w-4";
  return (
    <span className={`relative flex ${box} shrink-0 items-center justify-center rounded-full bg-gradient-to-br ${t.bg}`}>
      <Icon className={`${iconSize} ${t.text}`} aria-hidden />
      {badge.tier === 5 && <Gem className={`absolute right-[8%] top-[8%] ${size === "xl" ? "h-5 w-5" : "h-3 w-3"} text-fuchsia-200`} aria-hidden />}
    </span>
  );
}

/** One badge: big picture, name in capitals underneath; tap to see what it's for */
export function BadgeTile({ badge }: { badge: Badge }) {
  const t = TIER_STYLE[badge.tier];
  const [open, setOpen] = React.useState(false);
  return (
    <li className="flex flex-col items-center text-center">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        title={`${badge.description} · ${t.name}`}
        className="group flex flex-col items-center gap-3 rounded-2xl p-1 outline-none focus-visible:ring-2 focus-visible:ring-violet-500"
      >
        <span className="transition-transform duration-200 group-hover:scale-105">
          <BadgeIcon badge={badge} size="xl" />
        </span>
        <span className="text-xs sm:text-sm font-bold uppercase tracking-wider text-zinc-300 leading-tight">{badge.label}</span>
      </button>
      {open && (
        <span className="mt-1 max-w-[12rem] text-[11px] leading-snug text-zinc-400">
          {badge.description} · <span className={t.text}>{t.name}</span>
        </span>
      )}
    </li>
  );
}

/** Badges as a grid of big icons with their names underneath */
export function BadgeList({
  badges,
  empty,
  narrow = false,
}: {
  badges: Badge[] | undefined;
  empty?: string;
  /** Two across, for narrow side panels */
  narrow?: boolean;
}) {
  if (!badges?.length) return empty ? <p className="text-sm text-zinc-500">{empty}</p> : null;
  return (
    <ul
      className={`grid gap-x-4 gap-y-7 py-2 ${narrow ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4"}`}
      aria-label="Badges"
    >
      {badges.map((b) => (
        <BadgeTile key={b.id} badge={b} />
      ))}
    </ul>
  );
}

/** The gold "Top Host" plaque shown next to trusted hosts. */
export function TopHostPlaque({ size = "sm", className = "" }: { size?: "xs" | "sm"; className?: string }) {
  return (
    <span
      title="Trusted host"
      className={`inline-flex items-center gap-1 rounded-md border border-amber-300/70 bg-gradient-to-b from-amber-300 to-amber-500 font-black uppercase tracking-wider text-amber-950 shadow-[0_0_12px_rgba(251,191,36,0.35)] ${
        size === "xs" ? "px-1.5 py-px text-[11px]" : "px-2 py-0.5 text-[11px]"
      } ${className}`}
    >
      <Crown className={size === "xs" ? "h-2.5 w-2.5" : "h-3 w-3"} aria-hidden />
      Top Host
    </span>
  );
}

/** Gold ring classes for a trusted host's avatar or card. */
export const GOLD_RING = "ring-2 ring-amber-400 shadow-[0_0_18px_rgba(251,191,36,0.35)]";

/** Read-only stars, e.g. ★★★★½ 4.5 (32) */
export function StarsDisplay({
  rating,
  size = "sm",
  showCount = true,
}: {
  rating: HostRatingSummary | undefined;
  size?: "xs" | "sm";
  showCount?: boolean;
}) {
  if (!rating || rating.average === null) {
    return <span className="text-[11px] text-zinc-500">No ratings yet</span>;
  }
  const px = size === "xs" ? "h-3 w-3" : "h-3.5 w-3.5";
  const halves = Math.round(rating.average * 2);
  return (
    <span className="inline-flex items-center gap-1" title={`${rating.average} out of 5 from ${rating.count} rating${rating.count === 1 ? "" : "s"}`}>
      <span className="inline-flex" aria-hidden>
        {[1, 2, 3, 4, 5].map((i) => {
          const full = halves >= i * 2;
          const half = !full && halves === i * 2 - 1;
          return half ? (
            <span key={i} className={`relative ${px}`}>
              <Star className={`absolute inset-0 ${px} text-zinc-500`} />
              <StarHalf className={`absolute inset-0 ${px} fill-amber-400 text-amber-400`} />
            </span>
          ) : (
            <Star key={i} className={`${px} ${full ? "fill-amber-400 text-amber-400" : "text-zinc-500"}`} />
          );
        })}
      </span>
      <span className={`font-semibold text-zinc-200 tabular-nums ${size === "xs" ? "text-[11px]" : "text-xs"}`}>
        {rating.average.toFixed(1)}
      </span>
      {showCount && <span className="text-[11px] text-zinc-500 tabular-nums">({rating.count})</span>}
      <span className="sr-only">
        {rating.average} out of 5 stars from {rating.count} ratings
      </span>
    </span>
  );
}

/**
 * Pick a rating from half a star to 5 stars. Each star has a left half and a
 * right half to click; arrow keys move by half a star.
 */
export function StarPicker({
  value,
  onChange,
  disabled,
}: {
  /** Half stars, 1–10, or null */
  value: number | null;
  onChange: (halfStars: number) => void;
  disabled?: boolean;
}) {
  const [hover, setHover] = React.useState<number | null>(null);
  const shown = hover ?? value ?? 0;
  return (
    <div
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label="Your rating"
      aria-valuemin={0.5}
      aria-valuemax={5}
      aria-valuenow={value ? value / 2 : undefined}
      aria-valuetext={value ? `${value / 2} stars` : "Not rated"}
      aria-disabled={disabled}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === "ArrowRight" || e.key === "ArrowUp") {
          e.preventDefault();
          onChange(Math.min(10, (value ?? 0) + 1));
        } else if (e.key === "ArrowLeft" || e.key === "ArrowDown") {
          e.preventDefault();
          onChange(Math.max(1, (value ?? 2) - 1));
        }
      }}
      onMouseLeave={() => setHover(null)}
      className={`inline-flex items-center gap-0.5 rounded-lg p-1 outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
        disabled ? "opacity-50" : "cursor-pointer"
      }`}
    >
      {[1, 2, 3, 4, 5].map((i) => {
        const full = shown >= i * 2;
        const half = !full && shown === i * 2 - 1;
        return (
          <span key={i} className="relative h-7 w-7">
            <Star className={`absolute inset-0 h-7 w-7 ${full ? "fill-amber-400 text-amber-400" : "text-zinc-500"}`} />
            {half && <StarHalf className="absolute inset-0 h-7 w-7 fill-amber-400 text-amber-400" />}
            {!disabled && (
              <>
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={`${i - 0.5} stars`}
                  className="absolute inset-y-0 left-0 w-1/2"
                  onMouseEnter={() => setHover(i * 2 - 1)}
                  onClick={() => onChange(i * 2 - 1)}
                />
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={`${i} stars`}
                  className="absolute inset-y-0 right-0 w-1/2"
                  onMouseEnter={() => setHover(i * 2)}
                  onClick={() => onChange(i * 2)}
                />
              </>
            )}
          </span>
        );
      })}
      <span className="ml-1.5 w-10 text-sm font-bold tabular-nums text-amber-200">{shown ? (shown / 2).toFixed(1) : "–"}</span>
    </div>
  );
}

