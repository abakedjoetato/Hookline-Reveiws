"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { RefreshCw, X } from "lucide-react";

const MINE = process.env.NEXT_PUBLIC_BUILD_ID ?? "";
const CHECK_EVERY_MS = 5 * 60_000;
const MIN_GAP_MS = 60_000;

/**
 * Keeps open pages on the newest version of the site after every update:
 * - checks which version is live every few minutes and when the tab comes back
 * - stream overlays reload themselves (nothing to lose there)
 * - the host console only shows a Refresh bar, so a song is never cut off
 * - everywhere else: a Refresh bar, and the next page you open loads fresh
 * - a page that fails to load a piece of old code after an update reloads
 */
export function UpdateWatcher() {
  const pathname = usePathname() || "/";
  const [stale, setStale] = React.useState(false);
  const [hidden, setHidden] = React.useState(false);
  const lastCheck = React.useRef(0);
  const firstPath = React.useRef(pathname);

  const isOverlay = pathname.startsWith("/overlay");
  // Not /hosts, the public station list: it should load fresh like other pages
  const isHostConsole = pathname === "/host" || pathname.startsWith("/host/");

  React.useEffect(() => {
    if (!MINE || process.env.NODE_ENV !== "production") return; // not while developing
    let alive = true;
    const check = async () => {
      if (Date.now() - lastCheck.current < MIN_GAP_MS) return;
      lastCheck.current = Date.now();
      try {
        const res = await fetch("/build-id", { cache: "no-store" });
        const { buildId } = (await res.json()) as { buildId: string | null };
        if (alive && buildId && buildId !== MINE) setStale(true);
      } catch {
        /* offline or mid-deploy: try again later */
      }
    };
    const onVisible = () => document.visibilityState === "visible" && void check();
    const onFocus = () => void check();
    const timer = setInterval(check, CHECK_EVERY_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    void check();
    return () => {
      alive = false;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  // Overlays: reload as soon as a new version is live
  React.useEffect(() => {
    if (stale && isOverlay) window.location.reload();
  }, [stale, isOverlay]);

  // Moving to another page after an update: load that page fresh
  React.useEffect(() => {
    if (pathname === firstPath.current) return;
    firstPath.current = pathname;
    if (stale && !isHostConsole) window.location.reload();
  }, [pathname, stale, isHostConsole]);

  // Old code asking for files the new version no longer has: reload once
  React.useEffect(() => {
    const KEY = "tq-chunk-reload";
    const onError = (msg: string) => {
      if (!/ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(msg)) return;
      try {
        if (sessionStorage.getItem(KEY)) return;
        sessionStorage.setItem(KEY, "1");
      } catch {
        /* storage blocked: still reload */
      }
      window.location.reload();
    };
    const err = (e: ErrorEvent) => onError(`${e.message} ${e.error?.name ?? ""}`);
    const rej = (e: PromiseRejectionEvent) => onError(`${e.reason?.message ?? e.reason} ${e.reason?.name ?? ""}`);
    window.addEventListener("error", err);
    window.addEventListener("unhandledrejection", rej);
    // A clean load: allow one reload again next time
    const t = setTimeout(() => {
      try {
        sessionStorage.removeItem(KEY);
      } catch {
        /* ignore */
      }
    }, 10_000);
    return () => {
      window.removeEventListener("error", err);
      window.removeEventListener("unhandledrejection", rej);
      clearTimeout(t);
    };
  }, []);

  if (!stale || isOverlay || hidden) return null;
  return (
    <div
      role="status"
      // The host console keeps its controls along the bottom: show it at the top there
      className={`fixed inset-x-3 z-[70] mx-auto flex max-w-md items-center gap-3 rounded-xl border border-violet-500/40 bg-zinc-950/95 px-4 py-3 shadow-2xl backdrop-blur ${
        isHostConsole ? "top-24" : "bottom-[calc(4.5rem+env(safe-area-inset-bottom))] sm:bottom-4"
      }`}
    >
      <RefreshCw className="h-4 w-4 shrink-0 text-violet-300" aria-hidden />
      <p className="flex-1 text-sm text-zinc-100">
        TheQueue was updated.
        {isHostConsole ? " Refresh when you're between songs." : " Refresh to get the newest version."}
      </p>
      <button
        type="button"
        onClick={() => window.location.reload()}
        className="rounded-lg bg-violet-600 px-3 py-1.5 text-sm font-bold text-white hover:bg-violet-500"
      >
        Refresh
      </button>
      <button type="button" onClick={() => setHidden(true)} aria-label="Not now" className="p-1 text-zinc-500 hover:text-zinc-200">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
