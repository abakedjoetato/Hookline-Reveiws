"use client";

import * as React from "react";
import type { AdminHostSummary } from "@platform/types";
import { Loader2, Radio, Search } from "lucide-react";
import { api } from "@/lib/api";

/**
 * Admin: who may stream audio on TheQueue (instead of TikTok/Twitch). Every
 * host can by default; turn a host off here to block them.
 */
export function OnSiteStreamingHostsPanel() {
  const [hosts, setHosts] = React.useState<AdminHostSummary[] | null>(null);
  const [query, setQuery] = React.useState("");
  const [onlyBlocked, setOnlyBlocked] = React.useState(false);
  const [saving, setSaving] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const load = React.useCallback(() => {
    api.admin
      .getHosts({ search: query || undefined, limit: 100 })
      // Only people with a host profile can have it
      .then((r) => setHosts(r.items.filter((h) => h.trust)))
      .catch((e: any) => setError(e?.message || "Couldn't load hosts"));
  }, [query]);
  React.useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  const toggle = async (h: AdminHostSummary) => {
    const blocked = !h.onSiteStreamingBlocked;
    setSaving(h.id);
    setError(null);
    try {
      const r = await api.admin.setHostOnSiteStreaming(h.id, blocked);
      setHosts(
        (list) =>
          list?.map((x) => (x.id === h.id ? { ...x, onSiteStreamingBlocked: r.onSiteStreamingBlocked } : x)) ?? null,
      );
    } catch (e: any) {
      setError(e?.message || "Couldn't save");
    } finally {
      setSaving(null);
    }
  };

  const shown = hosts?.filter((h) => !onlyBlocked || h.onSiteStreamingBlocked) ?? null;
  const blockedCount = hosts?.filter((h) => h.onSiteStreamingBlocked).length ?? 0;

  return (
    <section id="on-site-streaming" className="space-y-3 scroll-mt-24">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-bold text-zinc-100 flex items-center gap-2">
            <Radio className="h-5 w-5 text-rose-400" /> Streaming on TheQueue
          </h2>
          <p className="text-xs text-zinc-400 max-w-xl">
            Hosts can stream their live&apos;s audio (their mic and the songs) right on their station page instead of
            TikTok or Twitch, after agreeing to the streaming terms (no hate speech). Every host can by default. Turn a
            host off to block them; it stops any stream within seconds of them reconnecting.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs text-zinc-400">
            <input
              type="checkbox"
              checked={onlyBlocked}
              onChange={(e) => setOnlyBlocked(e.target.checked)}
              className="accent-rose-500"
            />
            Only blocked hosts ({blockedCount})
          </label>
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
      </div>
      {error && <p className="text-sm text-rose-400">{error}</p>}
      {shown === null ? (
        <Loader2 className="h-5 w-5 animate-spin text-zinc-500" />
      ) : shown.length === 0 ? (
        <p className="text-sm text-zinc-500">{onlyBlocked ? "No host is blocked." : "No hosts found."}</p>
      ) : (
        <ul className="divide-y divide-zinc-800 rounded-xl border glass">
          {shown.map((h) => {
            const on = !h.onSiteStreamingBlocked;
            return (
              <li key={h.id} className="flex items-center gap-4 p-3">
                <div className="min-w-0 flex-1 flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-zinc-100">{h.stationName || h.displayName}</span>
                  <span className="text-xs text-zinc-500">@{h.username}</span>
                </div>
                {saving === h.id && <Loader2 className="h-4 w-4 animate-spin text-zinc-500" />}
                <span className={`text-xs font-semibold ${on ? "text-emerald-300" : "text-rose-300"}`}>
                  {on ? "Allowed" : "Blocked"}
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={`Streaming on TheQueue for ${h.stationName || h.displayName}`}
                  disabled={saving === h.id}
                  onClick={() => toggle(h)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                    on ? "bg-emerald-500" : "bg-zinc-700"
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${on ? "translate-x-5" : "translate-x-0.5"}`}
                  />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
