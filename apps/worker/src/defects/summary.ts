import type { SoundCheckMark, SoundCheckSummary } from "@platform/types";
import { DETECTOR_VERSION, type Defect, type DefectType } from "./analyzer";

/** Bump when grading changes, so songs get checked again */
export const SOUND_CHECK_DETECTOR_VERSION = 4;
export const MAX_MARKS = 25;
/** Heavy defects closer than this become one marker */
const SAME_SPOT_SECONDS = 0.75;

const TYPE_LABEL: Record<DefectType, string> = {
  CLICK: "click",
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
  if (d.type !== "DROPOUT") parts.push(`+${d.score.toFixed(1)} dB over hearing`);
  if (d.duration >= 1) parts.push(`${clock(d.at)}–${clock(d.at + d.duration)}`);
  if (d.detail) parts.push(d.detail);
  return parts.join(" · ");
}

/** Counts, verdict and the Heavy markers for one song */
export function summarize(defects: Defect[]): SoundCheckSummary {
  const empty = () => ({ light: 0, medium: 0, heavy: 0 });
  const counts: SoundCheckSummary["counts"] = {
    CLICK: empty(),
    // no longer looked for since 2.6.0
    SHIMMER: empty(),
    RINGING: empty(),
    CLIPPING: empty(),
    DROPOUT: empty(),
  };
  let masked = 0;
  for (const d of defects) {
    if (d.tier === "UNHEARD") masked++;
    else counts[d.type][d.tier.toLowerCase() as "light" | "medium" | "heavy"]++;
  }
  const all = Object.values(counts);
  const heavy = all.reduce((n, c) => n + c.heavy, 0);
  const medium = all.reduce((n, c) => n + c.medium, 0);
  const light = all.reduce((n, c) => n + c.light, 0);
  const verdict: SoundCheckSummary["verdict"] = heavy > 0 ? "HEAVY" : medium >= 3 ? "NOTICEABLE" : medium > 0 || light >= 6 ? "MINOR" : "CLEAN";

  // Heavy defects become markers; the worst one wins when several share a spot
  const marks: SoundCheckMark[] = [];
  const heavyOnes = defects.filter((d) => d.tier === "HEAVY").sort((a, b) => a.at - b.at);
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
  // Too many: keep the ones the ear notices most
  let kept = marks;
  if (marks.length > MAX_MARKS) {
    const order: SoundCheckMark["type"][] = ["DROPOUT", "CLIPPING", "CLICK"];
    kept = [...marks].sort((a, b) => order.indexOf(a.type) - order.indexOf(b.type) || a.at - b.at).slice(0, MAX_MARKS);
    kept.sort((a, b) => a.at - b.at);
  }

  return {
    counts,
    masked,
    shimmerPercent: 0,
    shimmerLevel: "NONE",
    verdict,
    marks: kept,
    detectorVersion: DETECTOR_VERSION,
  };
}
