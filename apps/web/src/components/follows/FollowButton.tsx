"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Bell, BellRing, Check, Loader2, Mail } from "lucide-react";
import type { FollowStatus } from "@platform/types";
import { api } from "@/lib/api";
import { useAuth } from "@/providers/AuthProvider";

/**
 * Follow a host: you get a notification when they go live and before
 * scheduled lives. Optional email when they go live.
 */
export function FollowButton({ hostname, hostName, isOwnStation }: { hostname: string; hostName: string; isOwnStation?: boolean }) {
  const router = useRouter();
  const { user } = useAuth();
  const [status, setStatus] = React.useState<FollowStatus | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    api.stations.getFollow(hostname).then(setStatus).catch(() => {});
  }, [hostname, user?.id]);

  const run = async (fn: () => Promise<FollowStatus>) => {
    setBusy(true);
    setError(null);
    try {
      setStatus(await fn());
    } catch (e: any) {
      setError(e?.message || "That didn't work");
    } finally {
      setBusy(false);
    }
  };

  const count = status?.followerCount ?? 0;
  const countLabel = `${count.toLocaleString()} ${count === 1 ? "follower" : "followers"}`;

  if (isOwnStation) {
    return <p className="text-xs text-zinc-500">{countLabel}</p>;
  }

  const following = Boolean(status?.following);
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-3 flex-wrap">
        <button
          type="button"
          disabled={busy}
          aria-pressed={following}
          onClick={() => {
            if (!user) {
              router.push(`/login?redirect=/${hostname}`);
              return;
            }
            run(() => (following ? api.stations.unfollow(hostname) : api.stations.follow(hostname)));
          }}
          className={`inline-flex items-center gap-1.5 h-9 px-4 rounded-full text-sm font-bold transition-colors disabled:opacity-60 ${
            following
              ? "border border-violet-500/50 bg-violet-500/15 text-violet-200 hover:bg-violet-500/25"
              : "bg-violet-600 text-white hover:bg-violet-500"
          }`}
        >
          {busy ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : following ? (
            <Check className="h-4 w-4" />
          ) : (
            <Bell className="h-4 w-4" />
          )}
          {following ? "Following" : "Follow"}
        </button>
        <span className="text-xs text-zinc-400">{countLabel}</span>
      </div>
      {following && (
        <label className="flex items-center gap-2 text-xs text-zinc-300 cursor-pointer">
          <input
            type="checkbox"
            checked={Boolean(status?.emailAlerts)}
            disabled={busy}
            onChange={(e) => run(() => api.stations.follow(hostname, e.target.checked))}
            className="h-4 w-4 rounded border-zinc-600 bg-zinc-900 accent-violet-500"
          />
          <Mail className="h-3.5 w-3.5 text-zinc-500" aria-hidden />
          Also email me when {hostName} goes live
        </label>
      )}
      {following && !status?.emailAlerts && (
        <p className="flex items-center gap-1.5 text-[11px] text-zinc-500">
          <BellRing className="h-3 w-3" aria-hidden /> You&apos;ll see an alert in the bell when they go live.
        </p>
      )}
      {error && <p className="text-xs text-rose-400">{error}</p>}
    </div>
  );
}
