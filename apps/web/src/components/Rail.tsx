"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";

/**
 * A sideways-scrolling row of cards (.qt-rail) with previous/next arrows.
 * Phones swipe the row. On computers the scrollbar is hidden, so without
 * arrows a mouse can't reach the cards past the first three; the arrows
 * move one screenful at a time and grey out at either end.
 */
export function useRail() {
  // A callback ref, because the row often appears only after loading
  const [el, ref] = React.useState<HTMLDivElement | null>(null);
  const [edges, setEdges] = React.useState({ atStart: true, atEnd: true });

  const update = React.useCallback(() => {
    if (!el) return;
    const max = el.scrollWidth - el.clientWidth;
    setEdges({ atStart: el.scrollLeft <= 2, atEnd: el.scrollLeft >= max - 2 });
  }, [el]);

  React.useEffect(() => {
    if (!el) {
      setEdges({ atStart: true, atEnd: true });
      return;
    }
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    ro?.observe(el);
    // Cards arriving or leaving change how far the row can scroll
    const mo = new MutationObserver(update);
    mo.observe(el, { childList: true });
    return () => {
      el.removeEventListener("scroll", update);
      ro?.disconnect();
      mo.disconnect();
    };
  }, [el, update]);

  const scrollByPage = React.useCallback((direction: 1 | -1) => {
    if (!el) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ left: direction * el.clientWidth * 0.9, behavior: reduce ? "auto" : "smooth" });
  }, [el]);

  return { ref, ...edges, scrollByPage };
}

export function RailArrows({
  rail,
  label,
}: {
  rail: ReturnType<typeof useRail>;
  /** What the row holds, for screen readers (e.g. "live stations") */
  label: string;
}) {
  // Nothing to scroll: no arrows
  if (rail.atStart && rail.atEnd) return null;
  const btn =
    "inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-zinc-900/80 text-zinc-200 transition-colors hover:bg-zinc-800 hover:text-white disabled:cursor-default disabled:opacity-35 disabled:hover:bg-zinc-900/80";
  return (
    <div className="qt-rail-arrows items-center gap-1.5">
      <button
        type="button"
        className={btn}
        onClick={() => rail.scrollByPage(-1)}
        disabled={rail.atStart}
        aria-label={`Previous ${label}`}
      >
        <ChevronLeft className="h-4 w-4" aria-hidden="true" />
      </button>
      <button
        type="button"
        className={btn}
        onClick={() => rail.scrollByPage(1)}
        disabled={rail.atEnd}
        aria-label={`More ${label}`}
      >
        <ChevronRight className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  );
}
