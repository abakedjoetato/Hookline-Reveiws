"use client";

import * as React from "react";
import type { HostSkipSaleStatus, HostStationDetail } from "@platform/types";
import { BadgePercent, Gift, Loader2, Tag, Timer, X } from "lucide-react";
import { api } from "@/lib/api";
import { FreeSkipTierPicker } from "./StationSettingsDrawer";
import { SKIP_SALE_FLOOR_CENTS, formatLeft, salePrice, saleLabel, usd, useSecondsLeft } from "@/lib/skip-sale";

const DURATIONS = [
  { label: "15 min", minutes: 15 },
  { label: "30 min", minutes: 30 },
  { label: "1 hour", minutes: 60 },
  { label: "2 hours", minutes: 120 },
];
const MAX_MINUTES = 7 * 24 * 60;

interface Props {
  station: HostStationDetail;
  onClose: () => void;
  onStationChange: (station: HostStationDetail) => void;
  /** Opens the full tier editor (names, prices, songs per purchase) */
  onEditTiers: () => void;
  /** Tells the console when a sale starts or ends, for the badge on its button */
  onSaleChange?: (sale: HostSkipSaleStatus["sale"]) => void;
}

/**
 * Every skip control in one popup: timed sales, the Free skip tier, and a way
 * into the tier editor. A sale takes a percentage or a dollar amount off the
 * tiers the host ticks, for as long as they choose; prices go back to normal
 * on their own when it ends. No skip ever costs less than $5.
 */
export function SkipsMenu({ station, onClose, onStationChange, onEditTiers, onSaleChange }: Props) {
  const [status, setStatus] = React.useState<HostSkipSaleStatus | null>(null);
  const [loadError, setLoadError] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    try {
      const s = await api.host.getSkipSale();
      setStatus(s);
      onSaleChange?.(s.sale);
    } catch (err: any) {
      setLoadError(err?.message || "Couldn't load your skip settings");
    }
  }, [onSaleChange]);

  React.useEffect(() => {
    void load();
  }, [load]);

  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const apply = (s: HostSkipSaleStatus) => {
    setStatus(s);
    onSaleChange?.(s.sale);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Skips">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/75 backdrop-blur-sm" />
      <div className="qt-pop qt-sheet relative w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-900 shadow-2xl">
        <header className="sticky top-0 z-10 flex items-center justify-between gap-3 px-5 py-4 border-b border-zinc-800 bg-zinc-900/95 backdrop-blur">
          <div className="flex items-center gap-2.5">
            <span className="grid place-items-center h-9 w-9 rounded-xl bg-violet-500/15 text-violet-300">
              <Gift className="h-4.5 w-4.5" />
            </span>
            <div>
              <h2 className="text-base font-bold text-zinc-50">Skips</h2>
              <p className="text-xs text-zinc-400">Sales, Free skip and your paid tiers</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </header>

        <div className="p-5 space-y-5">
          {loadError ? (
            <p className="text-sm text-rose-400">{loadError}</p>
          ) : !status ? (
            <div className="flex items-center gap-2 text-sm text-zinc-400">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading…
            </div>
          ) : status.sale ? (
            <RunningSale status={status} onEnded={apply} onExpired={load} />
          ) : (
            <SaleForm status={status} onStarted={apply} onEditTiers={onEditTiers} />
          )}

          <FreeSkipTierPicker station={station} onSaved={onStationChange} />

          <button
            type="button"
            onClick={onEditTiers}
            className="w-full inline-flex items-center justify-center gap-2 h-10 rounded-lg border border-zinc-800 text-sm font-semibold text-zinc-300 hover:bg-zinc-800"
          >
            <Tag className="h-4 w-4" /> Edit tiers and prices
          </button>
        </div>
      </div>
    </div>
  );
}

