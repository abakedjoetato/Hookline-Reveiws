"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

/**
 * A thin glowing bar across the top of the screen while the next page loads.
 * It starts when someone clicks a link to another page on the site, creeps
 * forward while waiting, and sweeps to the end once the new page is showing.
 */
export function RouteProgress() {
  const pathname = usePathname();
  const [progress, setProgress] = React.useState(0); // 0..1
  const [visible, setVisible] = React.useState(false);
  const timers = React.useRef<number[]>([]);
  const active = React.useRef(false);

  const clear = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
  };

  const start = React.useCallback(() => {
    clear();
    active.current = true;
    setVisible(true);
    setProgress(0.08);
    // Jump ahead quickly, then creep so it never looks stuck
    const steps: Array<[number, number]> = [
      [60, 0.3],
      [300, 0.5],
      [800, 0.68],
      [1600, 0.8],
      [3000, 0.88],
      [6000, 0.93],
    ];
    steps.forEach(([ms, value]) => timers.current.push(window.setTimeout(() => setProgress(value), ms)));
    // Never leave a bar hanging if a navigation is abandoned
    timers.current.push(window.setTimeout(() => finish(), 12000));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = React.useCallback(() => {
    if (!active.current) return;
    active.current = false;
    clear();
    setProgress(1);
    timers.current.push(window.setTimeout(() => setVisible(false), 260));
    timers.current.push(window.setTimeout(() => setProgress(0), 700));
  }, []);

  // A new page is showing
  React.useEffect(() => {
    finish();
  }, [pathname, finish]);

  // Clicks on links to another page of the site
  React.useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const link = (e.target as Element | null)?.closest?.("a");
      if (!link || link.target === "_blank" || link.hasAttribute("download")) return;
      const href = link.getAttribute("href");
      if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) return;
      let url: URL;
      try {
        url = new URL(href, window.location.href);
      } catch {
        return;
      }
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname) return; // same page (or just a #hash / filter)
      start();
    };
    // Capture phase: Next's <Link> cancels the click (to route client-side)
    // before it would bubble up to the document
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [start]);

  React.useEffect(() => clear, []);

  return (
    <div
      className="route-progress"
      aria-hidden
      style={{ transform: `scaleX(${progress})`, opacity: visible ? 1 : 0 }}
    />
  );
}
