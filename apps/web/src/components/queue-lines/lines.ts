import type { PublicLine, PublicQueueEntry } from "@platform/types";

/**
 * The colors hosts pick for their lines (the same slots as the line editor and
 * the stream overlays). They stay the same in every site theme, so a line
 * keeps its color wherever it shows.
 */
const SLOT: Record<string, string> = {
  TIER_COLOR_1: "#8b5cf6",
  TIER_COLOR_2: "#f59e0b",
  TIER_COLOR_3: "#10b981",
  TIER_COLOR_4: "#f43f5e",
  TIER_COLOR_5: "#ec4899",
  TIER_COLOR_6: "#06b6d4",
  TIER_COLOR_7: "#f97316",
  TIER_COLOR_8: "#84cc16",
  TIER_COLOR_9: "#6366f1",
  TIER_COLOR_10: "#a855f7",
};
export const NEUTRAL_LINE = "var(--color-zinc-400)";

/** Mixed into a color the host used before, so two lines never look the same */
const SHADES = [
  "white 45%",
  "#22d3ee 55%",
  "#fde047 55%",
  "#fb7185 55%",
  "#a3e635 55%",
  "#60a5fa 60%",
  "#f0abfc 60%",
  "#fdba74 65%",
  "#5eead4 65%",
];

/** Each line's color, by line id */
export function lineColors(lines: { id: string; colorSlot: string }[]): Map<string, string> {
  const used = new Map<string, number>();
  const out = new Map<string, string>();
  for (const line of lines) {
    if (line.colorSlot === "FREE_LINE") {
      out.set(line.id, NEUTRAL_LINE);
      continue;
    }
    const base = SLOT[line.colorSlot] ?? SLOT.TIER_COLOR_1!;
    const repeat = used.get(base) ?? 0;
    used.set(base, repeat + 1);
    out.set(line.id, repeat === 0 ? base : `color-mix(in oklab, ${base}, ${SHADES[(repeat - 1) % SHADES.length]})`);
  }
  return out;
}

/** Where each of `count` tracks runs, as a percentage of the player's width */
export function trackPositions(count: number): number[] {
  const gap = count > 1 ? Math.min(20, 84 / (count - 1)) : 0;
  return Array.from({ length: count }, (_, i) => 50 + (i - (count - 1) / 2) * gap);
}

export interface Track {
  id: string;
  color: string;
  /** Percentage across the player's width */
  x: number;
  status: PublicLine["status"];
}

/** The track for songs whose line isn't known */
export const OTHER_TRACK = "other";

/**
 * The tracks to draw: exactly one for each line the host has. When the host
 * keeps private which line each song is in, the songs share one plain track.
 * A song from a line this live no longer has gets its own plain track.
 */
export function buildTracks(lines: PublicLine[], waiting: PublicQueueEntry[]): { tracks: Track[]; trackOf: (e: PublicQueueEntry) => string } {
  const known = new Set(lines.map((l) => l.id));
  const placed = (e: PublicQueueEntry) => Boolean(e.lineId && known.has(e.lineId));
  const plain = { id: OTHER_TRACK, color: NEUTRAL_LINE, status: "OPEN" as const };
  const trackOf = (e: PublicQueueEntry) => (placed(e) ? e.lineId! : OTHER_TRACK);

  const shared = waiting.length > 0 && !waiting.some(placed);
  const list = shared
    ? [plain]
    : [
        ...lines.map((l) => ({ id: l.id, status: l.status })),
        ...(waiting.some((e) => !placed(e)) ? [plain] : []),
      ];
  const colors = lineColors(lines);
  const xs = trackPositions(list.length);
  return {
    tracks: list.map((t, i) => ({ id: t.id, status: t.status, color: colors.get(t.id) ?? NEUTRAL_LINE, x: xs[i]! })),
    trackOf,
  };
}

/** Songs waiting in each line */
export function waitingByLine(waiting: PublicQueueEntry[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const e of waiting) if (e.lineId) out.set(e.lineId, (out.get(e.lineId) ?? 0) + 1);
  return out;
}
