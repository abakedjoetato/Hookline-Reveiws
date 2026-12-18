"use client";

import * as React from "react";
import { Dialog, Button, Badge } from "@platform/ui";
import { UpgradeOptions, UserSubmissionSummary } from "@platform/types";

type UpgradeOption = UpgradeOptions["options"][number];

function reasonText(reason: string): string {
  const map: Record<string, string> = {
    DIFFERENCE_TOO_SMALL: "The difference is under $0.50, too small to charge. Ask the host to move you.",
    TIER_DISABLED: "This tier is closed right now",
    USER_TIER_LIMIT_REACHED: "You've reached the limit for this tier",
    TOTAL_TIER_CAPACITY_REACHED: "This tier is full",
    SUBMISSIONS_DISABLED: "The host has paused submissions",
    BLOCKED_BY_HOST: "Not available for your account",
  };
  return map[reason] ?? reason.replace(/_/g, " ").toLowerCase();
}
import { Sparkles, Music, CheckCircle2, AlertCircle, CreditCard, Loader2, Info } from "lucide-react";
import { api } from "../lib/api";
import { goToCheckout } from "@/lib/checkout";
import { SaleTag } from "@/components/SkipSale";

interface UpgradeModalProps {
  isOpen: boolean;
  onClose: () => void;
  submission: UserSubmissionSummary | null;
  onUpgradeSuccess: () => void;
}

