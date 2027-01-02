"use client";

import * as React from "react";
import { Repeat, Sparkles } from "lucide-react";
import type { UserSubmissionSummary } from "@platform/types";

/**
 * Buttons for your own song waiting in a host's queue: change the song or its
 * artwork, and move it up a tier. Only shows what you're allowed to do.
 */
export function OwnSongActions({
  submission,
  onChange,
  onUpgrade,
  compact = false,
}: {
  submission: UserSubmissionSummary | undefined;
  onChange: (s: UserSubmissionSummary) => void;
  onUpgrade: (s: UserSubmissionSummary) => void;
  /** Icon-only on small screens (queue rows) */
  compact?: boolean;
}) {
  if (!submission) return null;
  const canUpgrade = submission.currentQueueStatus === "QUEUED" && submission.sessionStatus === "LIVE";
  if (!submission.canChangeSong && !canUpgrade) return null;
  const label = compact ? "hidden sm:inline" : "";
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      {submission.canChangeSong && (
        <button
          type="button"
          onClick={() => onChange(submission)}
          title="Change the song, its name or its artwork"
          aria-label={`Change ${submission.songName}`}
          className="h-9 px-2.5 inline-flex items-center gap-1 rounded-md border border-sky-500/40 text-[11px] font-semibold text-sky-200 hover:bg-sky-500/10"
        >
          <Repeat className="h-3.5 w-3.5" />
          <span className={label}>Change</span>
        </button>
      )}
      {canUpgrade && (
        <button
          type="button"
          onClick={() => onUpgrade(submission)}
          title={submission.isPriority ? "Move to a higher tier" : "Move up with a priority spot"}
          aria-label={`${submission.isPriority ? "Move up" : "Upgrade"} ${submission.songName}`}
          className="h-9 px-2.5 inline-flex items-center gap-1 rounded-md border border-violet-500/50 text-[11px] font-semibold text-violet-200 hover:bg-violet-500/10"
        >
          <Sparkles className="h-3.5 w-3.5" />
          <span className={label}>{submission.isPriority ? "Move up" : "Upgrade"}</span>
        </button>
      )}
    </span>
  );
}
