"use client";

import React from "react";
import { Music, Loader2, Pause, Play } from "lucide-react";
import type { AdminAiMusicStatus } from "@platform/types";
import { api } from "@/lib/api";

const FLAG_LABELS: Record<keyof AdminAiMusicStatus["flags"], string> = {
  HUMAN: "Human",
  AI_GENERATED: "AI Generated",
  AI_VOCAL: "AI Vocal",
  AI_INSTRUMENTAL: "AI Instrumental",
};

const number = (n: number) => n.toLocaleString();

/** Owner only: AI music check progress, what the rest would cost, and the older-songs switch */
export function AiMusicCard() {
  const [status, setStatus] = React.useState<AdminAiMusicStatus | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    api.admin
      .getAiMusicStatus()
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  const toggle = async () => {
    if (!status) return;
    setSaving(true);
    setError(null);
    try {
      setStatus(await api.admin.setAiMusicBackCheck(!status.backCheckOn));
    } catch (e) {
      setError((e as { message?: string })?.message || "That didn't save. Try again.");
    } finally {
      setSaving(false);
    }
  };

  if (!status) return null;
  const toCheck = status.waitingSongs - status.waitingReused;
  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/80 p-5 space-y-4" aria-label="AI music checks">
      <div className="flex flex-wrap items-center gap-3">
        <div className="h-10 w-10 rounded-xl bg-zinc-800 flex items-center justify-center text-violet-300">
          <Music className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-bold text-zinc-100">AI music checks</h3>
          <p className="text-xs text-zinc-400">
            New uploads are checked automatically. Only hosts see the flags, and only when they turn them on.
          </p>
        </div>
        <button
          type="button"
          onClick={toggle}
          disabled={saving}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-semibold text-zinc-100 hover:bg-zinc-700 disabled:opacity-50"
        >
          {saving ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : status.backCheckOn ? (
            <Pause className="h-3.5 w-3.5" />
          ) : (
            <Play className="h-3.5 w-3.5" />
          )}
          {status.backCheckOn ? "Pause checking older songs" : "Check older songs"}
        </button>
      </div>

      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
        <div>
          <dt className="text-zinc-500">Checked</dt>
          <dd className="text-base font-bold text-zinc-100">
            {number(status.checkedSongs)} <span className="text-xs font-normal text-zinc-500">of {number(status.totalSongs)}</span>
          </dd>
        </div>
        <div>
          <dt className="text-zinc-500">Waiting</dt>
          <dd className="text-base font-bold text-zinc-100">{number(status.waitingSongs)}</dd>
        </div>
        <div>
          <dt className="text-zinc-500">Length waiting</dt>
          <dd className="text-base font-bold text-zinc-100">{status.waitingHours.toFixed(1)} h</dd>
        </div>
        <div>
          <dt className="text-zinc-500">Credits to check them</dt>
          <dd className="text-base font-bold text-zinc-100">about {status.estimatedCredits.toLocaleString(undefined, { maximumFractionDigits: 1 })}</dd>
        </div>
      </dl>

      <p className="text-xs text-zinc-400">
        {status.backCheckOn
          ? `Checking older songs one at a time in the background. ${number(toCheck)} need Modulate`
          : `Older songs aren't being checked. ${number(toCheck)} would need Modulate`}
        {status.waitingReused > 0 ? `, and ${number(status.waitingReused)} reuse an earlier result for free` : ""}.
        {status.failedSongs > 0 ? ` ${number(status.failedSongs)} couldn't be checked.` : ""} Modulate charges 7 credits per hour of audio.
        Checks only run once MODULATE_API_KEY is set on the worker service.
      </p>

      <p className="text-xs text-zinc-500">
        {(Object.keys(FLAG_LABELS) as (keyof typeof FLAG_LABELS)[])
          .map((k) => `${FLAG_LABELS[k]}: ${number(status.flags[k])}`)
          .join(" · ")}
        {status.lastCheckedAt ? ` · Last check ${new Date(status.lastCheckedAt).toLocaleString()}` : ""}
      </p>
      {error && <p className="text-xs text-rose-300">{error}</p>}
    </section>
  );
}
