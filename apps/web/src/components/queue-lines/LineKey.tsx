"use client";

import * as React from "react";
import type { PublicLine } from "@platform/types";
import { usd } from "@/lib/skip-sale";
import { lineColors } from "./lines";

/**
 * The map's key: every line the host has, with its own name and price, and how
 * many songs wait in it. Pressing one singles out its songs on the map.
 */
export function LineKey({
  lines,
  counts,
  picked,
  onPick,
}: {
  lines: PublicLine[];
  /** Songs waiting by line id; null when the host keeps that private */
  counts: Map<string, number> | null;
  picked: string | null;
  onPick?: (lineId: string) => void;
}) {
  const colors = React.useMemo(() => lineColors(lines), [lines]);
  if (lines.length === 0) return null;
  const pressable = Boolean(onPick && counts);

  return (
    <ul className="flex flex-wrap gap-2" aria-label={`${lines.length} ${lines.length === 1 ? "line" : "lines"}`}>
      {lines.map((line) => {
        const waiting = counts?.get(line.id) ?? 0;
        // A sale can end between two refreshes: go back to the normal price by itself
        const onSale = Boolean(line.regularPriceCents && line.saleEndsAt && new Date(line.saleEndsAt).getTime() > Date.now());
        const price = onSale ? line.priceCents : line.regularPriceCents ?? line.priceCents;
        const body = (
          <>
            <span className="h-3 w-3 shrink-0 rounded-full" style={{ background: colors.get(line.id) }} aria-hidden="true" />
            <span className="min-w-0 text-left leading-tight">
              <span className="block break-words text-sm font-semibold text-zinc-50">{line.name}</span>
              <span className="flex flex-wrap gap-x-2 text-[13px] text-zinc-300">
                <span className="font-semibold">
                  {onSale && (
                    <>
                      <s className="font-normal text-zinc-500">{usd(line.regularPriceCents!)}</s>{" "}
                    </>
                  )}
                  {line.isFree ? "Free" : usd(price)}
                </span>
                {line.trackCount > 1 && <span>{line.trackCount} songs</span>}
                {line.status !== "OPEN" && (
                  <span className="font-semibold text-amber-300">{line.status === "FULL" ? "Full" : "Closed"}</span>
                )}
                {counts && waiting > 0 && <span>{waiting} waiting</span>}
              </span>
            </span>
          </>
        );
        const look = `flex min-h-11 max-w-full items-center gap-2.5 rounded-2xl border px-3 py-1.5 ${
          picked === line.id ? "border-zinc-50 bg-white/10" : "border-white/10 bg-black/20"
        }`;
        return (
          <li key={line.id} className="max-w-full">
            {pressable ? (
              <button
                type="button"
                aria-pressed={picked === line.id}
                onClick={() => onPick!(line.id)}
                className={`qt-press ${look} hover:border-white/30`}
              >
                {body}
              </button>
            ) : (
              <div className={look}>{body}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
