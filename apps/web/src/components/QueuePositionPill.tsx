import { ListOrdered } from "lucide-react";

/** "About 9 min" style wait, rounded so it doesn't look more exact than it is */
export function formatWait(seconds: number) {
  if (seconds < 90) return "about a minute";
  const min = Math.round(seconds / 60);
  if (min < 60) return `about ${min} min`;
  const h = Math.floor(min / 60);
  const m = Math.round((min % 60) / 5) * 5;
  return `about ${h} hr${m ? ` ${m} min` : ""}`;
}

/** Where a waiting song is in line, and roughly how long until it plays */
export function QueuePositionPill({
  position,
}: {
  position: { position: number; songsAhead: number; etaSeconds: number } | null | undefined;
}) {
  if (!position) return null;
  if (position.position === 0) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-2.5 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-400/50 shadow-[0_0_16px_-4px_rgb(16_185_129/0.7)]">
        <span className="qt-bars text-emerald-300" aria-hidden>
          <span />
          <span />
          <span />
        </span>
        In the host&apos;s player now
      </span>
    );
  }
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full bg-violet-500/15 px-2.5 py-1 text-xs font-semibold text-violet-200 ring-1 ring-violet-400/40 shadow-[0_0_14px_-6px_rgb(139_92_246/0.8)]"
      title="An estimate: the host can reorder the queue, and new priority songs can go ahead of yours."
    >
      <ListOrdered className="h-3.5 w-3.5" aria-hidden />
      #{position.position} in line
      <span className="font-normal text-violet-300/90">
        · {position.songsAhead === 0 ? "up next" : `${formatWait(position.etaSeconds)} wait`}
      </span>
    </span>
  );
}