export const UpgradeModal: React.FC<UpgradeModalProps> = ({
  isOpen,
  onClose,
  submission,
  onUpgradeSuccess,
}) => {
  const [step, setStep] = React.useState<"SELECT_TIER" | "PAYMENT" | "SUCCESS">("SELECT_TIER");
  const [quote, setQuote] = React.useState<UpgradeOptions | null>(null);
  const [selected, setSelected] = React.useState<UpgradeOption | null>(null);

  const [isLoading, setIsLoading] = React.useState(true);
  const [isSubmitting, setIsSubmitting] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!isOpen || !submission) {
      setStep("SELECT_TIER");
      setSelected(null);
      setQuote(null);
      setError(null);
      return;
    }

    const fetchOptions = async () => {
      setIsLoading(true);
      setError(null);
      try {
        // The server prices each tier: full price from the free line, or
        // just the difference from the tier the song is already in
        const options = await api.submissions.getUpgradeOptions(submission.id);
        setQuote(options);
        setSelected(options.options.find((o) => o.available) ?? null);
      } catch (err: any) {
        setError(err?.message || "Couldn't load the tiers you can move to");
      } finally {
        setIsLoading(false);
      }
    };

    fetchOptions();
  }, [isOpen, submission]);

  const handleStartUpgrade = async () => {
    if (!submission || !selected) {
      setError("Pick a tier to move to");
      return;
    }

    setIsSubmitting(true);
    setError(null);

    const idempotencyKey =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : `upg_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

    try {
      const res = await api.submissions.upgrade(
        submission.id,
        { tierSnapshotId: selected.tierSnapshotId },
        idempotencyKey,
      );

      if (res.checkoutUrl) {
        // Pay on Stripe's own page; it sends them back to "My submissions"
        setStep("PAYMENT");
        goToCheckout(res.checkoutUrl);
        return;
      } else {
        setStep("SUCCESS");
        onUpgradeSuccess();
      }
    } catch (err: any) {
      setError(err?.message || "Couldn't start the upgrade");
    } finally {
      setIsSubmitting(false);
    }
  };

  const formatCents = (cents: number) => `$${(cents / 100).toFixed(2)}`;

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={
        step === "PAYMENT"
          ? "Secure Payment"
          : step === "SUCCESS"
            ? "Upgrade Succeeded!"
            : quote?.currentTier
              ? "Move to a Higher Tier"
              : "Upgrade Track to Priority"
      }
    >
      <div className="space-y-6">
        {error && (
          <div className="flex items-center gap-2 p-3 bg-red-950/50 border border-red-800 rounded-md text-red-300 text-sm">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-12 space-y-3">
            <Loader2 className="h-8 w-8 animate-spin text-violet-500" />
            <p className="text-sm text-zinc-400">Loading priority tier options...</p>
          </div>
        ) : step === "SUCCESS" ? (
          <div className="text-center py-8 space-y-4">
            <div className="h-14 w-14 bg-emerald-950/50 border border-emerald-800 text-emerald-400 rounded-full flex items-center justify-center mx-auto">
              <CheckCircle2 className="h-8 w-8" />
            </div>
            <h3 className="text-xl font-bold text-zinc-100">
              Upgrade Confirmed!
            </h3>
            <p className="text-sm text-zinc-400 max-w-sm mx-auto">
              "{submission?.songName}" has been promoted to{" "}
              {selected?.name}.
            </p>
            <div className="pt-4">
              <Button variant="primary" onClick={onClose} className="w-full">
                Close
              </Button>
            </div>
          </div>
        ) : step === "PAYMENT" ? (
          <div className="flex flex-col items-center justify-center py-12 space-y-3 text-center">
            <Loader2 className="h-8 w-8 animate-spin text-violet-500" />
            <p className="text-sm font-semibold text-zinc-200">Taking you to Stripe to pay…</p>
            <p className="text-xs text-zinc-400 max-w-xs">Your song keeps its place while you pay.</p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="p-3 bg-zinc-900 border border-zinc-800 rounded-lg text-sm space-y-1">
              <div className="flex items-center gap-2">
                <Music className="h-4 w-4 text-violet-400" />
                <span className="font-semibold text-zinc-200">
                  {submission?.songName}
                </span>
                <span className="text-zinc-400">• {submission?.artistName}</span>
              </div>
              <p className="text-xs text-zinc-400">
                Live Session: {submission?.sessionTitle} ({submission?.stationName})
              </p>
            </div>

            {quote?.currentTier && (
              <p className="text-xs text-zinc-400 flex items-start gap-1.5">
                <Info className="h-3.5 w-3.5 mt-0.5 shrink-0 text-zinc-500" />
                <span>
                  This song is in <span className="font-semibold text-zinc-200">{quote.currentTier.name}</span>.
                  You only pay the difference to move up.
                </span>
              </p>
            )}

            <div className="space-y-3">
              <label className="block text-xs font-semibold text-zinc-300 uppercase tracking-wider">
                {quote?.currentTier ? "Move up to" : "Pick a priority tier"}
              </label>

              {quote && quote.options.length > 0 ? (
                quote.options.map((tier) => {
                  const isSelected = selected?.tierSnapshotId === tier.tierSnapshotId;
                  const isDifference = tier.costCents !== tier.priceCents;
                  return (
                    <div
                      key={tier.tierSnapshotId}
                      onClick={() => {
                        if (tier.available) setSelected(tier);
                      }}
                      className={`p-4 rounded-lg border transition-all ${
                        isSelected
                          ? "border-violet-500 bg-violet-950/20 shadow-md shadow-violet-900/10"
                          : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700"
                      } ${tier.available ? "cursor-pointer" : "opacity-50 cursor-not-allowed"}`}
                    >
                      <div className="flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <input
                            type="radio"
                            name="upgradeTier"
                            checked={isSelected}
                            disabled={!tier.available}
                            onChange={() => setSelected(tier)}
                            className="h-4 w-4 text-violet-600 focus:ring-violet-500"
                          />
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-sm text-zinc-100">{tier.name}</span>
                              <Badge variant="info" className="gap-1">
                                <Sparkles className="h-3 w-3" /> Priority Rank {tier.priorityRank}
                              </Badge>
                              {tier.regularPriceCents && <SaleTag endsAt={tier.saleEndsAt} />}
                            </div>
                            <p className="text-xs text-zinc-400 mt-0.5">
                              {isDifference
                                ? `${formatCents(tier.priceCents)} tier, minus the ${formatCents(tier.priceCents - tier.costCents)} you already paid`
                                : "Fast-tracks ahead in the host's queue"}
                            </p>
                          </div>
                        </div>
                        <span className="text-right shrink-0">
                          {tier.regularPriceCents && !isDifference && (
                            <s className="block text-[11px] font-semibold text-zinc-500">{formatCents(tier.regularPriceCents)}</s>
                          )}
                          <span className="block text-base font-extrabold text-violet-400">
                            {isDifference ? "+" : ""}
                            {formatCents(tier.costCents)}
                          </span>
                          {isDifference && <span className="block text-[11px] text-zinc-500">difference</span>}
                        </span>
                      </div>
                      {!tier.available && (
                        <div className="mt-2 pt-2 border-t border-zinc-800/80 text-xs text-amber-400 flex items-center gap-1.5">
                          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                          <span>{reasonText(tier.reason)}</span>
                        </div>
                      )}
                    </div>
                  );
                })
              ) : (
                <div className="text-center py-6 border border-zinc-800 rounded-lg text-sm text-zinc-400">
                  {quote?.currentTier
                    ? "You're already in this host's top tier."
                    : "This host has no priority tiers in this broadcast."}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 pt-4 border-t border-zinc-800">
              <Button type="button" variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button
                type="button"
                variant="primary"
                isLoading={isSubmitting}
                disabled={!selected || !selected.available || isSubmitting}
                onClick={handleStartUpgrade}
                className="gap-2"
              >
                <CreditCard className="h-4 w-4" />
                Pay {formatCents(selected?.costCents || 0)}
              </Button>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
};
