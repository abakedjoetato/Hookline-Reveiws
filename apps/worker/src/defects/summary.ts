import type { SoundCheckMark, SoundCheckSummary, SoundDefectType } from "@platform/types";
import { DETECTOR_VERSION, type Defect } from "./analyzer";

/** Bump when grading changes, so songs get checked again */
export const SOUND_CHECK_DETECTOR_VERSION = 3;
export const MAX_MARKS = 25;
/** Heavy defects closer than this become one marker */
const SAME_SPOT_SECONDS = 0.75;

const TYPE_LABEL: Record<SoundDefectType, string> = {
  CLICK: "click",
  SHIMMER: "shimmer",
  RINGING: "metallic ring",
  CLIPPING: "clipping",
  DROPOUT: "dropout",
};

function clock(seconds: number) {
  const s = Math.max(0, Math.round(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Why a defect is marked, in plain words */
export function markNote(d: Defect): string {
  const parts: string[] = [];
  if (d.type === "CLICK" || d.type === "SHIMMER" || d.type === "RINGING") parts.push(`+${d.score.toFixed(1)} dB over hearing`);
  if (d.duration >= 1) parts.push(`${clock(d.at)}–${clock(d.at + d.duration)}`);
  if (d.detail) parts.push(d.detail);
  return parts.join(" · ");
}

/** Counts, shimmer coverage, verdict and the Heavy markers for one song */
export function summarize(defects: Defect[], durationSeconds: number): SoundCheckSummary {
  const empty = () => ({ light: 0, medium: 0, heavy: 0 });
  const counts: SoundCheckSummary["counts"] = {
    CLICK: empty(),
    SHIMMER: empty(),
    RINGING: empty(),
    CLIPPING: empty(),
    DROPOUT: empty(),
  };
  let masked = 0;
  let shimmerSeconds = 0;
  let shimmerLevel: SoundCheckSummary["shimmerLevel"] = "NONE";
  const rank = { NONE: 0, LIGHT: 1, MEDIUM: 2, HEAVY: 3 } as const;
  for (const d of defects) {
    if (d.tier === "UNHEARD") { masked++; continue; }
    counts[d.type][d.tier.toLowerCase() as "light" | "medium" | "heavy"]++;
    if (d.type === "SHIMMER") {
      shimmerSeconds += d.duration;
      if (rank[d.tier] > rank[shimmerLevel]) shimmerLevel = d.tier;
    }
  }
  const all = Object.values(counts);
  const heavy = all.reduce((n, c) => n + c.heavy, 0);
  const medium = all.reduce((n, c) => n + c.medium, 0);
  const light = all.reduce((n, c) => n + c.light, 0);
  const verdict: SoundCheckSummary["verdict"] = heavy > 0 ? "HEAVY" : medium >= 3 ? "NOTICEABLE" : medium > 0 || light >= 6 ? "MINOR" : "CLEAN";

  // Heavy defects become markers; the worst one wins when several share a spot
  const marks: SoundCheckMark[] = [];
  // only what is still Heavy at the most relaxed setting is marked automatically
  const heavyOnes = defects.filter((d) => d.tier === "HEAVY" && (d.relaxedHeavy ?? true)).sort((a, b) => a.at - b.at);
  for (const d of heavyOnes) {
    const at = Math.round(d.at * 10) / 10;
    const label = `Heavy ${TYPE_LABEL[d.type]}`;
    const note = markNote(d);
    const near = marks.find((m) => Math.abs(m.at - at) < SAME_SPOT_SECONDS);
    if (near) {
      if (!near.label.includes(TYPE_LABEL[d.type])) {
        near.label += ` + ${TYPE_LABEL[d.type]}`;
        near.note += ` | ${note}`;
      }
      continue;
    }
    marks.push({ at, type: d.type, label, note });
  }
  // Too many: keep the ones the ear notices most (clicks, dropouts and clipping first, then the rest by time)
  let kept = marks;
  if (marks.length > MAX_MARKS) {
    const order: SoundDefectType[] = ["DROPOUT", "CLIPPING", "CLICK", "RINGING", "SHIMMER"];
    kept = [...marks].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type) || a.at - b.at).slice(0, MAX_MARKS);
    kept.sort((a, b) => a.at - b.at);
  }

  return {
    counts,
    masked,
    shimmerPercent: durationSeconds > 0 ? Math.min(100, Math.round((shimmerSeconds / durationSeconds) * 100)) : 0,
    shimmerLevel,
    verdict,
    marks: kept,
    detectorVersion: DETECTOR_VERSION,
  };
}
