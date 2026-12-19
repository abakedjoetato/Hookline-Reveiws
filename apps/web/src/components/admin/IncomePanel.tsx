"use client";

import React from "react";
import { Loader2, RefreshCw, TriangleAlert, Wallet } from "lucide-react";
import type { AdminIncomePoint, AdminIncomeReport, AdminIncomeTotals } from "@platform/types";
import { api } from "@/lib/api";
import { currentViewerTimeZone } from "@/lib/viewer-time-zone";

type PeriodKey = keyof AdminIncomeReport["periods"];

const PERIODS: { key: PeriodKey; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "week", label: "This week" },
  { key: "month", label: "This month" },
  { key: "allTime", label: "All time" },
];

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const usd = (cents: number) => money.format(cents / 100);

function dayLabel(key: string) {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

function monthLabel(key: string) {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-US", { month: "short", year: "2-digit", timeZone: "UTC" });
}

/**
 * Owner HQ: what the site keeps from song payments and tips after Stripe's
 * processing fees and refunds. Owner only (the API refuses everyone else).
 */
export function IncomePanel() {
  const [report, setReport] = React.useState<AdminIncomeReport | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [period, setPeriod] = React.useState<PeriodKey>("month");
  const [trend, setTrend] = React.useState<"daily" | "monthly">("daily");

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setReport(await api.admin.getIncome(currentViewerTimeZone()));
    } catch (e) {
      setError((e as { message?: string })?.message || "Income couldn't be loaded.");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  const totals = report?.periods[period];

  return (
    <section className="rounded-2xl border glass p-5 sm:p-6 space-y-5" aria-label="Income">
      <div className="flex flex-wrap items-center gap-3">
        <div className="h-10 w-10 rounded-xl bg-brand-gradient flex items-center justify-center text-white glow-sm">
          <Wallet className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-base font-bold text-zinc-100">Income</h3>
          <p className="text-xs text-zinc-400">
            What TheQueue keeps from song payments and tips after Stripe&apos;s fees
            {report ? <> · days in {report.timeZone.replace(/_/g, " ")}</> : null}
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-xs font-semibold text-zinc-100 hover:bg-zinc-700 disabled:opacity-50"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Refresh
        </button>
      </div>

      {error && !report && <p className="text-xs text-rose-300">{error}</p>}
      {!report && loading && <div className="h-48 rounded-xl bg-zinc-900/60 animate-pulse" />}

      {report && totals && (
        <>
          <div role="tablist" aria-label="Period" className="inline-flex flex-wrap gap-1 rounded-xl border border-zinc-800 bg-zinc-950/50 p-1">
            {PERIODS.map((p) => (
              <button
                key={p.key}
                type="button"
                role="tab"
                aria-selected={period === p.key}
                onClick={() => setPeriod(p.key)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                  period === p.key
                    ? "bg-violet-500/20 text-violet-200 ring-1 ring-violet-400/40"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
            <Breakdown totals={totals} />
            <Trend
              points={trend === "daily" ? report.daily : report.monthly}
              mode={trend}
              onMode={setTrend}
            />
          </div>

          <div className="grid grid-cols-2 gap-3 text-xs">
            <SourceTile label="Song payments, all time" totals={report.sources.songs} />
            <SourceTile label="Tips, all time" totals={report.sources.tips} />
          </div>

          {report.feesPendingCount > 0 && (
            <p className="flex items-start gap-1.5 text-xs text-amber-300">
              <TriangleAlert className="h-3.5 w-3.5 mt-0.5 shrink-0" />
              <span>
                Stripe&apos;s fee isn&apos;t in yet for {report.feesPendingCount}{" "}
                {report.feesPendingCount === 1 ? "payment" : "payments"}, so net is a little high until it is.
                Refresh fills them in a batch at a time.
              </span>
            </p>
          )}
          {error && <p className="text-xs text-rose-300">{error}</p>}
        </>
      )}
    </section>
  );
}

function Breakdown({ totals }: { totals: AdminIncomeTotals }) {
  return (
    <div className="space-y-4">
      <div>
        <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">Kept after fees</p>
        <p className={`font-display text-4xl font-bold tracking-tight ${totals.netCents < 0 ? "text-rose-300" : "text-gradient"}`}>
          {usd(totals.netCents)}
        </p>
        <p className="text-xs text-zinc-500">
          {totals.paymentsCount} {totals.paymentsCount === 1 ? "payment" : "payments"}
        </p>
      </div>
      <dl className="divide-y divide-zinc-800/80 rounded-xl border border-zinc-800 bg-zinc-950/40 text-xs">
        <Row label="Paid by viewers" hint="hosts' share included" value={usd(totals.chargedCents)} muted />
        <Row label="Site's share" value={usd(totals.siteShareCents)} />
        <Row label="Stripe fees" value={`−${usd(totals.stripeFeesCents)}`} minus />
        <Row label="Refunds" hint="site's share given back" value={`−${usd(totals.refundsCents)}`} minus />
        <Row label="Net" value={usd(totals.netCents)} strong />
      </dl>
    </div>
  );
}

function Row(props: { label: string; value: string; hint?: string; muted?: boolean; minus?: boolean; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3 px-3 py-2">
      <dt className={props.strong ? "font-semibold text-zinc-100" : "text-zinc-400"}>
        {props.label}
        {props.hint && <span className="ml-1.5 text-[11px] text-zinc-500">{props.hint}</span>}
      </dt>
      <dd
        className={`tabular-nums ${
          props.strong ? "font-bold text-zinc-50" : props.minus ? "text-rose-300" : props.muted ? "text-zinc-400" : "text-zinc-200"
        }`}
      >
        {props.value}
      </dd>
    </div>
  );
}

function Trend(props: { points: AdminIncomePoint[]; mode: "daily" | "monthly"; onMode: (m: "daily" | "monthly") => void }) {
  const { points, mode } = props;
  const label = mode === "daily" ? dayLabel : monthLabel;
  const max = Math.max(1, ...points.map((p) => Math.abs(p.netCents)));
  const total = points.reduce((sum, p) => sum + p.netCents, 0);

  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/40 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold text-zinc-200">Net, {mode === "daily" ? "last 30 days" : "last 12 months"}</p>
          <p className="text-[11px] text-zinc-500 tabular-nums">{usd(total)} in total</p>
        </div>
        <div className="inline-flex rounded-lg border border-zinc-800 p-0.5 text-[11px]">
          {(["daily", "monthly"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={mode === m}
              onClick={() => props.onMode(m)}
              className={`rounded-md px-2 py-1 font-semibold ${mode === m ? "bg-violet-500/20 text-violet-200" : "text-zinc-400 hover:text-zinc-200"}`}
            >
              {m === "daily" ? "30 days" : "12 months"}
            </button>
          ))}
        </div>
      </div>
      <div
        className="flex h-32 items-end gap-[3px]"
        role="img"
        aria-label={`Net income ${mode === "daily" ? "per day for the last 30 days" : "per month for the last 12 months"}, ${usd(total)} in total`}
      >
        {points.map((p) => {
          const pct = (Math.abs(p.netCents) / max) * 100;
          const negative = p.netCents < 0;
          return (
            <div key={p.key} className="group relative flex h-full flex-1 items-end" title={`${label(p.key)}: ${usd(p.netCents)}`}>
              <div
                className={`w-full rounded-t-sm transition-opacity group-hover:opacity-100 ${
                  negative ? "bg-rose-400/70" : p.netCents === 0 ? "bg-zinc-800" : "bg-brand-gradient opacity-85"
                }`}
                style={{ height: p.netCents === 0 ? "2px" : `${Math.max(pct, 3)}%` }}
              />
            </div>
          );
        })}
      </div>
      <div className="flex justify-between text-[11px] text-zinc-500">
        <span>{points[0] ? label(points[0].key) : ""}</span>
        <span>{points.length ? label(points[points.length - 1].key) : ""}</span>
      </div>
    </div>
  );
}

function SourceTile({ label, totals }: { label: string; totals: AdminIncomeTotals }) {
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-950/40 px-3 py-2.5">
      <p className="text-zinc-500">{label}</p>
      <p className="font-display text-lg font-bold text-zinc-100 tabular-nums">{usd(totals.netCents)}</p>
      <p className="text-[11px] text-zinc-500 tabular-nums">
        from {usd(totals.chargedCents)} paid · {usd(totals.stripeFeesCents)} fees
      </p>
    </div>
  );
}
