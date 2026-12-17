"use client";

import * as React from "react";
import { inAppBrowserName } from "@platform/validation";

export interface InAppBrowser {
  /** "TikTok", "Instagram"... or "this app" for another app's browser */
  app: string;
  android: boolean;
}

/**
 * Which app's built-in browser is showing the site (TikTok, Instagram...), or
 * null in a normal browser. Read after the page loads, so server and browser
 * render the same thing first.
 */
export function useInAppBrowser(): InAppBrowser | null {
  const [info, setInfo] = React.useState<InAppBrowser | null>(null);
  React.useEffect(() => {
    const ua = navigator.userAgent;
    const app = inAppBrowserName(ua);
    setInfo(app ? { app, android: /Android/i.test(ua) } : null);
  }, []);
  return info;
}

/**
 * A link that asks Android to open this page in Chrome. If Chrome isn't
 * there, the page just reloads where it is.
 */
export function openInChromeHref(): string {
  const { host, pathname, search, href } = window.location;
  return `intent://${host}${pathname}${search}#Intent;scheme=https;package=com.android.chrome;S.browser_fallback_url=${encodeURIComponent(href)};end`;
}
