"use client";

import * as React from "react";
import type { HostQueueEntry } from "@platform/types";
import { AI_MUSIC_FLAG_LABELS } from "@platform/validation";

type Flag = NonNullable<HostQueueEntry["aiFlag"]>;

const TINTS: Record<Flag, string> = {
  HUMAN: "bg-emerald-500/15 text-emerald-200 border-emerald-500/40",
  AI_GENERATED: "bg-rose-500/15 text-rose-200 border-rose-500/40",
  AI_VOCAL: "bg-amber-500/15 text-amber-200 border-amber-500/40",
  AI_INSTRUMENTAL: "bg-sky-500/15 text-sky-200 border-sky-500/40",
};

/**
 * The host's private AI music flag for a song (Human, AI Generated, AI Vocal
 * or AI Instrumental). Only the host's console ever gets a flag, and only
 * when they turn AI flags on in Settings.
 */
export function AiFlagBadge({ flag, small = false }: { flag?: HostQueueEntry["aiFlag"]; small?: boolean }) {
  if (!flag || !(flag in TINTS)) return null;
  const label = AI_MUSIC_FLAG_LABELS[flag];
  return (
    <span
      className={`shrink-0 inline-flex items-center rounded border font-semibold whitespace-nowrap ${
        small ? "text-[9px] px-1 py-px" : "text-[10px] px-1.5 py-0.5"
      } ${TINTS[flag]}`}
      title={`AI music check: ${label}. Only you can see this.`}
    >
      {label}
    </span>
  );
}
