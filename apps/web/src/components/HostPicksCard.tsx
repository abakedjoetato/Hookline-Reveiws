"use client";

import * as React from "react";
import type { LivePick } from "@platform/types";
import { Sparkles } from "lucide-react";
import { api } from "@/lib/api";
import { PICKS_EVENT } from "@/hooks/useLiveSocket";

/** The host's picks of the night in this live (up to 3), on the station page */
export function HostPicksCard({ sessionId, hostName }: { sessionId: string; hostName: string }) {
  const [picks, setPicks] = React.useState<LivePick[] | null>(null);
  React.useEffect(() => {
    let alive = true;
    const load = () =>
      api.liveSessions
        .getPicks(sessionId)
        .then((p) => alive && setPicks(p))
        .catch(() => undefined);
    load();
    const t = setInterval(() => document.visibilityState === "visible" && load(), 30_000);
    window.addEventListener(PICKS_EVENT, load);
    return () => {
      alive = false;
      clearInterval(t);
      window.removeEventListener(PICKS_EVENT, load);
    };
  }, [sessionId]);

  if (!picks || picks.length === 0) return null;
  return (
    <section className="rounded-2xl border glass p-5 sm:p-6 space-y-3" aria-label="Picks of the night">
      <div>
        <h2 className="text-lg sm:text-xl font-black text-zinc-100 flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-amber-300" /> {hostName}&apos;s picks of the night
        </h2>
        <p className="text-xs text-zinc-400 mt-0.5">Songs the host starred tonight.</p>
      </div>
      <ol className="grid gap-2 sm:grid-cols-3">
        {picks.map((p) => (
          <li key={p.entryId} className="rounded-xl border border-amber-400/30 bg-amber-400/[0.06] px-3 py-2.5">
            <p className="text-sm font-semibold text-zinc-100 truncate">{p.songName}</p>
            <p className="text-xs text-zinc-400 truncate">{p.artistName}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
