"use client";

import * as React from "react";

const EASE = "cubic-bezier(0.22, 1, 0.3, 1)";
/** Rows further down than this change without animating */
const MAX_ANIMATED = 30;

/** No movement: the viewer asked for less, or the page isn't showing */
export const prefersCalm = () =>
  typeof window === "undefined" ||
  document.visibilityState !== "visible" ||
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

interface Spot {
  top: number;
  dotX: number;
  dotY: number;
  color: string;
}

/**
 * Moves the map's stops when the queue changes: a song that changes place or
 * line travels there, a new song arrives from below, and the song that goes on
 * air rides its track into the player.
 */
export function useLineMotion({
  order,
  playingId,
  bodyRef,
  listRef,
  hubRef,
  flyerRef,
}: {
  /** Waiting song ids with their track, in order, e.g. "a@FREE" */
  order: string[];
  playingId: string | null;
  bodyRef: React.RefObject<HTMLElement | null>;
  listRef: React.RefObject<HTMLElement | null>;
  hubRef: React.RefObject<HTMLElement | null>;
  flyerRef: React.RefObject<HTMLElement | null>;
}) {
  const spots = React.useRef<Map<string, Spot> | null>(null);
  const key = order.join("|");

  React.useLayoutEffect(() => {
    const list = listRef.current;
    const body = bodyRef.current;
    const before = spots.current;
    const now = new Map<string, Spot>();
    const rows = list ? Array.from(list.querySelectorAll<HTMLElement>("[data-stop]")) : [];
    for (const row of rows) {
      const dot = row.querySelector<HTMLElement>("[data-dot]");
      now.set(row.dataset.stop!, {
        top: row.offsetTop,
        dotX: (dot?.offsetLeft ?? 0) + (dot?.offsetWidth ?? 0) / 2,
        dotY: (dot?.offsetTop ?? 0) + (dot?.offsetHeight ?? 0) / 2,
        color: row.style.getPropertyValue("--line"),
      });
    }
    spots.current = now;
    if (prefersCalm()) return;

    // The first look at the queue, or a batch of rows opened at once: they
    // light up in order. Otherwise a song that wasn't here before just arrived
    const batch = rows.filter((r) => !before?.has(r.dataset.stop!)).length > 3;
    const first = !before || before.size === 0;
    rows.slice(0, MAX_ANIMATED).forEach((row, i) => {
      const id = row.dataset.stop!;
      const to = now.get(id)!;
      const from = before?.get(id);
      const dot = row.querySelector<HTMLElement>("[data-dot]");
      if (!from) {
        const quiet = first || batch;
        const delay = first ? 250 + Math.min(i, 10) * 55 : 0;
        row.animate?.([{ opacity: 0, transform: `translate3d(0, ${quiet ? 16 : 72}px, 0)` }, { opacity: 1, transform: "none" }], {
          duration: quiet ? 420 : 760,
          delay,
          easing: EASE,
          fill: "backwards",
        });
        dot?.animate?.([{ transform: `scale(${quiet ? 0.3 : 2.1})` }, { transform: "scale(1)" }], {
          duration: quiet ? 420 : 900,
          delay,
          easing: EASE,
          fill: "backwards",
        });
        return;
      }
      const dy = from.top - to.top;
      const dx = from.dotX - to.dotX;
      if (dy) {
        row.animate?.([{ transform: `translate3d(0, ${dy}px, 0)` }, { transform: "none" }], { duration: 700, easing: EASE });
      }
      if (dx) {
        // Changed line: the stop swells as it crosses over
        dot?.animate?.(
          [
            { transform: `translate3d(${dx}px, 0, 0)` },
            { transform: `translate3d(${dx * 0.3}px, 0, 0) scale(1.5)`, offset: 0.45 },
            { transform: "none" },
          ],
          { duration: 900, easing: EASE },
        );
      }
    });

    // Now on air: ride up the track, round the bend and into the player
    const left = playingId ? before?.get(playingId) : undefined;
    const flyer = flyerRef.current;
    const hub = hubRef.current;
    if (!left || !flyer || !hub || !body || !list || now.has(playingId!)) return;
    const b = body.getBoundingClientRect();
    const h = hub.getBoundingClientRect();
    const l = list.getBoundingClientRect();
    const x = l.left - b.left + left.dotX;
    const y = Math.min(l.top - b.top + left.top + left.dotY, 900);
    const hx = h.left - b.left + h.width / 2;
    const hy = h.top - b.top + h.height / 2;
    // Where the tracks straighten out, below the player
    const bend = body.querySelector("svg")?.clientHeight || 70;
    const points: [number, number, number][] = [
      [x, y, 1],
      [x, bend, 1.15],
      [hx, 0, 1.3],
      [hx, hy, h.width / 40],
    ];
    const runs = [0];
    for (let i = 1; i < points.length; i++) {
      runs.push(runs[i - 1]! + Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]));
    }
    const total = runs[runs.length - 1] || 1;
    flyer.style.setProperty("--line", left.color);
    flyer.animate?.(
      points.map(([px, py, scale], i) => ({
        transform: `translate3d(${px}px, ${py}px, 0) scale(${scale})`,
        opacity: i === points.length - 1 ? 0 : 1,
        offset: runs[i]! / total,
      })),
      { duration: 1100, easing: "cubic-bezier(0.55, 0, 0.3, 1)" },
    );
    hub.animate?.([{ transform: "scale(1)" }, { transform: "scale(0.9)", offset: 0.35 }, { transform: "scale(1.14)", offset: 0.6 }, { transform: "scale(1)" }], {
      duration: 800,
      delay: 820,
      easing: "ease-out",
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for `order`; the refs never change
  }, [key, playingId]);
}

/** Whether the element is on screen; its animations rest while it isn't */
export function useOnScreen(ref: React.RefObject<HTMLElement | null>): boolean {
  const [onScreen, setOnScreen] = React.useState(true);
  React.useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setOnScreen(Boolean(e?.isIntersecting)), { rootMargin: "120px" });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return onScreen;
}
