"use client";

import * as React from "react";
import { AudioWaveform, Loader2 } from "lucide-react";
import type { SoundCheckInfo, SoundCheckSummary, SoundDefectType } from "@platform/types";
import { formatDuration } from "./useConsoleData";

const TYPE_NAMES: Record<SoundDefectType, [string, string]> = {
  CLICK: ["click", "clicks"],
  SHIMMER: ["shimmer stretch", "shimmer stretches"],
  RINGING: ["metallic ring", "metallic rings"],
  CLIPPING: ["clipping burst", "clipping bursts"],
  DROPOUT: ["dropout", "dropouts"],
};

const TYPE_HINTS: Record<SoundDefectType, string> = {
  CLICK: "A short tick or pop baked into the song, over in a few milliseconds",
  SHIMMER: "The AI 'sparkle' on vocals and cymbals: tiny high spikes that flicker on and off",
  RINGING: "A steady thin whistle above 6 kHz that sits on the music",
  CLIPPING: "Squared-off waveform peaks (distortion)",
  DROPOUT: "The sound cuts out for a split second",
};

const VERDICT: Record<SoundCheckSummary["verdict"], { label: string; tint: string }> = {
  CLEAN: {
    label: "Clean",
    tint: "bg-emerald-500/15 text-emerald-200 border-emerald-500/40",
  },
  MINOR: {
    label: "Minor",
    tint: "bg-yellow-500/15 text-yellow-100 border-yellow-500/40",
  },
  NOTICEABLE: {
    label: "Minor defects",
    tint: "bg-amber-500/15 text-amber-200 border-amber-500/40",
  },
  HEAVY: {
    label: "Heavy defects",
    tint: "bg-rose-500/15 text-rose-200 border-rose-500/40",
  },
};

const SHIMMER_WORDS: Record<SoundCheckSummary["shimmerLevel"], string> = {
  NONE: "none",
  LIGHT: "light",
  MEDIUM: "noticeable",
  HEAVY: "heavy",
};

/** "3 heavy · 5 medium · 2 light" for one type; empty when nothing was heard */
function tierLine(c: { light: number; medium: number; heavy: number }) {
  const parts: string[] = [];
  if (c.heavy) parts.push(`${c.heavy} heavy`);
  if (c.medium) parts.push(`${c.medium} medium`);
  if (c.light) parts.push(`${c.light} light`);
  return parts.join(" · ");
}

function badgeTitle(info: SoundCheckInfo) {
  if (info.status === "PENDING") return "Sound check: checking the song you're playing. Only you can see this.";
  if (info.status === "FAILED") return "Sound check couldn't read this file. Only you can see this.";
  const s = info.summary;
  if (!s) return "Sound check";
  const heard = (Object.keys(s.counts) as SoundDefectType[])
    .map((t) => {
      const line = tierLine(s.counts[t]);
      return line ? `${TYPE_NAMES[t][1]}: ${line}` : "";
    })
    .filter(Boolean);
  return `Sound check${s.detectorVersion ? ` (Spectre v${s.detectorVersion})` : ""}: ${VERDICT[s.verdict].label}${heard.length ? `. ${heard.join("; ")}` : ""}. Automatic and not perfect, so it can make mistakes. Only you can see this.`;
}

/**
 * Small tag on a queue row: the song's sound check verdict (heavy count, or
 * "Clean"). Only hosts an admin gave sound check to ever get one.
 */
export function SoundCheckBadge({ info, small = false }: { info?: SoundCheckInfo | null; small?: boolean }) {
  if (!info || info.status === "LINK") return null;
  const size = small ? "text-[11px] px-1 py-px" : "text-[11px] px-1.5 py-0.5";
  if (info.status === "PENDING")
    return (
      <span
        className={`shrink-0 inline-flex items-center gap-1 rounded border font-semibold whitespace-nowrap border-zinc-700 text-zinc-400 ${size}`}
        title={badgeTitle(info)}
      >
        <Loader2 className="h-3 w-3 animate-spin" /> Checking
      </span>
    );
  if (info.status === "FAILED" || !info.summary) return null;
  const s = info.summary;
  const heavy = Object.values(s.counts).reduce((n, c) => n + c.heavy, 0);
  const v = VERDICT[s.verdict];
  return (
    <span
      className={`shrink-0 inline-flex items-center gap-1 rounded border font-semibold whitespace-nowrap ${size} ${v.tint}`}
      title={badgeTitle(info)}
    >
      <AudioWaveform className="h-3 w-3" />
      {s.verdict === "HEAVY" ? `${heavy} heavy` : v.label}
      {s.shimmerLevel === "MEDIUM" || s.shimmerLevel === "HEAVY" ? " · shimmer" : ""}
    </span>
  );
}

