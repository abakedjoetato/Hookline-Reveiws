"use client";

import * as React from "react";
import type { HostQueueEntry } from "@platform/types";
import { AI_MUSIC_FLAG_LABELS } from "@platform/validation";

type Flag = NonNullable<HostQueueEntry["aiFlag"]>;

const TINTS: Record<Flag, string> = {
  HUMAN: "bg-emerald-500/15 text-emerald-200 border-emerald-500/40",
  AI_GENERATED: "bg-rose-500/15 text-rose-200 border-rose-500/40",
  AI_VOCAL: "bg-amber-500/15 text-amber-200 border-amber-500/40",
  AI_INSTRUMENTAL: "bg-violet-500/15 text-violet-200 border-violet-500/40",
  LINK: "bg-blue-500/15 text-blue-200 border-blue-500/40",
};

/**
 * The host's private AI music flag for a song (Human, AI Generated, AI Vocal
 * or AI Instrumental), or a blue Link tag for a song sent as a link, which
 * isn't checked. Only the host's console ever gets one, and only when they
 * turn AI flags on in Settings.
 */
export function AiFlagBadge({ flag, small = false }: { flag?: HostQueueEntry["aiFlag"]; small?: boolean }) {
  if (!flag || !(flag in TINTS)) return null;
  const label = flag === "LINK" ? "Link" : AI_MUSIC_FLAG_LABELS[flag];
  return (
    <span
      className={`shrink-0 inline-flex items-center rounded border font-semibold whitespace-nowrap ${
        small ? "text-[11px] px-1 py-px" : "text-[11px] px-1.5 py-0.5"
      } ${TINTS[flag]}`}
      title={
        flag === "LINK"
          ? "Sent as a link, so it isn't checked for AI music. Only you can see this."
          : `AI music check: ${label}. The check is automatic and not perfect, so it can get a song wrong. Only you can see this.`
      }
    >
      {label}
    </span>
  );
}
