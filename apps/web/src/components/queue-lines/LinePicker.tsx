"use client";

import * as React from "react";
import { SaleTag } from "@/components/SkipSale";
import { lineColors } from "./lines";
import "./queue-lines.css";

export interface LineChoice {
  /** FREE_LINE_ID or this live's id for the paid line */
  id: string;
  name: string;
  colorSlot: string;
  /** "Free" or what it costs this person now */
  price: string;
  /** The normal price, during a sale */
  was: string | null;
  saleEndsAt?: string;
  note: string;
  /** Songs that would be ahead; null when that isn't known */
  ahead: number | null;
  /** Why it can't be picked right now; null when it's open */
  closed: string | null;
}

/** "You'd play next" or "4 songs ahead" */
function placeText(ahead: number) {
  if (ahead === 0) return "You'd play next";
  return `${ahead} ${ahead === 1 ? "song" : "songs"} ahead`;
}

/**
 * Which line to send a song to, drawn as the host's own lines: one track for
 * each, lit when it's picked. A line that can't be used says why.
 */
export function LinePicker({
  name,
  choices,
  value,
  onChange,
}: {
  /** The radio group's name; unique on the page */
  name: string;
  choices: LineChoice[];
  value: string;
  onChange: (lineId: string) => void;
}) {
  const colors = lineColors(choices);
  if (choices.length === 0) return null;
  return (
    <fieldset>
      <legend className="mb-2 font-display text-lg font-bold text-zinc-50">{choices.length === 1 ? "The line" : "Pick a line"}</legend>
      <div className="space-y-2">
        {choices.map((c) => {
          const picked = value === c.id;
          return (
            <label
              key={c.id}
              className={`qt-pick ${picked && !c.closed ? "is-picked" : ""} ${c.closed ? "is-shut" : ""}`}
              style={{ "--line": colors.get(c.id) } as React.CSSProperties}
            >
              <input
                type="radio"
                name={name}
                value={c.id}
                checked={picked}
                disabled={Boolean(c.closed)}
                onChange={() => onChange(c.id)}
                className="sr-only"
              />
              <span className="qt-pick-track" aria-hidden="true">
                <i />
              </span>
              <span className="min-w-0 flex-1 py-3">
                <span className="block break-words text-base font-bold leading-tight text-zinc-50">{c.name}</span>
                <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-zinc-300">
                  {c.closed ? (
                    <span className="text-amber-300">{c.closed}</span>
                  ) : (
                    <>
                      {c.ahead !== null && <span>{placeText(c.ahead)}</span>}
                      {c.note && <span>{c.note}</span>}
                      {c.was && <SaleTag endsAt={c.saleEndsAt} />}
                    </>
                  )}
                </span>
              </span>
              <span className="shrink-0 py-3 pr-4 text-right leading-tight">
                {c.was && <s className="block text-sm text-zinc-500">{c.was}</s>}
                <span className="block font-display text-xl font-bold text-zinc-50">{c.price}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
