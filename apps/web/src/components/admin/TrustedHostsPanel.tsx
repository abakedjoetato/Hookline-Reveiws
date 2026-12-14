"use client";

import * as React from "react";
import type { AdminHostSummary, HostTrustOverride } from "@platform/types";
import { Check, Crown, Loader2, Search, X } from "lucide-react";
import { api } from "@/lib/api";
import { StarsDisplay, TopHostPlaque } from "@/components/badges/Badges";
import { TOP_HOST_PERKS } from "./UserRecognition";

const OPTIONS: { value: HostTrustOverride; label: string; hint: string }[] = [
  { value: "AUTO", label: "Automatic", hint: "Trusted when they meet the requirements" },
  { value: "ALWAYS", label: "Always trusted", hint: "Permanent; ignores every requirement" },
  { value: "NEVER", label: "Never trusted", hint: "Permanent; even if they qualify" },
];

function Req({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <span className={`inline-flex items-center gap-1 text-[11px] ${ok ? "text-emerald-300" : "text-zinc-500"}`}>
      {ok ? <Check className="h-3 w-3" /> : <X className="h-3 w-3" />}
      {children}
    </span>
  );
}

/**
 * Admin: every host's Trusted ("Top Host") status and progress (3 months,
 * 1,000 songs played, 3.5+ stars), with a permanent override.
 */
export function TrustedHostsPanel() {
  const [hosts, setHosts] = React.useState<AdminHostSummary[] | null>(null);
  const [query, setQuery] = React.useState("");
  const [saving, setSaving] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(() => {
    api.admin
      .getHosts({ search: query || undefined, limit: 100 })
      // Only people with a host profile have a Trusted status
      .then((r) => setHosts(r.items.filter((h) => h.trust)))
      .catch((e: any) => setError(e?.message || "Couldn't load hosts"));
  }, [query]);
  React.useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const setTrust = async (h: AdminHostSummary, override: HostTrustOverride) => {
    setSaving(h.id);
    setError(null);
    try {
      const r = await api.admin.setHostTrust(h.id, override);
      setHosts((list) => list?.map((x) => (x.id === h.id ? { ...x, trust: r.trust ?? x.trust } : x)) ?? null);
    } catch (e: any) {
      setError(e?.message || "Couldn't save");
    } finally {
      setSaving(null);
    }
  };

  return (
    <section id="top-hosts" className="space-y-3 scroll-mt-24">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-bold text-zinc-100 flex items-center gap-2">
            <Crown className="h-5 w-5 text-amber-400" /> Top Hosts (Trusted)
          </h2>
          <p className="text-xs text-zinc-400 max-w-xl">{TOP_HOST_PERKS}</p>
          <p className="text-xs text-zinc-500 max-w-xl mt-1">
            Hosts earn it automatically after 3 months hosting, 1,000 songs played and a 3.5+ star average. Pick
            &quot;Always trusted&quot; to make someone a Top Host permanently, whatever their numbers, or &quot;Never
            trusted&quot; to keep it off. You can also do this from anyone&apos;s page in Users &amp; Artists.
          </p>
        </div>
        <label className="relative">
          <span className="sr-only">Search hosts</span>
          <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-zinc-500" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search hosts"
            className="h-9 w-56 pl-8 pr-3 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
          />
        </label>
      </div>
      {error && <p className="text-sm text-rose-400">{error}</p>}
      {hosts === null ? (
        <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
      ) : hosts.length === 0 ? (
        <p className="text-sm text-zinc-500">No hosts found.</p>
      ) : (
        <ul className="divide-y divide-zinc-800 rounded-xl border border-zinc-800 bg-zinc-900/40">
          {hosts.map((h) => {
            const t = h.trust!;
            return (
              <li key={h.id} className="flex items-center gap-4 p-3 flex-wrap">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-sm font-semibold text-zinc-100">{h.stationName || h.displayName}</span>
                    <span className="text-xs text-zinc-500">@{h.username}</span>
                    {t.trusted && <TopHostPlaque size="xs" />}
                    {t.source === "admin" && <span className="text-[10px] text-amber-300">set by admin</span>}
                  </div>
                  <div className="mt-1 flex items-center gap-3 flex-wrap">
                    <Req ok={t.monthsHosting >= 3}>{t.monthsHosting} months hosting</Req>
                    <Req ok={t.songsPlayed >= 1000}>{t.songsPlayed.toLocaleString()} songs played</Req>
                    <Req ok={t.rating.count === 0 || (t.rating.average ?? 0) >= 3.5}>
                      <StarsDisplay rating={t.rating} size="xs" />
                    </Req>
                  </div>
                </div>
                <label className="flex items-center gap-2">
                  <span className="sr-only">Trusted setting for {h.stationName || h.displayName}</span>
                  <select
                    value={t.override}
                    disabled={saving === h.id}
                    onChange={(e) => setTrust(h, e.target.value as HostTrustOverride)}
                    className="h-9 px-2 rounded-lg bg-zinc-950 border border-zinc-800 text-xs text-zinc-100 focus:outline-none focus:border-amber-400"
                  >
                    {OPTIONS.map((o) => (
                      <option key={o.value} value={o.value} title={o.hint}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                  {saving === h.id && <Loader2 className="h-4 w-4 animate-spin text-zinc-500" />}
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