function RunningSale({
  status,
  onEnded,
  onExpired,
}: {
  status: HostSkipSaleStatus;
  onEnded: (s: HostSkipSaleStatus) => void;
  onExpired: () => void;
}) {
  const sale = status.sale!;
  const left = useSecondsLeft(sale.endsAt);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  // Back to normal prices once the time is up (the server already charges normal prices)
  React.useEffect(() => {
    if (left === 0) onExpired();
  }, [left, onExpired]);

  const end = async () => {
    setBusy(true);
    setError(null);
    try {
      onEnded(await api.host.endSkipSale());
    } catch (err: any) {
      setError(err?.message || "Couldn't end the sale");
    } finally {
      setBusy(false);
    }
  };

  const covered = status.tiers.filter((t) => sale.tierIds.includes(t.id));

  return (
    <section className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 space-y-3" aria-live="polite">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-black uppercase tracking-wider text-emerald-300">Sale on</p>
          <h3 className="text-lg font-bold text-zinc-50">{saleLabel(sale.kind, sale.amount)}</h3>
        </div>
        <div className="text-right">
          <p className="text-[11px] text-zinc-400">Ends in</p>
          <p className="text-lg font-bold tabular-nums text-zinc-50">{formatLeft(left)}</p>
        </div>
      </div>
      <ul className="space-y-1">
        {covered.map((t) => (
          <li key={t.id} className="flex items-center justify-between text-sm">
            <span className="text-zinc-200">{t.name}</span>
            <span className="tabular-nums">
              {t.salePriceCents < t.priceCents ? (
                <>
                  <s className="text-zinc-500 mr-2">{usd(t.priceCents)}</s>
                  <span className="font-bold text-emerald-300">{usd(t.salePriceCents)}</span>
                </>
              ) : (
                <span className="text-zinc-400">{usd(t.priceCents)} (already at the $5 lowest)</span>
              )}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-zinc-400">Prices go back to normal on their own when the time runs out.</p>
      {error && <p className="text-sm text-rose-400">{error}</p>}
      <button
        type="button"
        onClick={end}
        disabled={busy}
        className="inline-flex items-center gap-2 h-9 px-4 rounded-lg border border-zinc-700 text-xs font-bold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
      >
        {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
        End sale now
      </button>
    </section>
  );
}

function SaleForm({
  status,
  onStarted,
  onEditTiers,
}: {
  status: HostSkipSaleStatus;
  onStarted: (s: HostSkipSaleStatus) => void;
  onEditTiers: () => void;
}) {
  const tiers = status.tiers.filter((t) => t.isActive);
  const [kind, setKind] = React.useState<"PERCENT" | "AMOUNT">("PERCENT");
  const [amountText, setAmountText] = React.useState("20");
  const [minutes, setMinutes] = React.useState(30);
  const [customOpen, setCustomOpen] = React.useState(false);
  const [customHours, setCustomHours] = React.useState("0");
  const [customMinutes, setCustomMinutes] = React.useState("45");
  const [picked, setPicked] = React.useState<Set<string>>(() => new Set(tiers.filter((t) => t.priceCents > SKIP_SALE_FLOOR_CENTS).map((t) => t.id)));
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const amountNum = Number.parseFloat(amountText);
  const amount = kind === "PERCENT" ? Math.round(amountNum) : Math.round(amountNum * 100);
  const amountOk = Number.isFinite(amountNum) && (kind === "PERCENT" ? amount >= 1 && amount <= 95 : amount >= 50 && amount <= 50000);

  const duration = customOpen
    ? (Number.parseInt(customHours, 10) || 0) * 60 + (Number.parseInt(customMinutes, 10) || 0)
    : minutes;
  const durationOk = duration >= 1 && duration <= MAX_MINUTES;

  const lowersAny = tiers.some((t) => picked.has(t.id) && amountOk && salePrice(t.priceCents, kind, amount) < t.priceCents);
  const canStart = amountOk && durationOk && picked.size > 0 && lowersAny && !busy;

  const toggle = (id: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canStart) return;
    setBusy(true);
    setError(null);
    try {
      onStarted(await api.host.startSkipSale({ kind, amount, durationMinutes: duration, tierIds: [...picked] }));
    } catch (err: any) {
      setError(err?.message || "Couldn't start the sale");
    } finally {
      setBusy(false);
    }
  };

  if (!tiers.length) {
    return (
      <section className="rounded-xl border glass p-4 space-y-2">
        <h3 className="text-sm font-bold text-zinc-100">Skip sale</h3>
        <p className="text-xs text-zinc-400">Add an active paid tier first, then you can put it on sale here.</p>
        <button type="button" onClick={onEditTiers} className="text-xs font-bold text-violet-300 hover:text-violet-200">
          Add a tier
        </button>
      </section>
    );
  }

  const chip = (active: boolean) =>
    `h-9 px-3 rounded-lg text-xs font-bold border transition-colors ${
      active ? "border-violet-500 bg-violet-500/15 text-violet-200" : "border-zinc-800 text-zinc-400 hover:text-zinc-200 hover:border-zinc-600"
    }`;

  return (
    <form onSubmit={start} className="rounded-xl border glass p-4 space-y-4">
      <div>
        <h3 className="flex items-center gap-2 text-sm font-bold text-zinc-100">
          <BadgePercent className="h-4 w-4 text-violet-300" /> Skip sale
        </h3>
        <p className="text-xs text-zinc-500 mt-0.5">
          Take money off the tiers you tick for a set time. No skip goes below $5, and prices go back to normal on their own.
        </p>
      </div>

      <fieldset className="space-y-2">
        <legend className="text-xs font-semibold text-zinc-300 mb-1.5">How much off</legend>
        <div className="flex gap-2" role="radiogroup" aria-label="Discount type">
          <button type="button" role="radio" aria-checked={kind === "PERCENT"} onClick={() => setKind("PERCENT")} className={chip(kind === "PERCENT")}>
            Percent off
          </button>
          <button type="button" role="radio" aria-checked={kind === "AMOUNT"} onClick={() => setKind("AMOUNT")} className={chip(kind === "AMOUNT")}>
            Dollar amount off
          </button>
        </div>
        <label className="flex items-center gap-2">
          <span className="sr-only">{kind === "PERCENT" ? "Percent off" : "Dollars off"}</span>
          {kind === "AMOUNT" && <span className="text-sm text-zinc-400">$</span>}
          <input
            inputMode="decimal"
            value={amountText}
            onChange={(e) => setAmountText(e.target.value.replace(/[^\d.]/g, ""))}
            className="w-28 h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-base text-zinc-100 focus:outline-none focus:border-violet-500"
          />
          {kind === "PERCENT" && <span className="text-sm text-zinc-400">%</span>}
        </label>
        {!amountOk && amountText !== "" && (
          <p className="text-xs text-amber-400">
            {kind === "PERCENT" ? "Pick 1 to 95 percent." : "Pick between $0.50 and $500."}
          </p>
        )}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="flex items-center gap-1.5 text-xs font-semibold text-zinc-300 mb-1.5">
          <Timer className="h-3.5 w-3.5" /> How long
        </legend>
        <div className="flex flex-wrap gap-2">
          {DURATIONS.map((d) => (
            <button
              key={d.minutes}
              type="button"
              onClick={() => {
                setCustomOpen(false);
                setMinutes(d.minutes);
              }}
              className={chip(!customOpen && minutes === d.minutes)}
            >
              {d.label}
            </button>
          ))}
          <button type="button" onClick={() => setCustomOpen(true)} className={chip(customOpen)}>
            Custom
          </button>
        </div>
        {customOpen && (
          <div className="flex items-center gap-2 text-sm text-zinc-400">
            <input
              aria-label="Hours"
              inputMode="numeric"
              value={customHours}
              onChange={(e) => setCustomHours(e.target.value.replace(/\D/g, ""))}
              className="w-16 h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-base text-zinc-100 focus:outline-none focus:border-violet-500"
            />
            hours
            <input
              aria-label="Minutes"
              inputMode="numeric"
              value={customMinutes}
              onChange={(e) => setCustomMinutes(e.target.value.replace(/\D/g, ""))}
              className="w-16 h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-base text-zinc-100 focus:outline-none focus:border-violet-500"
            />
            minutes
          </div>
        )}
        {!durationOk && <p className="text-xs text-amber-400">A sale lasts from 1 minute up to 7 days.</p>}
      </fieldset>

      <fieldset className="space-y-2">
        <legend className="text-xs font-semibold text-zinc-300 mb-1.5">Tiers on sale</legend>
        <ul className="space-y-1.5">
          {tiers.map((t) => {
            const next = amountOk ? salePrice(t.priceCents, kind, amount) : t.priceCents;
            const floorOnly = t.priceCents <= SKIP_SALE_FLOOR_CENTS;
            return (
              <li key={t.id}>
                <label className="flex items-center gap-3 rounded-lg border border-zinc-800 px-3 py-2.5 cursor-pointer hover:border-zinc-600">
                  <input
                    type="checkbox"
                    checked={picked.has(t.id)}
                    onChange={() => toggle(t.id)}
                    className="h-4 w-4 accent-violet-500"
                  />
                  <span className="flex-1 text-sm text-zinc-200">{t.name}</span>
                  <span className="text-sm tabular-nums">
                    {floorOnly ? (
                      <span className="text-zinc-500">{usd(t.priceCents)} · can't go lower</span>
                    ) : picked.has(t.id) && next < t.priceCents ? (
                      <>
                        <s className="text-zinc-500 mr-2">{usd(t.priceCents)}</s>
                        <span className="font-bold text-emerald-300">{usd(next)}</span>
                      </>
                    ) : (
                      <span className="text-zinc-400">{usd(t.priceCents)}</span>
                    )}
                  </span>
                </label>
              </li>
            );
          })}
        </ul>
        {picked.size > 0 && amountOk && !lowersAny && (
          <p className="text-xs text-amber-400">No skip can go below $5, so this wouldn't lower any tier you ticked.</p>
        )}
      </fieldset>

      {error && <p className="text-sm text-rose-400">{error}</p>}
      <button
        type="submit"
        disabled={!canStart}
        className="w-full inline-flex items-center justify-center gap-2 h-11 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-sm font-black uppercase tracking-wide disabled:opacity-40 disabled:cursor-not-allowed"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgePercent className="h-4 w-4" />}
        Start sale
      </button>
    </form>
  );
}
