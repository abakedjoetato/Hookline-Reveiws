"use client";

import * as React from "react";
import { Check, Copy, Download, KeyRound, Loader2, Trash2 } from "lucide-react";
import type { ControlKeySummary, NewControlKey } from "@platform/types";
import { api } from "@/lib/api";
import { useConfirm } from "@/providers/ConfirmProvider";
import { timeAgo } from "./useConsoleData";

/**
 * Keys for a Stream Deck (or another button box) to press Next, Played,
 * Skip and open or close submissions. Each key shows once, when it's made.
 */
export function ControlKeysPanel() {
  const [keys, setKeys] = React.useState<ControlKeySummary[] | null>(null);
  const [fresh, setFresh] = React.useState<NewControlKey | null>(null);
  const [copied, setCopied] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const ask = useConfirm();

  const load = React.useCallback(() => {
    api.host.controlKeys().then(setKeys).catch(() => setKeys([]));
  }, []);
  React.useEffect(load, [load]);

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      setFresh(await api.host.createControlKey("Stream Deck"));
      setCopied(false);
      load();
    } catch (err: any) {
      setError(err?.message || "Couldn't make a key");
    } finally {
      setBusy(false);
    }
  };

  const revoke = async (k: ControlKeySummary) => {
    const ok = await ask({
      title: `Remove the key ending ${k.lastFour}?`,
      body: "Any Stream Deck using it stops working until you give it a new key.",
      confirmLabel: "Remove key",
      danger: true,
    });
    if (!ok) return;
    await api.host.revokeControlKey(k.id).catch(() => {});
    if (fresh?.id === k.id) setFresh(null);
    load();
  };

  const copy = async () => {
    if (!fresh) return;
    try {
      await navigator.clipboard.writeText(fresh.key);
      setCopied(true);
    } catch {
      /* the key is still on screen to copy by hand */
    }
  };

  return (
    <section className="space-y-3 rounded-xl border border-zinc-800 p-4" aria-labelledby="control-keys">
      <div>
        <h3 id="control-keys" className="flex items-center gap-2 text-sm font-bold text-zinc-100">
          <KeyRound className="h-4 w-4 text-violet-300" /> Stream Deck buttons
        </h3>
        <p className="text-[11px] text-zinc-400">
          A key lets TheQueue's Stream Deck plugin press Next, Played, Send to History, and open or close submissions and the free
          line for you. Paste it into the plugin's settings. Keep it private: anyone with it can press those buttons.
        </p>
      </div>
      <div className="space-y-2 rounded-lg border border-zinc-800 bg-zinc-900/40 p-3">
        <a
          href="/downloads/TheQueue.streamDeckPlugin"
          download="TheQueue.streamDeckPlugin"
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-semibold text-white"
        >
          <Download className="h-3.5 w-3.5" /> Download the Stream Deck plugin
        </a>
        <ol className="list-decimal space-y-0.5 pl-4 text-[11px] text-zinc-400">
          <li>Open the downloaded file on the computer with your Stream Deck. The Stream Deck app installs it.</li>
          <li>Make a key below and copy it.</li>
          <li>Drag a TheQueue button onto a key and paste your key into its Control key box.</li>
        </ol>
        <p className="text-[11px] text-zinc-500">No Elgato account needed.</p>
      </div>
      {fresh && (
        <div className="space-y-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3">
          <p className="text-xs font-semibold text-amber-200">Copy this key now. It won't be shown again.</p>
          <div className="flex items-center gap-2">
            <code className="min-w-0 flex-1 truncate rounded bg-zinc-950 px-2 py-1.5 text-xs text-zinc-100">{fresh.key}</code>
            <button
              type="button"
              onClick={copy}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-lg border border-zinc-700 text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      )}
      {keys && keys.length > 0 && (
        <ul className="divide-y divide-zinc-800 rounded-lg border border-zinc-800">
          {keys.map((k) => (
            <li key={k.id} className="flex items-center gap-3 px-3 py-2">
              <span className="min-w-0 flex-1 text-xs text-zinc-200">
                {k.label} · ends {k.lastFour}
                <span className="block text-[11px] text-zinc-400">
                  {k.lastUsedAt ? `Last used ${timeAgo(k.lastUsedAt)}` : "Not used yet"}
                </span>
              </span>
              <button
                type="button"
                onClick={() => revoke(k)}
                aria-label={`Remove the key ending ${k.lastFour}`}
                className="h-8 w-8 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:bg-rose-500/10 hover:text-rose-300"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <button
        type="button"
        onClick={create}
        disabled={busy}
        className="inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-violet-500/60 text-xs font-semibold text-violet-200 hover:bg-violet-500/10 disabled:opacity-50"
      >
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        Make a key
      </button>
      {error && <p className="text-xs text-rose-400">{error}</p>}
    </section>
  );
}
