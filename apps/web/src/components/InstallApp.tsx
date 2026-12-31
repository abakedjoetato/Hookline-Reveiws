"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { Download, EllipsisVertical, Share, X } from "lucide-react";
import { useInstallPrompt } from "@/lib/installed-app";
import { useInAppBrowser } from "@/lib/in-app-browser";
import { OpenInBrowserActions } from "./InAppBrowserNotice";

/**
 * iPhone steps. Since iOS 26, Safari keeps Share inside the ••• menu, and
 * Add to Home Screen can sit under "View More" in the share sheet.
 */
function IosSteps() {
  return (
    <>
      Tap <Share className="inline h-3.5 w-3.5 -mt-0.5" /> <b>Share</b> (in Safari it may be under <b>•••</b>), then{" "}
      <b>Add to Home Screen</b>. Scroll down or tap <b>View More</b> if you don&apos;t see it.
    </>
  );
}

/** Android browsers that didn't offer an install button themselves */
function AndroidSteps() {
  return (
    <>
      Tap your browser&apos;s menu <EllipsisVertical className="inline h-3.5 w-3.5 -mt-0.5" />, then{" "}
      <b>Add to Home screen</b> or <b>Install app</b>.
    </>
  );
}

const DISMISS_KEY = "thequeue.installBanner.dismissedAt";
const DISMISS_DAYS = 30;

/** "Get the app" link for the footer (shows only where installing is possible) */
export function InstallAppLink({ align = "right" }: { align?: "left" | "right" } = {}) {
  const { installed, canPrompt, ios, android, install } = useInstallPrompt();
  const inApp = useInAppBrowser();
  const [showSteps, setShowSteps] = React.useState(false);
  if (installed || (!canPrompt && !ios && !android)) return null;
  return (
    <span className="relative">
      <button
        type="button"
        onClick={() => (canPrompt && !inApp ? install() : setShowSteps((v) => !v))}
        className="inline-flex items-center gap-1 hover:text-zinc-300 transition-colors"
      >
        <Download className="h-3.5 w-3.5" /> Get the app
      </button>
      {showSteps && (
        <span className={`absolute bottom-6 ${align === "left" ? "left-0" : "right-0"} z-50 w-72 space-y-2 rounded-lg border border-zinc-700 bg-zinc-900 p-3 text-xs text-zinc-300 shadow-xl`}>
          {inApp ? (
            <>
              <span className="block">
                Open TheQueue in {inApp.android ? "Chrome" : "Safari"} first. {inApp.app === "this app" ? "This app's" : `${inApp.app}'s`}{" "}
                built-in browser can&apos;t add it to your home screen.
              </span>
              <OpenInBrowserActions info={inApp} />
            </>
          ) : ios ? (
            <IosSteps />
          ) : (
            <AndroidSteps />
          )}
        </span>
      )}
    </span>
  );
}

// Top-level pages of the site; any other single-segment address is a station
const SITE_PAGES = new Set([
  "account",
  "admin",
  "following",
  "forgot-password",
  "host",
  "hosts",
  "library",
  "login",
  "mod",
  "overlay",
  "privacy",
  "profile",
  "register",
  "reset-password",
  "session",
  "submissions",
  "terms",
  "verify-email",
  "version",
]);

function isStationPage(pathname: string) {
  const parts = pathname.split("/").filter(Boolean);
  return parts.length === 1 && !SITE_PAGES.has(parts[0]);
}

/** A one-time banner on phones offering to install TheQueue */
export function InstallBanner() {
  const pathname = usePathname() ?? "";
  const { installed, canPrompt, ios, android, install } = useInstallPrompt();
  const inApp = useInAppBrowser();
  const [dismissed, setDismissed] = React.useState(true);
  const [phone, setPhone] = React.useState(false);

  React.useEffect(() => {
    setPhone(window.matchMedia("(max-width: 640px)").matches);
    try {
      const at = Number(localStorage.getItem(DISMISS_KEY) || 0);
      setDismissed(Date.now() - at < DISMISS_DAYS * 86_400_000);
    } catch {
      setDismissed(false);
    }
  }, []);

  const dismiss = () => {
    setDismissed(true);
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch {
      /* storage unavailable */
    }
  };

  const hidden =
    installed ||
    dismissed ||
    !phone ||
    pathname.startsWith("/host/") ||
    // Don't float over a sign-in or sign-up form while someone is filling it in
    /^\/(login|register|forgot-password|reset-password|verify-email)(\/|$)/.test(pathname) ||
    // A station page is where people submit songs; the banner would sit over
    // its Submit button, so offer installing there from the footer link only
    isStationPage(pathname) ||
    (!canPrompt && !ios && !android && !inApp);

  // The banner floats over the page, so while it shows, give every page room
  // at the bottom to scroll its last buttons (like Sign in) clear of it
  const boxRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const root = document.documentElement;
    const box = boxRef.current;
    if (hidden || !box) {
      root.style.removeProperty("--qt-banner-space");
      return;
    }
    const measure = () => root.style.setProperty("--qt-banner-space", `${box.offsetHeight + 112}px`);
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(box);
    return () => {
      watch.disconnect();
      root.style.removeProperty("--qt-banner-space");
    };
  }, [hidden]);

  if (hidden) return null;
  return (
    <div
      ref={boxRef}
      role="region"
      aria-label="Install TheQueue"
      className="fixed inset-x-3 z-50 flex items-center gap-3 rounded-2xl border border-zinc-700 bg-zinc-900/95 p-3 shadow-2xl backdrop-blur"
      style={{
        // Above the tab bar and anything a page pins there, like a station's
        // Submit button (--qt-pinned-bottom)
        bottom: "calc(6rem + var(--qt-pinned-bottom, 0px))",
        paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))",
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/icon-192.png" alt="" className="h-11 w-11 rounded-xl" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-zinc-100">Install TheQueue</p>
        <div className="text-xs text-zinc-400 space-y-2">
          {inApp ? (
            <>
              <p>
                Open TheQueue in {inApp.android ? "Chrome" : "Safari"} to add it to your home screen. The{" "}
                {inApp.app === "this app" ? "app's" : inApp.app} browser can&apos;t.
              </p>
              <OpenInBrowserActions info={inApp} />
            </>
          ) : canPrompt ? (
            <p>Follow your songs in line from your home screen.</p>
          ) : ios ? (
            <p>
              <IosSteps />
            </p>
          ) : (
            <p>
              <AndroidSteps />
            </p>
          )}
        </div>
      </div>
      {canPrompt && !inApp && (
        <button
          type="button"
          onClick={async () => {
            if (await install()) dismiss();
          }}
          className="h-9 shrink-0 rounded-lg bg-violet-600 px-3 text-sm font-bold text-white"
        >
          Install
        </button>
      )}
      <button type="button" onClick={dismiss} aria-label="Not now" className="p-1 text-zinc-500 hover:text-zinc-200">
        <X className="h-4 w-4" />
      </button>
    </div>
  );
}
