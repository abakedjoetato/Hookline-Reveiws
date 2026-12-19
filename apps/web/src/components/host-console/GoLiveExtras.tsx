"use client";

import * as React from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, Info, Loader2, Save, Trash2, Volume2 } from "lucide-react";
import type { ShowPreset, StationPriorityTier, StripeConnectStatusResponse } from "@platform/types";
import { api } from "@/lib/api";
import { useShared, SHARED_KEYS } from "@/lib/shared-data";

/** The Go Live choices a preset fills in */
export interface GoLiveChoices {
  liveTitle: string;
  streamUrl: string;
  submissionsOpen: boolean;
  freeLineOpen: boolean;
  paidSubmissionsOpen: boolean;
}

const MAX_PRESETS = 6;

/**
 * Saved Go Live setups ("Friday reviews", "Free line only"). Tapping one
 * fills the form; the host can save what's in the form as a new one.
 */
export function ShowPresetPicker({
  choices,
  onPick,
}: {
  choices: GoLiveChoices;
  onPick: (c: GoLiveChoices) => void;
}) {
  const [items, setItems] = React.useState<ShowPreset[] | null>(null);
  const [naming, setNaming] = React.useState(false);
  const [name, setName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [picked, setPicked] = React.useState<string | null>(null);

  React.useEffect(() => {
    api.host
      .getShowPresets()
      .then((r) => setItems(r.items))
      .catch(() => setItems([]));
  }, []);

  const save = async (next: ShowPreset[]) => {
    setBusy(true);
    setError(null);
    try {
      const r = await api.host.saveShowPresets(next);
      setItems(r.items);
      return true;
    } catch (err: any) {
      setError(err?.message || "Couldn't save presets");
      return false;
    } finally {
      setBusy(false);
    }
  };

  const addCurrent = async () => {
    const clean = name.trim();
    if (!clean || !items) return;
    const preset: ShowPreset = {
      id: `p${Date.now().toString(36)}`,
      name: clean.slice(0, 40),
      liveTitle: choices.liveTitle.trim(),
      streamUrl: choices.streamUrl.trim() || null,
      submissionsOpen: choices.submissionsOpen,
      freeLineOpen: choices.freeLineOpen,
      paidSubmissionsOpen: choices.paidSubmissionsOpen,
    };
    // Same name replaces the old one
    const rest = items.filter((p) => p.name.toLowerCase() !== clean.toLowerCase());
    if (await save([...rest, preset])) {
      setNaming(false);
      setName("");
      setPicked(preset.id);
    }
  };

  if (items === null) return null;
  const full = items.length >= MAX_PRESETS;

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-zinc-300">Presets</span>
        {!naming && (
          <button
            type="button"
            onClick={() => setNaming(true)}
            disabled={full || choices.liveTitle.trim().length < 3}
            title={full ? `You can save up to ${MAX_PRESETS} presets` : undefined}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-violet-300 hover:text-violet-200 disabled:opacity-40"
          >
            <Save className="h-3 w-3" /> Save these as a preset
          </button>
        )}
      </div>
      {items.length === 0 && !naming && (
        <p className="text-[11px] text-zinc-400">Save a setup you use often, then pick it here next time.</p>
      )}
      {items.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {items.map((p) => (
            <span
              key={p.id}
              className={`inline-flex items-center rounded-full border text-xs ${
                picked === p.id ? "border-violet-500 bg-violet-500/15 text-violet-100" : "border-zinc-700 text-zinc-300"
              }`}
            >
              <button
                type="button"
                onClick={() => {
                  setPicked(p.id);
                  onPick({
                    liveTitle: p.liveTitle,
                    streamUrl: p.streamUrl ?? "",
                    submissionsOpen: p.submissionsOpen,
                    freeLineOpen: p.freeLineOpen,
                    paidSubmissionsOpen: p.paidSubmissionsOpen,
                  });
                }}
                className="pl-3 pr-1.5 py-1 font-semibold"
              >
                {p.name}
              </button>
              <button
                type="button"
                aria-label={`Delete preset ${p.name}`}
                disabled={busy}
                onClick={() => save(items.filter((x) => x.id !== p.id))}
                className="pr-2 pl-0.5 py-1 text-zinc-500 hover:text-rose-300"
              >
                <Trash2 className="h-3 w-3" />
              </button>
            </span>
          ))}
        </div>
      )}
      {naming && (
        <div className="flex gap-2">
          <input
            autoFocus
            value={name}
            maxLength={40}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void addCurrent();
              }
            }}
            placeholder="Preset name, e.g. Friday reviews"
            className="flex-1 h-9 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-violet-500"
          />
          <button
            type="button"
            onClick={addCurrent}
            disabled={busy || !name.trim()}
            className="h-9 px-3 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-bold text-white disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : "Save"}
          </button>
          <button
            type="button"
            onClick={() => {
              setNaming(false);
              setName("");
            }}
            className="h-9 px-2 rounded-lg text-xs font-semibold text-zinc-400 hover:bg-zinc-800"
          >
            Cancel
          </button>
        </div>
      )}
      {error && <p className="text-[11px] text-rose-400">{error}</p>}
    </div>
  );
}

