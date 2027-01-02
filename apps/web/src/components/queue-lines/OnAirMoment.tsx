"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import type { MyQueuePosition } from "@platform/types";
import { Tv, X } from "lucide-react";
import "./queue-lines.css";

const SHOWN_MS = 7000;

/**
 * The moment one of your songs goes on air: its color opens out from the
 * middle and fills the screen, then clears by itself. It plays once for each
 * song, and only when you were here while it still waited.
 */
export function OnAirMoment({
  positions,
  colorOf,
  streamUrl,
  platformLabel,
}: {
  positions: MyQueuePosition[];
  colorOf: (queueEntryId: string) => string;
  streamUrl: string | null;
  platformLabel: string;
}) {
  const waited = React.useRef(new Map<string, string>());
  const [song, setSong] = React.useState<{ id: string; name: string; color: string } | null>(null);

  React.useEffect(() => {
    for (const p of positions) {
      if (p.position > 0) {
        waited.current.set(p.queueEntryId, colorOf(p.queueEntryId));
      } else if (waited.current.has(p.queueEntryId)) {
        setSong({ id: p.queueEntryId, name: p.songName, color: waited.current.get(p.queueEntryId)! });
        waited.current.delete(p.queueEntryId);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- colors are read as the places come in
  }, [positions]);

  React.useEffect(() => {
    if (!song) return;
    const close = () => setSong(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const timer = window.setTimeout(close, SHOWN_MS);
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
    };
  }, [song]);

  if (!song) return null;
  // Outside the page, so the header and the tab bar sit under it
  return createPortal(
    <div key={song.id} className="qt-air" style={{ "--line": song.color } as React.CSSProperties} onClick={() => setSong(null)}>
      <i className="qt-air-fill" aria-hidden="true" />
      <div className="qt-air-words" role="status">
        <p className="font-display text-5xl font-bold leading-[0.95] tracking-tight sm:text-8xl">Your song is on air</p>
        <p className="mt-4 text-xl font-semibold break-words sm:text-2xl">{song.name}</p>
        {streamUrl && (
          <a
            href={streamUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => e.stopPropagation()}
            className="qt-press mt-7 inline-flex h-12 items-center gap-2 rounded-full bg-zinc-950 px-6 text-base font-bold text-white"
          >
            <Tv className="h-5 w-5" /> Listen on {platformLabel}
          </a>
        )}
      </div>
      <button
        type="button"
        onClick={() => setSong(null)}
        aria-label="Close"
        className="qt-air-close absolute right-4 top-[max(1rem,env(safe-area-inset-top))] grid h-11 w-11 place-items-center rounded-full bg-zinc-950 text-white"
      >
        <X className="h-5 w-5" />
      </button>
    </div>,
    document.body,
  );
}
