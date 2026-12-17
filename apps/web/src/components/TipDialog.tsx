"use client";

import * as React from "react";
import Link from "next/link";
import { Heart, Loader2, X, Lock } from "lucide-react";
import { MIN_TIP_CENTS, MAX_TIP_CENTS } from "@platform/validation";
import { api } from "@/lib/api";
import { useAuth } from "@/providers/AuthProvider";
import { goToCheckout } from "@/lib/checkout";

const PRESETS = [300, 500, 1000, 2000];
const MAX_NOTE = 200;

interface TipDialogProps {
  open: boolean;
  onClose: () => void;
  hostname: string;
  stationName: string;
  hostName: string;
}

/**
 * Tip the host: pick an amount, add an optional note, then pay on Stripe's
 * checkout page. Works whether or not the host is live, and without signing
 * in. The host sees the tipper's name when they're signed in, else "A Fan".
 */
export function TipDialog({ open, onClose, hostname, stationName, hostName }: TipDialogProps) {
  const { user } = useAuth();
  const [amountCents, setAmountCents] = React.useState(500);
  const [custom, setCustom] = React.useState("");
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const dialogRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    if (!open) return;
    setError(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    document.addEventListener("keydown", onKey);
    dialogRef.current?.querySelector<HTMLElement>("button[data-preset]")?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [open, busy, onClose]);

  if (!open) return null;

  const customCents = custom.trim() ? Math.round(Number(custom) * 100) : null;
  const amount = customCents ?? amountCents;
  const valid = Number.isFinite(amount) && amount >= MIN_TIP_CENTS && amount <= MAX_TIP_CENTS;
  const shownAs = user?.displayName || user?.username || "A Fan";

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    setError(null);
    try {
      const { checkoutUrl } = await api.tips.create(hostname, {
        amountCents: amount,
        message: note.trim() || undefined,
      });
      goToCheckout(checkoutUrl);
    } catch (err: any) {
      setError(err?.message || "Couldn't start the tip. Try again.");
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4" role="presentation">
      <button
        type="button"
        aria-label="Close"
        className="absolute inset-0 bg-black/70 backdrop-blur-sm"
        onClick={() => !busy && onClose()}
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tip-title"
        className="qt-sheet relative w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-zinc-800 bg-zinc-950 p-5 sm:p-6 shadow-2xl"
      >
        <button
          type="button"
          onClick={onClose}
          disabled={busy}
          className="absolute right-3 top-3 h-9 w-9 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
          aria-label="Close"
        >
          <X className="h-4 w-4" />
        </button>

        <div className="flex items-center gap-3">
          <span className="h-11 w-11 shrink-0 rounded-full bg-rose-500/15 text-rose-400 flex items-center justify-center">
            <Heart className="h-5 w-5 fill-current" />
          </span>
          <div className="min-w-0">
            <h2 id="tip-title" className="text-lg font-black text-zinc-50 leading-tight">
              Tip {hostName}
            </h2>
            <p className="text-xs text-zinc-400 truncate">Goes to {stationName}. Separate from submitting a song.</p>
          </div>
        </div>

        <form onSubmit={submit} className="mt-5 space-y-4">
          <fieldset>
            <legend className="text-xs font-semibold text-zinc-300 mb-2">Amount (USD)</legend>
            <div className="grid grid-cols-4 gap-2">
              {PRESETS.map((c) => {
                const active = !custom.trim() && amountCents === c;
                return (
                  <button
                    key={c}
                    type="button"
                    data-preset
                    aria-pressed={active}
                    onClick={() => {
                      setAmountCents(c);
                      setCustom("");
                    }}
                    className={`h-11 rounded-lg border text-sm font-bold transition-colors ${
                      active
                        ? "border-rose-500 bg-rose-500/15 text-rose-200"
                        : "border-zinc-800 bg-zinc-900 text-zinc-200 hover:border-zinc-600"
                    }`}
                  >
                    ${c / 100}
                  </button>
                );
              })}
            </div>
            <label className="mt-2 relative block">
              <span className="sr-only">Other amount</span>
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-zinc-500">$</span>
              <input
                inputMode="decimal"
                value={custom}
                onChange={(e) => setCustom(e.target.value.replace(/[^0-9.]/g, ""))}
                placeholder={`Other amount (${MIN_TIP_CENTS / 100}–${MAX_TIP_CENTS / 100})`}
                className="w-full h-11 pl-7 pr-3 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-rose-500"
              />
            </label>
            {custom.trim() && !valid && (
              <p className="mt-1.5 text-xs text-amber-400">
                Tips are ${MIN_TIP_CENTS / 100} to ${MAX_TIP_CENTS / 100}.
              </p>
            )}
          </fieldset>

          <div>
            <label htmlFor="tip-note" className="text-xs font-semibold text-zinc-300">
              Note to {hostName} <span className="font-normal text-zinc-500">(optional)</span>
            </label>
            <textarea
              id="tip-note"
              value={note}
              maxLength={MAX_NOTE}
              rows={3}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Love the stream! Keep it up."
              className="mt-1.5 w-full rounded-lg bg-zinc-900 border border-zinc-800 p-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-rose-500 resize-none"
            />
            <p className="text-right text-[11px] text-zinc-500 tabular-nums">
              {note.length}/{MAX_NOTE}
            </p>
          </div>

          <p className="text-xs text-zinc-400">
            {hostName} will see this tip from <span className="font-semibold text-zinc-200">{shownAs}</span>.
            {!user && (
              <>
                {" "}
                <Link href={`/login?redirect=/${hostname}`} className="text-violet-400 hover:underline">
                  Sign in
                </Link>{" "}
                to show your name.
              </>
            )}
          </p>

          {error && (
            <p role="alert" className="text-sm text-rose-400">
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!valid || busy}
            className="w-full h-12 inline-flex items-center justify-center gap-2 rounded-xl bg-rose-500 text-white text-sm font-black hover:bg-rose-400 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Heart className="h-4 w-4 fill-current" />}
            {valid ? `Tip $${(amount / 100).toFixed(2)}` : "Tip"}
          </button>
          <p className="flex items-center justify-center gap-1.5 text-[11px] text-zinc-500">
            <Lock className="h-3 w-3" /> You'll pay on Stripe's secure checkout page.
          </p>
        </form>
      </div>
    </div>
  );
}