/**
 * Under the player: the loaded song's sound check. What was heard, by type
 * and tier, and why each automatic marker is there (tap one to jump to it).
 * Shimmer only shows for songs checked before Spectre 2.6, which dropped it.
 */
export function SoundCheckPanel({
  info,
  onJump,
  hiddenAuto = 0,
  onRestoreAuto,
}: {
  info?: SoundCheckInfo | null;
  onJump: (seconds: number) => void;
  hiddenAuto?: number;
  onRestoreAuto?: () => void;
}) {
  if (!info || info.status === "LINK") return null;
  if (info.status === "PENDING")
    return (
      <p className="w-full flex items-center gap-1.5 text-[11px] text-zinc-400">
        <Loader2 className="h-3 w-3 animate-spin" /> Sound check is checking this song (a few seconds)…
      </p>
    );
  if (info.status === "FAILED" || !info.summary)
    return <p className="w-full text-[11px] text-zinc-500">Sound check couldn&apos;t read this file.</p>;

  const s = info.summary;
  const v = VERDICT[s.verdict];
  const types = (Object.keys(s.counts) as SoundDefectType[]).filter((t) => t !== "SHIMMER" && tierLine(s.counts[t]));
  return (
    <section
      aria-label="Sound check"
      className="w-full rounded-xl border border-zinc-800 bg-zinc-950/50 px-3 py-2.5 text-left space-y-2"
    >
      <header className="flex items-center gap-2 flex-wrap">
        <span className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
          <AudioWaveform className="h-3.5 w-3.5" /> Sound check
          {s.detectorVersion && (
            <span className="normal-case tracking-normal text-zinc-500">Spectre v{s.detectorVersion}</span>
          )}
        </span>
        <span className={`text-[11px] font-semibold px-1.5 py-0.5 rounded border ${v.tint}`}>{v.label}</span>
        <span className="text-[11px] text-zinc-500" title="Defects the music around them hides from the ear">
          {s.masked > 0 ? `${s.masked} masked (not heard)` : ""}
        </span>
      </header>

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-xs">
        {s.shimmerLevel !== "NONE" && (
          <>
            <dt className="text-zinc-400" title={TYPE_HINTS.SHIMMER}>
              Shimmer
            </dt>
            <dd className="text-zinc-200">
              {SHIMMER_WORDS[s.shimmerLevel]}, in {s.shimmerPercent}% of the song
            </dd>
          </>
        )}
        {types.map((t) => (
          <React.Fragment key={t}>
            <dt className="text-zinc-400 capitalize" title={TYPE_HINTS[t]}>
              {TYPE_NAMES[t][1]}
            </dt>
            <dd className="text-zinc-200">{tierLine(s.counts[t])}</dd>
          </React.Fragment>
        ))}
        {types.length === 0 && s.shimmerLevel === "NONE" && (
          <>
            <dt className="text-zinc-400">Clicks, clipping, dropouts</dt>
            <dd className="text-zinc-200">none you&apos;d hear</dd>
          </>
        )}
      </dl>

      {s.marks.length > 0 && (
        <div className="space-y-1">
          <p className="text-[11px] font-semibold text-rose-200">Marked automatically (Heavy, easy to hear):</p>
          <ul className="space-y-0.5">
            {s.marks.map((m) => (
              <li key={m.at}>
                <button
                  type="button"
                  onClick={() => onJump(m.at)}
                  className="w-full text-left text-xs rounded-md px-1.5 py-1 hover:bg-zinc-800/60 flex gap-2"
                >
                  <span className="font-mono tabular-nums text-rose-300 shrink-0">{formatDuration(m.at)}</span>
                  <span className="min-w-0">
                    <span className="font-semibold text-zinc-100">{m.label}</span>{" "}
                    <span className="text-zinc-400">{m.note}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {hiddenAuto > 0 && onRestoreAuto && (
            <button
              type="button"
              onClick={onRestoreAuto}
              className="text-[11px] text-zinc-400 underline hover:text-zinc-200"
            >
              Show {hiddenAuto} removed automatic marker
              {hiddenAuto === 1 ? "" : "s"} again
            </button>
          )}
        </div>
      )}
      <p className="text-[11px] text-zinc-500">
        Graded by what a listener can actually hear over the music (masking), not raw levels. Sound check is automatic
        and not perfect: it can miss a defect or mark one that isn&apos;t there, so trust your ears. Only you can see
        this.
      </p>
    </section>
  );
}
