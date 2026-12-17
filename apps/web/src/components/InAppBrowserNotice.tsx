"use client";

import * as React from "react";
import { Check, Copy, ExternalLink, TriangleAlert } from "lucide-react";
import { openInChromeHref, useInAppBrowser, type InAppBrowser } from "@/lib/in-app-browser";

function appLabel(app: string) {
  return app === "this app" ? "this app's" : `${app}'s`;
}

/** Copy-link and open-in-Chrome buttons for leaving an app's built-in browser */
export function OpenInBrowserActions({ info }: { info: InAppBrowser }) {
  const [copied, setCopied] = React.useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    } catch {
      /* clipboard blocked: the person can still use the menu */
    }
  };
  return (
    <div className="flex flex-wrap gap-2">
      {info.android && (
        <a
          href={openInChromeHref()}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg bg-violet-600 text-xs font-bold text-white"
        >
          <ExternalLink className="h-3.5 w-3.5" /> Open in Chrome
        </a>
      )}
      <button
        type="button"
        onClick={copy}
        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-600 text-xs font-semibold text-zinc-100 hover:bg-zinc-800"
      >
        {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
        {copied ? "Link copied" : "Copy link"}
      </button>
    </div>
  );
}

/**
 * Shown inside TikTok, Instagram and other apps' built-in browsers, which
 * often can't pick files and never offer "Add to Home Screen".
 */
export function InAppBrowserNotice({ reason }: { reason: "upload" | "install" }) {
  const info = useInAppBrowser();
  if (!info) return null;
  const browser = info.android ? "Chrome" : "Safari";
  return (
    <div
      role="note"
      className="flex gap-3 rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-xs text-amber-100"
    >
      <TriangleAlert className="h-4 w-4 shrink-0 text-amber-400 mt-0.5" />
      <div className="space-y-2 min-w-0">
        <p>
          You&apos;re in {appLabel(info.app)} built-in browser.{" "}
          {reason === "upload"
            ? "Uploading files often doesn't work here."
            : "It can't add TheQueue to your home screen."}{" "}
          Open TheQueue in {browser}: tap the <b>•••</b> or <b>⋮</b> menu and choose <b>Open in browser</b>, or copy the
          link and paste it into {browser}.
        </p>
        <OpenInBrowserActions info={info} />
      </div>
    </div>
  );
}