type CheckTone = "ok" | "warn" | "info";
interface Check {
  tone: CheckTone;
  text: string;
  link?: { href: string; label: string };
}

/** A short beep through the console's audio, so the host can hear it on stream */
function playTestSound() {
  const Ctx = window.AudioContext || (window as any).webkitAudioContext;
  if (!Ctx) return;
  const ctx = new Ctx();
  const gain = ctx.createGain();
  gain.gain.value = 0.15;
  gain.connect(ctx.destination);
  [660, 880].forEach((freq, i) => {
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.value = freq;
    osc.connect(gain);
    osc.start(ctx.currentTime + i * 0.35);
    osc.stop(ctx.currentTime + i * 0.35 + 0.3);
  });
  setTimeout(() => void ctx.close().catch(() => {}), 1200);
}

/** Things worth fixing before going live, worked out from the form and the station */
export function PreShowCheck({ choices }: { choices: GoLiveChoices }) {
  const stripeQ = useShared<StripeConnectStatusResponse>(SHARED_KEYS.stripeStatus, () => api.host.getStripeStatus(), {
    maxAgeMs: 60_000,
  });
  const tiersQ = useShared<StationPriorityTier[]>(SHARED_KEYS.priorityTiers, () => api.host.getPriorityTiers(), {
    maxAgeMs: 60_000,
  });
  // undefined while loading, null if it couldn't load
  const stripe = stripeQ.data ?? (stripeQ.loading ? undefined : null);
  const tiers = tiersQ.data ?? (tiersQ.loading ? undefined : null);

  const checks: Check[] = [];
  checks.push(
    choices.streamUrl.trim()
      ? { tone: "ok", text: "Your station page links to where viewers watch." }
      : { tone: "warn", text: "Add where viewers can watch, so your station page can link to your stream." },
  );
  if (!choices.submissionsOpen) {
    checks.push({ tone: "info", text: "Submissions start closed. You can open them from the console any time." });
  } else if (!choices.freeLineOpen && !choices.paidSubmissionsOpen) {
    checks.push({ tone: "warn", text: "Submissions are open but no line is. Turn on the free line or paid priority." });
  } else {
    checks.push({ tone: "ok", text: "Artists can send songs as soon as you're live." });
  }
  if (choices.paidSubmissionsOpen) {
    const activeTiers = tiers ? tiers.filter((t) => t.isActive).length : null;
    if (stripe && !stripe.chargesEnabled) {
      checks.push({
        tone: "warn",
        text: "Paid priority needs payments set up first, so artists can pay you.",
        link: { href: "/host/payments", label: "Set up payments" },
      });
    } else if (activeTiers === 0) {
      checks.push({ tone: "warn", text: "Paid priority has no active tiers yet. Add one in Station settings, under Tiers." });
    } else if (stripe && activeTiers) {
      checks.push({ tone: "ok", text: `Paid priority is ready with ${activeTiers} tier${activeTiers === 1 ? "" : "s"}.` });
    }
  }

  const look: Record<CheckTone, { icon: React.ElementType; cls: string }> = {
    ok: { icon: CheckCircle2, cls: "text-emerald-400" },
    warn: { icon: AlertTriangle, cls: "text-amber-400" },
    info: { icon: Info, cls: "text-sky-400" },
  };

  return (
    <div className="space-y-2">
      <span className="text-xs font-semibold text-zinc-300">Before you start</span>
      <ul className="space-y-1.5">
        {checks.map((c) => {
          const { icon: Icon, cls } = look[c.tone];
          return (
            <li key={c.text} className="flex gap-2 text-xs text-zinc-300">
              <Icon className={`h-3.5 w-3.5 mt-0.5 shrink-0 ${cls}`} />
              <span>
                {c.text}
                {c.link && (
                  <>
                    {" "}
                    <Link href={c.link.href} className="font-semibold text-violet-300 hover:text-violet-200 underline">
                      {c.link.label}
                    </Link>
                  </>
                )}
              </span>
            </li>
          );
        })}
        <li className="flex items-center gap-2 text-xs text-zinc-300">
          <Volume2 className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          <span className="flex-1">Check your stream picks up the console's sound.</span>
          <button
            type="button"
            onClick={playTestSound}
            className="h-7 px-2.5 rounded-md border border-zinc-700 text-[11px] font-semibold text-zinc-200 hover:bg-zinc-800"
          >
            Play test sound
          </button>
        </li>
      </ul>
    </div>
  );
}
