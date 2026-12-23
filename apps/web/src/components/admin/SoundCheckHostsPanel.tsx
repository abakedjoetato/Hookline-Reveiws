"use client";

import * as React from "react";
import type { AdminHostSummary } from "@platform/types";
import { AudioWaveform, Loader2, Search } from "lucide-react";
import { api } from "@/lib/api";

/**
 * Admin: who has sound check (beta). With it on, songs waiting in that host's
 * lives are scanned for audible defects (clicks, vocal shimmer, metallic
 * rings, clipping, dropouts); Heavy ones are marked on the host's player with
 * a note saying why, and the host sees each song's stats. Only admins can
 * give it, for now.
 */
export function SoundCheckHostsPanel() {
  const [hosts, setHosts] = React.useState<AdminHostSummary[] | null>(null);
  const [query, setQuery] = React.useState("");
  const [onlyOn, setOnlyOn] = React.useState(false);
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
    const enabled = !h.soundCheckEnabled;
    setSaving(h.id);
    setError(null);
    try {
      const r = await api.admin.setHostSoundCheck(h.id, enabled);
      setHosts(
        (list) => list?.map((x) => (x.id === h.id ? { ...x, soundCheckEnabled: r.soundCheckEnabled } : x)) ?? null,
      );
    } catch (e: any) {
      setError(e?.message || "Couldn't save");
    } finally {
      setSaving(null);
    }
  };

  const shown = hosts?.filter((h) => !onlyOn || h.soundCheckEnabled) ?? null;
  const onCount = hosts?.filter((h) => h.soundCheckEnabled).length ?? 0;

  return (
    <section id="sound-check" className="space-y-3 scroll-mt-24">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-bold text-zinc-100 flex items-center gap-2">
            <AudioWaveform className="h-5 w-5 text-rose-400" /> Sound check{" "}
            <span className="text-xs font-semibold text-rose-300 border border-rose-500/40 rounded px-1">beta</span>
          </h2>
          <p className="text-xs text-zinc-400 max-w-xl">
            Scans the songs waiting in a host&apos;s lives for defects a listener can actually hear: clicks, AI vocal
            shimmer, metallic rings, clipping and dropouts. Heavy ones are marked on the host&apos;s player with a note
            saying why, and each song shows its stats. Only the host sees it. It&apos;s automatic and not perfect, so it
            can miss defects or mark ones that aren&apos;t there. Turn it on per host below.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-1.5 text-xs text-zinc-400">
            <input
              type="checkbox"
              checked={onlyOn}
              onChange={(e) => setOnlyOn(e.target.checked)}
              className="accent-rose-500"
            />
            Only hosts with it on ({onCount})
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
        <p className="text-sm text-zinc-500">{onlyOn ? "No host has sound check yet." : "No hosts found."}</p>
      ) : (
        <ul className="divide-y divide-zinc-800 rounded-xl border glass">
          {shown.map((h) => {
            const on = Boolean(h.soundCheckEnabled);
            return (
              <li key={h.id} className="flex items-center gap-4 p-3">
                <div className="min-w-0 flex-1 flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-semibold text-zinc-100">{h.stationName || h.displayName}</span>
                  <span className="text-xs text-zinc-500">@{h.username}</span>
                </div>
                {saving === h.id && <Loader2 className="h-4 w-4 animate-spin text-zinc-500" />}
                <button
                  type="button"
                  role="switch"
                  aria-checked={on}
                  aria-label={`Sound check for ${h.stationName || h.displayName}`}
                  disabled={saving === h.id}
                  onClick={() => toggle(h)}
                  className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                    on ? "bg-rose-500" : "bg-zinc-700"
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
