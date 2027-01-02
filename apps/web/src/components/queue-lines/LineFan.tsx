import * as React from "react";
import type { PublicLine } from "@platform/types";
import { usd } from "@/lib/skip-sale";
import { lineColors } from "./lines";
import "./queue-lines.css";

const HEIGHT = 48;

/** Lines named before the rest fold into "and 3 more" */
const NAMED = 3;

/**
 * A host's lines at a glance, on their station card: exactly one track for
 * each line they have on, running into their photo, and the names and prices.
 */
export function LineFan({ lines }: { lines: PublicLine[] }) {
  if (lines.length === 0) return null;
  const colors = lineColors(lines);
  const gap = lines.length > 1 ? Math.min(11, (HEIGHT - 8) / (lines.length - 1)) : 0;
  const y = (i: number) => HEIGHT / 2 + (i - (lines.length - 1) / 2) * gap;
  const price = (l: PublicLine) => (l.isFree ? "free" : usd(l.priceCents));
  const named = lines.length > NAMED + 1 ? lines.slice(0, NAMED) : lines;
  const more = lines.length - named.length;

  return (
    <div>
      <svg className="qt-fan" viewBox={`0 0 300 ${HEIGHT}`} preserveAspectRatio="none" height={HEIGHT} aria-hidden="true">
        {lines.map((l, i) => (
          <path
            key={l.id}
            d={`M0 ${HEIGHT / 2} C34 ${HEIGHT / 2} 30 ${y(i)} 76 ${y(i)} H300`}
            pathLength={100}
            className={l.status === "CLOSED" ? "is-shut" : ""}
            style={{ "--line": colors.get(l.id), "--i": i, strokeWidth: lines.length > 7 ? 2 : 3.5 } as React.CSSProperties}
          />
        ))}
      </svg>
      <p className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5 text-[13px] text-zinc-300">
        {named.map((l) => (
          <span key={l.id} className="inline-flex min-w-0 max-w-full items-center gap-1.5">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: colors.get(l.id) }} aria-hidden="true" />
            <span className="truncate">
              {l.isFree ? "Free line" : `${l.name} ${price(l)}`}
              {l.status === "CLOSED" ? ", closed" : l.status === "FULL" ? ", full" : ""}
            </span>
          </span>
        ))}
        {more > 0 && <span className="text-zinc-400">and {more} more lines</span>}
      </p>
    </div>
  );
}
