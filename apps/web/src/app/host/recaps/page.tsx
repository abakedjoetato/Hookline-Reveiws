"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Clock, DollarSign, Heart, Loader2, Music, Send, Star, UserPlus, Users } from "lucide-react";
import type { LiveRecap, LiveRecapListItem } from "@platform/types";
import { api } from "@/lib/api";
import { useAuth } from "@/providers/AuthProvider";
import { tierHex } from "@/lib/overlay-styles";

const money = (c: number) => `$${(c / 100).toFixed(2)}`;
const hours = (m: number) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} hr${m % 60 ? ` ${m % 60} min` : ""}`);
const when = (iso: string) =>
  new Date(iso).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Host: how each live went */
export default function LiveRecapsPage() {
  // Reading ?live= needs a Suspense boundary on a static page
  return (
    <React.Suspense fallback={<Loader2 className="h-5 w-5 animate-spin text-zinc-500" />}>
      <LiveRecaps />
    </React.Suspense>
  );
}

function LiveRecaps() {
  const router = useRouter();
  const params = useSearchParams();
  const { isAuthenticated, isLoading } = useAuth();
  const [lives, setLives] = React.useState<LiveRecapListItem[] | null>(null);
  const [selected, setSelected] = React.useState<string | null>(params.get("live"));
  const [recap, setRecap] = React.useState<LiveRecap | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      router.push("/login?redirect=/host/recaps");
      return;
    }
    api.host
      .getLives()
      .then((l) => {
        setLives(l);
        setSelected((s) => s ?? l[0]?.id ?? null);
      })
      .catch((e: any) => setError(e?.status === 403 ? "Recaps are for hosts." : e?.message || "Couldn't load your lives"));
  }, [isLoading, isAuthenticated, router]);

  React.useEffect(() => {
    if (!selected) return;
    setRecap(null);
    api.host
      .getLiveRecap(selected)
      .then(setRecap)
      .catch((e: any) => setError(e?.message || "Couldn't load that recap"));
  }, [selected]);

  const stats = recap
    ? [
        { icon: Clock, label: "On air", value: hours(recap.minutesOnAir) },
        { icon: Music, label: "Songs played", value: String(recap.songsPlayed) },
        { icon: Send, label: "Songs sent in", value: `${recap.songsSubmitted}${recap.prioritySongs ? ` (${recap.prioritySongs} priority)` : ""}` },
        { icon: Users, label: "Artists", value: String(recap.artists) },
        { icon: DollarSign, label: "Priority earnings", value: money(recap.priorityEarnedCents) },
        { icon: Heart, label: "Tips", value: recap.tipCount ? `${money(recap.tipsEarnedCents)} (${recap.tipCount})` : "$0.00" },
        { icon: UserPlus, label: "New followers", value: String(recap.newFollowers) },
      ]
    : [];

  return (
    <div className="space-y-6 pb-12">
      <div className="space-y-1">
        <Link href="/host/studio" className="inline-flex items-center gap-1 text-xs text-zinc-400 hover:text-zinc-200">
          <ArrowLeft className="h-3.5 w-3.5" /> Host console
        </Link>
        <h1 className="text-2xl font-black text-zinc-50">Live recaps</h1>
        <p className="text-sm text-zinc-400">How each of your lives went. Earnings are your share, after TheQueue&apos;s cut.</p>
      </div>
      {error && <p className="text-sm text-rose-400">{error}</p>}

      {!lives ? (
        !error && <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
      ) : lives.length === 0 ? (
        <p className="rounded-xl border border-dashed border-zinc-800 p-10 text-center text-sm text-zinc-400">
          Your recaps show up here after your first live ends.
        </p>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
          <ul className="space-y-1.5" aria-label="Your lives">
            {lives.map((l) => (
              <li key={l.id}>
                <button
                  type="button"
                  aria-current={selected === l.id ? "true" : undefined}
                  onClick={() => setSelected(l.id)}
                  className={`w-full rounded-lg border px-3 py-2 text-left ${
                    selected === l.id ? "border-violet-500/60 bg-violet-500/10" : "border-zinc-800 bg-zinc-900/40 hover:bg-zinc-900"
                  }`}
                >
                  <span className="block truncate text-sm font-semibold text-zinc-100">{l.liveTitle || "Untitled live"}</span>
                  <span className="block text-[11px] text-zinc-500">
                    {when(l.startedAt)} · {l.songsPlayed} played
                  </span>
                </button>
              </li>
            ))}
          </ul>

          <section className="space-y-5" aria-label="Recap">
            {!recap ? (
              <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
            ) : (
              <>
                <div>
                  <h2 className="text-xl font-bold text-zinc-50">{recap.liveTitle || "Untitled live"}</h2>
                  <p className="text-xs text-zinc-500">
                    {when(recap.startedAt)}
                    {recap.endedAt ? ` – ${new Date(recap.endedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}` : " · on air now"}
                  </p>
                </div>
                <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {stats.map((s) => (
                    <div key={s.label} className="rounded-xl border glass p-3">
                      <dt className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                        <s.icon className="h-3.5 w-3.5" /> {s.label}
                      </dt>
                      <dd className="mt-1 text-lg font-black text-zinc-100 tabular-nums">{s.value}</dd>
                    </div>
                  ))}
                </dl>
                {recap.leftWaiting !== null && recap.leftWaiting > 0 && (
                  <p className="text-sm text-zinc-300">
                    {recap.leftWaiting} song{recap.leftWaiting === 1 ? " is" : "s are"} still waiting. They carry into your next live.
                  </p>
                )}
                <div>
                  <h3 className="mb-2 text-sm font-bold text-zinc-200">Songs played</h3>
                  {recap.played.length === 0 ? (
                    <p className="text-sm text-zinc-500">No songs were played in this live.</p>
                  ) : (
                    <ol className="divide-y divide-zinc-800 rounded-xl border border-zinc-800">
                      {recap.played.map((p, i) => (
                        <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                          <span className="w-6 text-right text-xs text-zinc-500 tabular-nums">{i + 1}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-zinc-100">{p.songName}</span>
                            <span className="block truncate text-xs text-zinc-400">{p.artistName}</span>
                          </span>
                          {p.hostPick && (
                            <span
                              className="shrink-0 inline-flex items-center gap-1 rounded-full bg-amber-400/15 px-2 py-0.5 text-[11px] font-bold text-amber-300"
                              title="Your pick of the night"
                            >
                              <Star className="h-3 w-3 fill-current" /> Pick
                            </span>
                          )}
                          {p.tierName && (
                            <span
                              className="shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold uppercase text-zinc-950"
                              style={{ background: tierHex(p.colorSlot) }}
                            >
                              {p.tierName}
                            </span>
                          )}
                          {p.playedAt && (
                            <span className="hidden sm:block w-16 shrink-0 text-right text-[11px] text-zinc-500">
                              {new Date(p.playedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}
                            </span>
                          )}
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              </>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
