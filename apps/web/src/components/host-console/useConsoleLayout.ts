"use client";

import * as React from "react";

/** How much each song card shows in the host console's queue and history */
export type CardSize = "small" | "medium" | "large";

export const CARD_SIZES: { id: CardSize; label: string; hint: string }[] = [
  { id: "small", label: "Small", hint: "One line per song, about 10 on screen" },
  { id: "medium", label: "Medium", hint: "Adds tier, badges and links" },
  { id: "large", label: "Large", hint: "Everything, with bigger artwork" },
];

export interface ConsoleLayout {
  cardSize: CardSize;
  /** Width of the queue column in pixels, or null for the default */
  queueWidth: number | null;
  /** Width of the session column in pixels, or null for the default */
  sideWidth: number | null;
}

const DEFAULT_LAYOUT: ConsoleLayout = { cardSize: "small", queueWidth: null, sideWidth: null };

/** Narrowest each column may get, so nothing in it breaks */
export const MIN_QUEUE_WIDTH = 300;
export const MIN_SIDE_WIDTH = 240;
export const MIN_PLAYER_WIDTH = 380;

function isCardSize(v: unknown): v is CardSize {
  return v === "small" || v === "medium" || v === "large";
}

function widthOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 200 && v <= 2000 ? Math.round(v) : null;
}

/**
 * The host's own console layout: card size and column widths. Saved on this
 * device per station, so each host keeps their own arrangement.
 */
export function useConsoleLayout(stationId: string) {
  const key = `thequeue:host-console-layout:${stationId}`;
  const [layout, setLayout] = React.useState<ConsoleLayout>(DEFAULT_LAYOUT);

  React.useEffect(() => {
    let next = DEFAULT_LAYOUT;
    try {
      const saved = JSON.parse(localStorage.getItem(key) || "{}");
      next = {
        cardSize: isCardSize(saved.cardSize) ? saved.cardSize : DEFAULT_LAYOUT.cardSize,
        queueWidth: widthOrNull(saved.queueWidth),
        sideWidth: widthOrNull(saved.sideWidth),
      };
    } catch {
      /* storage unavailable */
    }
    setLayout(next);
  }, [key]);

  /** Change the layout and save it straight away */
  const update = React.useCallback(
    (change: (l: ConsoleLayout) => ConsoleLayout) => {
      setLayout((l) => {
        const next = change(l);
        try {
          localStorage.setItem(key, JSON.stringify(next));
        } catch {
          /* storage unavailable */
        }
        return next;
      });
    },
    [key],
  );

  const setCardSize = React.useCallback((cardSize: CardSize) => update((l) => ({ ...l, cardSize })), [update]);
  const setWidths = React.useCallback(
    (widths: Partial<Pick<ConsoleLayout, "queueWidth" | "sideWidth">>) => update((l) => ({ ...l, ...widths })),
    [update],
  );
  const resetWidths = React.useCallback(() => update((l) => ({ ...l, queueWidth: null, sideWidth: null })), [update]);

  return { ...layout, setCardSize, setWidths, resetWidths };
}
