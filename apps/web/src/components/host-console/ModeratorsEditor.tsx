"use client";

import * as React from "react";
import { Loader2, ShieldCheck, UserPlus, X } from "lucide-react";
import type { StationModeratorSummary } from "@platform/types";
import { api } from "@/lib/api";

/** Host: people who help run the queue during lives */
export function ModeratorsEditor() {
  const [mods, setMods] = React.useState<StationModeratorSummary[] | null>(null);
  const [username, setUsername] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    api.host.getModerators().then(setMods).catch((e: any) => setError(e?.message || "Couldn't load moderators"));
  }, []);

  const run = async (fn: () => Promise<StationModeratorSummary[]>) => {
    setBusy(true);
    setError(null);
    try {
      setMods(await fn());
      return true;
    } catch (e: any) {
      setError(e?.message || "That didn't work");
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-bold text-zinc-100 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-400" /> Moderators
        </h3>
        <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
          People you trust to help run your queue while you&apos;re live. They can remove a song or move one up next from
          their own moderator page. They can&apos;t see your money, change settings or tiers, block anyone, or start or end
          your live.
        </p>
      </div>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (await run(() => api.host.addModerator(username.trim().replace(/^@/, "")))) setUsername("");
        }}
        className="flex gap-2"
      >
        <input
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="@username"
          aria-label="Username to add as moderator"
          required
          className="h-9 flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 text-sm text-zinc-100"
        />
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center gap-1.5 h-9 px-4 rounded-lg bg-violet-600 text-xs font-bold text-white hover:bg-violet-500 disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <UserPlus className="h-3.5 w-3.5" />} Add
        </button>
      </form>
      {error && <p className="text-xs text-rose-400">{error}</p>}
      {!mods ? (
        <Loader2 className="h-4 w-4 animate-spin text-zinc-500" />
      ) : mods.length === 0 ? (
        <p className="rounded-xl border border-dashed border-zinc-800 p-6 text-center text-sm text-zinc-500">No moderators yet.</p>
      ) : (
        <ul className="divide-y divide-zinc-800 rounded-xl border border-zinc-800" aria-label="Your moderators">
          {mods.map((m) => (
            <li key={m.userId} className="flex items-center justify-between gap-3 px-3 py-2">
              <span className="text-sm text-zinc-100">
                {m.displayName} <span className="text-zinc-500">@{m.username}</span>
              </span>
              <button
                type="button"
                onClick={() => run(() => api.host.removeModerator(m.userId))}
                className="inline-flex items-center gap-1 text-xs text-rose-300 hover:text-rose-200"
              >
                <X className="h-3.5 w-3.5" /> Remove
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
