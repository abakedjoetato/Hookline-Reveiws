"use client";

import * as React from "react";
import Link from "next/link";
import { Check, Crown, Loader2, Plus, X } from "lucide-react";
import type { AdminUserRecognition, HostTrustOverride } from "@platform/types";
import { api } from "@/lib/api";
import { BadgeIcon, TopHostPlaque } from "@/components/badges/Badges";

export const TOP_HOST_PERKS =
  "Top Hosts are listed first in the LIVE menu and on the Live Stations page, with a gold outline around their picture and a Top Host plaque.";

const TRUST_OPTIONS: { value: HostTrustOverride; label: string; hint: string }[] = [
  { value: "AUTO", label: "Automatic", hint: "Top Host once they've hosted 3+ months, played 1,000+ songs and kept 3.5+ stars" },
  { value: "ALWAYS", label: "Always Top Host", hint: "Permanent; ignores every requirement" },
  { value: "NEVER", label: "Never Top Host", hint: "Permanent; even if they qualify" },
];

/** Admin: give someone Top Host and badges from their account page */
export function UserRecognition({ userId, username }: { userId: string; username: string }) {
  const [data, setData] = React.useState<AdminUserRecognition | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(() => {
    api.admin.getUserRecognition(userId).then(setData).catch((e: any) => setError(e?.message || "Couldn't load badges"));
  }, [userId]);
  React.useEffect(load, [load]);

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      load();
    } catch (e: any) {
      setError(e?.message || "That didn't work");
    } finally {
      setBusy(null);
    }
  };

  if (!data) return error ? <p className="text-sm text-rose-400">{error}</p> : <Loader2 className="h-4 w-4 animate-spin text-zinc-500" />;
  const trust = data.trust;

  return (
    <div className="space-y-5">
      <section className="space-y-2" aria-labelledby="top-host-heading">
        <h3 id="top-host-heading" className="text-xs font-bold uppercase tracking-wider text-zinc-400 flex items-center gap-1.5">
          <Crown className="h-3.5 w-3.5 text-amber-400" /> Top Host (Trusted)
        </h3>
        {!data.hostProfileId || !trust ? (
          <p className="text-sm text-zinc-500">Only hosts can be Top Hosts. This person doesn&apos;t host.</p>
        ) : (
          <>
            <p className="text-xs text-zinc-400 leading-relaxed">{TOP_HOST_PERKS}</p>
            <div className="flex items-center gap-2 text-sm">
              {trust.trusted ? (
                <>
                  <TopHostPlaque /> <span className="text-zinc-300">is a Top Host{trust.source === "admin" ? " (set by an admin)" : ""}</span>
                </>
              ) : (
                <span className="text-zinc-400">Not a Top Host right now</span>
              )}
            </div>
            <div className="grid gap-1.5" role="radiogroup" aria-label="Top Host setting">
              {TRUST_OPTIONS.map((o) => (
                <button
                  key={o.value}
                  type="button"
                  role="radio"
                  aria-checked={trust.override === o.value}
                  disabled={busy !== null}
                  onClick={() => run(`trust-${o.value}`, () => api.admin.setHostTrust(data.hostProfileId!, o.value))}
                  className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-left disabled:opacity-60 ${
                    trust.override === o.value ? "border-amber-500/70 bg-amber-500/10" : "border-zinc-800 hover:bg-zinc-900"
                  }`}
                >
                  <span className={`mt-0.5 h-3.5 w-3.5 shrink-0 rounded-full border ${trust.override === o.value ? "border-amber-400 bg-amber-400" : "border-zinc-600"}`} />
                  <span>
                    <span className="block text-sm font-semibold text-zinc-100">{o.label}</span>
                    <span className="block text-[11px] text-zinc-500">{o.hint}</span>
                  </span>
                  {busy === `trust-${o.value}` && <Loader2 className="ml-auto h-4 w-4 animate-spin text-zinc-400" />}
                </button>
              ))}
            </div>
          </>
        )}
      </section>

      <section className="space-y-2" aria-labelledby="badges-heading">
        <div className="flex items-center justify-between gap-2">
          <h3 id="badges-heading" className="text-xs font-bold uppercase tracking-wider text-zinc-400">
            Badges you give by hand
          </h3>
          <Link href="/admin/badges" className="text-[11px] font-semibold text-violet-300 hover:text-violet-200">
            Create or edit badges
          </Link>
        </div>
        <p className="text-[11px] text-zinc-500">Earned badges (songs played, time on TheQueue and so on) come automatically.</p>
        {data.badges.length === 0 ? (
          <p className="text-sm text-zinc-500">
            No custom badges yet. <Link href="/admin/badges" className="text-violet-300 hover:underline">Create one</Link> to give it out.
          </p>
        ) : (
          <ul className="divide-y divide-zinc-800 rounded-lg border border-zinc-800">
            {data.badges.map((b) => (
              <li key={b.id} className="flex items-center gap-3 px-3 py-2">
                <BadgeIcon badge={{ id: b.id, category: "custom", label: b.name, description: b.description, tier: 3, imageUrl: b.imageUrl }} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-zinc-100">{b.name}</span>
                  <span className="block truncate text-[11px] text-zinc-500">{b.note || b.description}</span>
                </span>
                {b.awarded ? (
                  <span className="inline-flex items-center gap-1">
                    <span className="inline-flex items-center gap-1 h-8 px-1.5 text-xs font-semibold text-emerald-300">
                      <Check className="h-3.5 w-3.5" /> Has it
                    </span>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => run(`b-${b.id}`, () => api.admin.revokeBadge(b.id, userId))}
                      aria-label={`Take back ${b.name}`}
                      className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-zinc-700 text-xs font-semibold text-zinc-300 hover:text-rose-300 hover:border-rose-500/50 hover:bg-rose-500/10"
                    >
                      {busy === `b-${b.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <X className="h-3.5 w-3.5" />} Take back
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={busy !== null}
                    onClick={() => run(`b-${b.id}`, () => api.admin.awardBadge(b.id, username))}
                    className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-amber-500/50 text-xs font-semibold text-amber-200 hover:bg-amber-500/10"
                  >
                    {busy === `b-${b.id}` ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />} Give
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
        {error && <p className="text-xs text-rose-400">{error}</p>}
      </section>
    </div>
  );
}
