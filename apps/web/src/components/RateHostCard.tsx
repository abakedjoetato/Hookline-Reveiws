"use client";

import * as React from "react";
import Link from "next/link";
import type { MyHostRating } from "@platform/types";
import { Loader2, Star } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/providers/AuthProvider";
import { StarPicker, StarsDisplay } from "./badges/Badges";

/**
 * Rate a host out of 5 (half stars). Opens up once the host has played one
 * of your songs; you can change or remove your rating any time.
 */
export function RateHostCard({ hostname, hostName, onRated }: { hostname: string; hostName: string; onRated?: (r: MyHostRating) => void }) {
  const { user } = useAuth();
  const [mine, setMine] = React.useState<MyHostRating | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [saved, setSaved] = React.useState(false);

  React.useEffect(() => {
    if (!user) return;
    api.stations.getMyRating(hostname).then(setMine).catch(() => setMine(null));
  }, [user, hostname]);

  const save = async (halfStars: number | null) => {
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const r = halfStars ? await api.stations.rateHost(hostname, halfStars) : await api.stations.removeRating(hostname);
      setMine(r);
      onRated?.(r);
      setSaved(true);
    } catch (err: any) {
      setError(err?.message || "Couldn't save your rating");
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/40 p-5 space-y-3">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-base font-black text-zinc-100 flex items-center gap-2">
            <Star className="h-4 w-4 fill-amber-400 text-amber-400" /> Rate {hostName}
          </h2>
          <p className="text-xs text-zinc-400 mt-0.5">Out of 5 stars. Half stars count.</p>
        </div>
        {mine && <StarsDisplay rating={mine.summary} />}
      </div>

      {!user ? (
        <p className="text-sm text-zinc-400">
          <Link href={`/login?redirect=/${hostname}`} className="text-violet-400 hover:underline">
            Sign in
          </Link>{" "}
          to rate this host once they&apos;ve played one of your songs.
        </p>
      ) : !mine ? (
        <Loader2 className="h-4 w-4 animate-spin text-zinc-500" />
      ) : !mine.canRate ? (
        <p className="text-sm text-zinc-400">{mine.reason}</p>
      ) : (
        <div className="flex items-center gap-3 flex-wrap">
          <StarPicker value={mine.halfStars} onChange={(v) => save(v)} disabled={saving} />
          {saving && <Loader2 className="h-4 w-4 animate-spin text-zinc-500" />}
          {saved && !saving && <span className="text-xs text-emerald-400">Saved</span>}
          {mine.halfStars && !saving && (
            <button type="button" onClick={() => save(null)} className="text-xs text-zinc-500 hover:text-zinc-300 underline-offset-2 hover:underline">
              Remove my rating
            </button>
          )}
        </div>
      )}
      {error && <p className="text-xs text-rose-400">{error}</p>}
    </section>
  );
}
