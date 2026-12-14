"use client";

import * as React from "react";
import { Check, Loader2 } from "lucide-react";
import type { HostStationDetail, StationPriorityTier } from "@platform/types";
import { api } from "@/lib/api";

/**
 * Most songs allowed to wait at once, for the free line and each priority
 * tier. A full line closes by itself and opens again as songs play.
 */
export function QueueCapsEditor({ station, onSaved }: { station: HostStationDetail; onSaved: (s: HostStationDetail) => void }) {
  const caps = station.hostSettings?.queueCaps ?? { freeLine: null, tiers: {} };
  const [tiers, setTiers] = React.useState<StationPriorityTier[] | null>(null);
  const [free, setFree] = React.useState<string>(caps.freeLine ? String(caps.freeLine) : "");
  const [tierCaps, setTierCaps] = React.useState<Record<string, string>>(
    Object.fromEntries(Object.entries(caps.tiers).map(([k, v]) => [k, v ? String(v) : ""])),
  );
  const [state, setState] = React.useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    api.host
      .getPriorityTiers()
      .then((t) => setTiers((t || []).filter((x) => x.isActive)))
      .catch(() => setTiers([]));
  }, []);

  const num = (v: string) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) && n > 0 ? Math.min(n, 500) : null;
  };

  const save = async () => {
    setState("saving");
    setError(null);
    try {
      const updated = await api.host.updateStation({
        queueCaps: {
          freeLine: num(free),
          tiers: Object.fromEntries((tiers ?? []).map((t) => [t.id, num(tierCaps[t.id] ?? "")])),
        },
      });
      onSaved(updated);
      setState("saved");
    } catch (e: any) {
      setError(e?.message || "Couldn't save");
      setState("idle");
    }
  };

  const row = ({ label, value, onChange, id }: { label: string; value: string; onChange: (v: string) => void; id: string }) => (
    <div key={id} className="flex items-center justify-between gap-3 py-2">
      <label htmlFor={id} className="text-sm text-zinc-200">
        {label}
      </label>
      <div className="flex items-center gap-2">
        <input
          id={id}
          type="number"
          min={0}
          max={500}
          inputMode="numeric"
          placeholder="No cap"
          value={value}
          onChange={(e) => {
            setState("idle");
            onChange(e.target.value);
          }}
          className="h-9 w-24 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-right text-sm text-zinc-100 placeholder:text-zinc-600"
        />
        <span className="w-10 text-xs text-zinc-500">songs</span>
      </div>
    </div>
  );

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 space-y-2" aria-labelledby="queue-caps-heading">
      <div>
        <h3 id="queue-caps-heading" className="text-sm font-bold text-zinc-100">
          Queue caps
        </h3>
        <p className="text-xs text-zinc-500 leading-relaxed">
          The most songs that can wait at once in each line. When a line is full it closes by itself and opens again as
          songs play. Leave empty for no cap. Applies straight away.
        </p>
      </div>
      <div className="divide-y divide-zinc-800">
        {row({ id: "cap-free", label: "Free line", value: free, onChange: setFree })}
        {tiers === null ? (
          <Loader2 className="my-2 h-4 w-4 animate-spin text-zinc-500" />
        ) : (
          tiers.map((t) =>
            row({
              id: `cap-${t.id}`,
              label: `${t.name} tier`,
              value: tierCaps[t.id] ?? "",
              onChange: (v) => setTierCaps((c) => ({ ...c, [t.id]: v })),
            }),
          )
        )}
      </div>
      <div className="flex items-center gap-3 pt-1">
        <button
          type="button"
          onClick={save}
          disabled={state === "saving"}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-violet-600 text-xs font-bold text-white hover:bg-violet-500 disabled:opacity-50"
        >
          {state === "saving" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : state === "saved" ? <Check className="h-3.5 w-3.5" /> : null}
          {state === "saved" ? "Saved" : "Save caps"}
        </button>
        {error && <p className="text-xs text-rose-400">{error}</p>}
      </div>
    </section>
  );
}
