"use client";

import * as React from "react";
import type { PublicSkipSale } from "@platform/types";
import { BadgePercent, Timer } from "lucide-react";
import { api } from "@/lib/api";
import { formatLeft, saleLabel, usd, useSecondsLeft } from "@/lib/skip-sale";

/** Small "Sale · 12:34 left" tag next to a tier that's on sale */
export function SaleTag({ endsAt }: { endsAt?: string }) {
  const left = useSecondsLeft(endsAt);
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 border border-emerald-500/40 px-2 py-0.5 text-[11px] font-black uppercase tracking-wider text-emerald-300">
      <BadgePercent className="h-3 w-3" /> Sale
      {endsAt && left > 0 && <span className="font-semibold normal-case tracking-normal tabular-nums">· {formatLeft(left)} left</span>}
    </span>
  );
}

const REFRESH_MS = 30_000;

/**
 * The station page's skip sale banner: what's off, the sale prices and a
 * countdown. Checks every 30 seconds so a sale the host starts mid-show
 * appears, and hides itself the moment the time runs out.
 */
export function SkipSaleBanner({
  hostname,
  initial,
  onSubmit,
}: {
  hostname: string;
  initial?: PublicSkipSale | null;
  /** Opens the Submit window (shown only when submitting is possible) */
  onSubmit?: () => void;
}) {
  const [sale, setSale] = React.useState<PublicSkipSale | null>(initial ?? null);
  React.useEffect(() => setSale(initial ?? null), [initial]);

  React.useEffect(() => {
    let stopped = false;
    const check = () =>
      api.stations
        .getSkipSale(hostname)
        .then((s) => !stopped && setSale(s && typeof s === "object" ? s : null))
        .catch(() => {});
    const id = window.setInterval(() => {
      if (document.visibilityState === "visible") void check();
    }, REFRESH_MS);
    return () => {
      stopped = true;
      window.clearInterval(id);
    };
  }, [hostname]);

  const left = useSecondsLeft(sale?.endsAt);
  if (!sale || left <= 0) return null;

  return (
    <section
      aria-label="Skip sale"
      className="relative overflow-hidden rounded-2xl border border-emerald-400/40 bg-gradient-to-r from-emerald-500/15 via-violet-500/10 to-emerald-500/15 p-4 glow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <span className="grid place-items-center h-10 w-10 shrink-0 rounded-xl bg-emerald-500/20 text-emerald-300">
            <BadgePercent className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="text-[11px] font-black uppercase tracking-[0.18em] text-emerald-300">Skip sale</p>
            <p className="font-display text-lg font-bold text-zinc-50">{saleLabel(sale.kind, sale.amount)} skipping the line</p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 rounded-full border border-white/10 bg-black/30 px-3 h-8 text-sm font-bold tabular-nums text-zinc-50">
          <Timer className="h-4 w-4 text-emerald-300" /> {formatLeft(left)} left
        </div>
      </div>
      <ul className="mt-3 flex flex-wrap gap-2">
        {sale.tiers.map((t) => (
          <li key={t.name} className="rounded-lg border border-white/10 bg-black/25 px-3 py-1.5 text-sm">
            <span className="text-zinc-200">{t.name}</span>{" "}
            <s className="text-zinc-500">{usd(t.priceCents)}</s>{" "}
            <span className="font-bold text-emerald-300">{usd(t.salePriceCents)}</span>
          </li>
        ))}
      </ul>
      {onSubmit && (
        <button
          type="button"
          onClick={onSubmit}
          className="mt-3 inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-black uppercase tracking-wide"
        >
          Submit a track
        </button>
      )}
    </section>
  );
}
