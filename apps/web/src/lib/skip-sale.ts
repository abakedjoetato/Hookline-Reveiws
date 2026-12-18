"use client";

import * as React from "react";
import { SKIP_SALE_FLOOR_CENTS } from "@platform/types";

export { SKIP_SALE_FLOOR_CENTS };

export const usd = (cents: number) => `$${(cents / 100).toFixed(2).replace(/\.00$/, "")}`;

/** Same rule as the server: never below $5, and $5-or-less tiers stay as they are */
export function salePrice(priceCents: number, kind: "PERCENT" | "AMOUNT", amount: number) {
  if (priceCents <= SKIP_SALE_FLOOR_CENTS || !(amount > 0)) return priceCents;
  const off = kind === "PERCENT" ? Math.round((priceCents * Math.min(amount, 100)) / 100) : amount;
  return Math.max(SKIP_SALE_FLOOR_CENTS, priceCents - off);
}

/** "30% off" or "$3 off" */
export function saleLabel(kind: "PERCENT" | "AMOUNT", amount: number) {
  return kind === "PERCENT" ? `${amount}% off` : `${usd(amount)} off`;
}

/** Seconds until `endsAt`, ticking every second (0 once it has passed) */
export function useSecondsLeft(endsAt: string | null | undefined) {
  const end = endsAt ? new Date(endsAt).getTime() : NaN;
  const calc = React.useCallback(() => (Number.isFinite(end) ? Math.max(0, Math.round((end - Date.now()) / 1000)) : 0), [end]);
  const [left, setLeft] = React.useState(calc);
  React.useEffect(() => {
    setLeft(calc());
    if (!Number.isFinite(end)) return;
    const id = window.setInterval(() => setLeft(calc()), 1000);
    return () => window.clearInterval(id);
  }, [calc, end]);
  return left;
}

/** 1:05:09, 12:34 */
export function formatLeft(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (h >= 24) return `${Math.floor(h / 24)}d ${h % 24}h`;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
