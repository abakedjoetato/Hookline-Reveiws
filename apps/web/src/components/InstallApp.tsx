"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { Download, Share, X } from "lucide-react";
import { useInstallPrompt } from "@/lib/installed-app";

const DISMISS_KEY = "thequeue.installBanner.dismissedAt";
const DISMISS_DAYS = 30;

/** "Get the app" link for the footer (shows only where installing is possible) */
export function InstallAppLink() {
  const { installed, canPrompt, ios, install } = useInstallPrompt();
  const [showIos, setShowIos] = React.useState(false);
  if (installed || (!canPrompt && !ios)) return null;
  return (
    <span className="relative">
      <button
        type="button"
        onClick={() => (canPrompt ? install() : setShowIos((v) => !v))}
        className="inline-flex items-center gap-1 hover:text-zinc-300 transition-colors"
      >
        <Download className="h-3.5 w-3.5" /> Get the app
      </button>
      {showIos && (
        <span className="absolute bottom-6 right-0 w-64 rounded-lg border border-zinc-700 bg-zinc-900 p-3 text-xs text-zinc-300 shadow-xl">
          Tap <Share className="inline h-3.5 w-3.5 -mt-0.5" /> <b>Share</b>, then <b>Add to Home Screen</b>.
        </span>
      )}
    </span>
  );
}

/** A one-time banner on phones offering to install TheQueue */
export function InstallBanner() {
  const pathname = usePathname() ?? "";
  const { installed, canPrompt, ios, install } = useInstallPrompt();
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

  if (installed || dismissed || !phone || pathname.startsWith("/host/") || (!canPrompt && !ios)) return null;
  return (
    <div
      role="region"
      aria-label="Install TheQueue"
      className="fixed inset-x-3 bottom-24 md:bottom-3 z-50 flex items-center gap-3 rounded-2xl border border-zinc-700 bg-zinc-900/95 p-3 shadow-2xl backdrop-blur"
      style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/icon-192.png" alt="" className="h-11 w-11 rounded-xl" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-bold text-zinc-100">Install TheQueue</p>
        <p className="text-xs text-zinc-400">
          {canPrompt ? (
            "Follow your songs in line from your home screen."
          ) : (
            <>
              Tap <Share className="inline h-3.5 w-3.5 -mt-0.5" /> Share, then <b>Add to Home Screen</b>.
            </>
          )}
        </p>
      </div>
      {canPrompt && (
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
