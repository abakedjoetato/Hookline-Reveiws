"use client";

import * as React from "react";
import type { MyQueuePosition, PublicLine, PublicQueueEntry } from "@platform/types";
import { Button } from "@platform/ui";
import { formatWait } from "@/components/QueuePositionPill";
import { api } from "@/lib/api";
import { lineColors, NEUTRAL_LINE } from "./lines";
import "./queue-lines.css";

/**
 * Right after sending a song: it drops down its line and lands on its place
 * number, with the songs just ahead of it. The place comes from the server.
 */
export function InLine({
  sessionId,
  songs,
  lines,
  waiting,
  onClose,
}: {
  sessionId: string;
  /** The songs just sent, by the sender's own song ids */
  songs: { id: string; name: string }[];
  lines: PublicLine[];
  waiting: PublicQueueEntry[];
  onClose: () => void;
}) {
  const [places, setPlaces] = React.useState<MyQueuePosition[] | null>(null);
  const ids = songs.map((s) => s.id).join("|");

  React.useEffect(() => {
    let alive = true;
    api.liveSessions
      .getMyPositions(sessionId)
      .then((all) => {
        if (!alive) return;
        const sent = new Set(ids.split("|"));
        setPlaces(all.filter((p) => p.sourceTrackId && sent.has(p.sourceTrackId)).sort((a, b) => a.position - b.position));
      })
      .catch(() => alive && setPlaces([]));
    return () => {
      alive = false;
    };
  }, [sessionId, ids]);

  const first = places?.[0] ?? null;
  const lineId = first ? waiting.find((e) => e.id === first.queueEntryId)?.lineId : null;
  const line = lines.find((l) => l.id === lineId) ?? lines.find((l) => l.name === (first?.tierName ?? "Free line"));
  const color = (line && lineColors(lines).get(line.id)) || NEUTRAL_LINE;
  const names = songs.map((s) => `"${s.name}"`).join(", ");

  return (
    <div className="flex flex-col items-center py-2 text-center" style={{ "--line": color } as React.CSSProperties}>
      <div className="qt-land" aria-hidden="true">
        <i className="qt-land-track" />
        {first && first.position > 2 && <i className="qt-land-ahead" />}
        {first && first.position > 1 && <i className="qt-land-ahead is-near" />}
        <span key={first ? first.queueEntryId : "waiting"} className="qt-land-stop">
          {first ? (first.position === 0 ? "1" : first.position) : ""}
        </span>
      </div>
      <h3 className="mt-5 font-display text-3xl font-bold text-zinc-50" role="status">
        {!first ? "You're in line" : first.position === 0 ? "You're on air" : first.songsAhead === 0 ? "You're up next" : `You're #${first.position} in line`}
      </h3>
      <p className="mt-2 max-w-sm text-sm text-zinc-300">
        {names} {songs.length === 1 ? "is" : "are"} in {line && !line.isFree ? line.name : "the line"}
        {first && first.songsAhead > 0 ? `, ${formatWait(first.etaSeconds)} from now` : ""}. Keep the host&apos;s stream open to hear{" "}
        {songs.length === 1 ? "it" : "them"}.
      </p>
      <Button variant="primary" size="lg" onClick={onClose} className="mt-6 h-12 w-full">
        See the queue
      </Button>
    </div>
  );
}
