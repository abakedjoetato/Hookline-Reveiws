"use client";

import * as React from "react";
import Link from "next/link";
import { REPORT_REASONS } from "@platform/types";
import type { ReportReason, ReportTargetType } from "@platform/types";
import { Flag, Loader2, X } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/providers/AuthProvider";

/**
 * Report a song or a host to TheQueue's admins. Signed-in only; one open
 * report per person per song or host (sending again updates it).
 */
export function ReportDialog({
  open,
  onClose,
  targetType,
  targetId,
  targetLabel,
}: {
  open: boolean;
  onClose: () => void;
  targetType: ReportTargetType;
  /** Queue entry id for a song; station slug or id for a host */
  targetId: string;
  /** e.g. "Kings and Queens by Havenwell" or "Emerald" */
  targetLabel: string;
}) {
  const { user } = useAuth();
  const [reason, setReason] = React.useState<ReportReason | null>(null);
  const [details, setDetails] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);

  React.useEffect(() => {
    if (!open) return;
    setReason(null);
    setDetails("");
    setError(null);
    setDone(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  const reasons = REPORT_REASONS[targetType];
  const needsDetails = reason === "OTHER" && details.trim().length < 5;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason || needsDetails) return;
    setBusy(true);
    setError(null);
    try {
      await api.reports.create({ targetType, targetId, reason, details: details.trim() || undefined });
      setDone(true);
    } catch (err: any) {
      setError(err?.message || "Couldn't send your report");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center sm:p-4" role="presentation">
      <button type="button" aria-label="Close" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="report-title"
        className="qt-sheet relative w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl border border-zinc-800 bg-zinc-950 p-5 shadow-2xl"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-3 top-3 h-9 w-9 inline-flex items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-800"
        >
          <X className="h-4 w-4" />
        </button>
        <h2 id="report-title" className="text-lg font-black text-zinc-50 flex items-center gap-2 pr-8">
          <Flag className="h-4 w-4 text-rose-400" /> Report {targetType === "SONG" ? "song" : "host"}
        </h2>
        <p className="mt-0.5 text-xs text-zinc-400 truncate">{targetLabel}</p>

        {!user ? (
          <p className="mt-4 text-sm text-zinc-300">
            <Link href="/login" className="text-violet-400 hover:underline">
              Sign in
            </Link>{" "}
            to send a report.
          </p>
        ) : done ? (
          <div className="mt-4 space-y-3">
            <p className="text-sm text-zinc-200">Thanks. Our team will look into it.</p>
            <button type="button" onClick={onClose} className="h-10 px-4 rounded-lg bg-zinc-800 text-sm font-semibold text-zinc-100 hover:bg-zinc-700">
              Close
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-4 space-y-4">
            <fieldset className="space-y-1.5">
              <legend className="text-xs font-semibold text-zinc-300 mb-1">What&apos;s wrong?</legend>
              {reasons.map((r) => (
                <label
                  key={r.code}
                  className={`flex items-center gap-2.5 rounded-lg border px-3 py-2.5 text-sm cursor-pointer ${
                    reason === r.code ? "border-rose-500/60 bg-rose-500/10 text-zinc-100" : "border-zinc-800 text-zinc-300 hover:border-zinc-700"
                  }`}
                >
                  <input
                    type="radio"
                    name="report-reason"
                    value={r.code}
                    checked={reason === r.code}
                    onChange={() => setReason(r.code)}
                    className="accent-rose-500"
                  />
                  {r.label}
                </label>
              ))}
            </fieldset>
            <div>
              <label htmlFor="report-details" className="text-xs font-semibold text-zinc-300">
                Details {reason === "OTHER" ? "" : <span className="font-normal text-zinc-500">(optional)</span>}
              </label>
              <textarea
                id="report-details"
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                maxLength={1000}
                rows={3}
                placeholder="Anything that helps us check, like a link to the original song."
                className="mt-1.5 w-full rounded-lg bg-zinc-900 border border-zinc-800 p-3 text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-rose-500 resize-none"
              />
            </div>
            {error && (
              <p role="alert" className="text-sm text-rose-400">
                {error}
              </p>
            )}
            <button
              type="submit"
              disabled={!reason || needsDetails || busy}
              className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-rose-600 text-white text-sm font-bold hover:bg-rose-500 disabled:opacity-50"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />} Send report
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
