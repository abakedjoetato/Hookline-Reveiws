"use client";

import * as React from "react";
import Link from "next/link";
import type { TopSupportersResponse } from "@platform/types";
import { Crown, ExternalLink, HeartHandshake } from "lucide-react";
import { SpotifyIcon } from "./PublicQueueView";

const PLACE = [
  { ring: "ring-amber-400/60", chip: "bg-amber-400 text-amber-950", glow: "from-amber-500/15" },
  { ring: "ring-slate-300/50", chip: "bg-slate-300 text-slate-900", glow: "from-slate-400/10" },
  { ring: "ring-orange-500/50", chip: "bg-orange-500 text-orange-950", glow: "from-orange-600/10" },
];

/**
 * A host's Top supporters: the artists who've paid the most for priority
 * spots with them. Names only, never amounts. Hidden if the host turned it
 * off; artists can opt out in Account → Settings.
 */
export function TopSupportersCard({ data, hostName }: { data: TopSupportersResponse | null; hostName: string }) {
  if (!data || !data.enabled) return null;

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 sm:p-6 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg sm:text-xl font-black text-zinc-100 flex items-center gap-2">
            <HeartHandshake className="h-5 w-5 text-rose-400" /> Top supporters
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">Artists who&apos;ve backed {hostName} the most with priority spots.</p>
        </div>
      </div>

      {data.items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-zinc-800 p-5 text-center text-sm text-zinc-400">
          No supporters yet. Send a priority song to be the first.
        </p>
      ) : (
        <ol className="grid gap-3 sm:grid-cols-3">
          {data.items.map((s, i) => {
            const look = PLACE[i] ?? PLACE[2];
            return (
              <li
                key={`${s.rank}-${s.artistName}`}
                className={`relative overflow-hidden rounded-xl border border-zinc-800 bg-gradient-to-br ${look.glow} to-transparent p-4`}
              >
                <div className="flex items-center gap-3">
                  <span
                    className={`relative h-11 w-11 shrink-0 rounded-full bg-zinc-800 ring-2 ${look.ring} flex items-center justify-center text-base font-black text-zinc-100`}
                  >
                    {s.artistName.slice(0, 1).toUpperCase()}
                    {s.rank === 1 && <Crown className="absolute -top-2.5 -right-1 h-4 w-4 text-amber-300 fill-amber-300/40" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <span className={`inline-block rounded px-1.5 py-px text-[10px] font-black ${look.chip}`}>#{s.rank}</span>
                    <p className="mt-1 text-sm font-bold text-zinc-100 truncate">{s.artistName}</p>
                    <p className="text-[11px] text-zinc-500">
                      {s.prioritySongs} priority song{s.prioritySongs === 1 ? "" : "s"}
                    </p>
                  </div>
                  {s.spotifyUrl && (
                    <a
                      href={s.spotifyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="shrink-0 h-9 w-9 inline-flex items-center justify-center rounded-lg border border-[#1DB954]/30 bg-[#1DB954]/10 text-[#1DB954] hover:bg-[#1DB954]/20"
                      title={`${s.artistName} on Spotify`}
                    >
                      <SpotifyIcon className="h-4 w-4 fill-[#1DB954]" />
                      <span className="sr-only">Spotify</span>
                    </a>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <p className="text-[11px] text-zinc-500">
        Ranked by priority spend with this host, after refunds. Amounts are private.{" "}
        <Link href="/account/settings" className="text-zinc-400 hover:text-zinc-200 underline-offset-2 hover:underline">
          Hide me from these lists
        </Link>
      </p>
    </section>
  );
}
