"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bell, Loader2, Mail } from "lucide-react";
import type { FollowedStation } from "@platform/types";
import { api } from "@/lib/api";
import { useAuth } from "@/providers/AuthProvider";
import { fromNow, useViewerTimeZone } from "@/lib/viewer-time-zone";
import { TimeZonePicker } from "@/components/follows/TimeZonePicker";

/** Hosts you follow: who's live now and who's on next */
export default function FollowingPage() {
  const router = useRouter();
  const { isAuthenticated, isLoading } = useAuth();
  const [zone] = useViewerTimeZone();
  const [items, setItems] = React.useState<FollowedStation[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(() => {
    api.me
      .following()
      .then(setItems)
      .catch((e: any) => setError(e?.message || "Couldn't load who you follow"));
  }, []);

  React.useEffect(() => {
    if (isLoading) return;
    if (!isAuthenticated) {
      router.push("/login?redirect=/following");
      return;
    }
    load();
  }, [isLoading, isAuthenticated, load, router]);

  return (
    <div className="mx-auto w-full max-w-2xl space-y-6 pb-12">
      <div>
        <h1 className="text-2xl font-black text-zinc-50 flex items-center gap-2">
          <Bell className="h-6 w-6 text-violet-400" /> Hosts you follow
        </h1>
        <p className="text-sm text-zinc-400 mt-1">You get an alert when they go live, and a reminder before their scheduled lives.</p>
        <TimeZonePicker className="mt-2" />
      </div>
      {error && <p className="text-sm text-rose-400">{error}</p>}
      {!items ? (
        <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-800 p-10 text-center space-y-3">
          <p className="text-sm text-zinc-400">You don&apos;t follow anyone yet.</p>
          <Link href="/hosts" className="inline-flex h-10 items-center rounded-lg bg-violet-600 px-4 text-sm font-bold text-white">
            Find hosts
          </Link>
        </div>
      ) : (
        <ul className="space-y-2">
          {items.map((s) => (
            <li key={s.stationId} className="flex items-center gap-3 rounded-xl border glass p-3">
              {s.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={s.avatarUrl} alt="" className="h-12 w-12 shrink-0 rounded-full object-cover" />
              ) : (
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-violet-600/30 text-lg font-bold text-violet-200">
                  {s.stationName.charAt(0).toUpperCase()}
                </span>
              )}
              <Link href={`/${s.slug}`} className="min-w-0 flex-1">
                <p className="font-bold text-zinc-100 truncate">{s.stationName}</p>
                <p className="text-xs text-zinc-400 truncate">
                  {s.isLive ? (
                    <span className="font-semibold text-emerald-400">● Live now</span>
                  ) : s.nextStartsAt ? (
                    <>
                      Next live{" "}
                      {new Date(s.nextStartsAt).toLocaleString(undefined, { timeZone: zone, weekday: "short", hour: "numeric", minute: "2-digit" })} (
                      {fromNow(s.nextStartsAt)})
                    </>
                  ) : (
                    "No schedule set"
                  )}
                </p>
              </Link>
              {s.emailAlerts && <Mail className="h-4 w-4 text-zinc-500" aria-label="Email alerts on" />}
              <button
                type="button"
                onClick={() => api.stations.unfollow(s.slug).then(load).catch(() => {})}
                className="h-9 shrink-0 rounded-lg border border-zinc-700 px-3 text-xs font-semibold text-zinc-300 hover:bg-zinc-800"
              >
                Unfollow
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
