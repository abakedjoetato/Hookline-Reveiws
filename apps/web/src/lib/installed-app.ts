"use client";

import * as React from "react";

/** True when TheQueue is running as the installed app (not in a browser tab) */
export function isInstalledApp(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia?.("(display-mode: standalone)").matches ||
    window.matchMedia?.("(display-mode: fullscreen)").matches ||
    (window.navigator as any).standalone === true
  );
}

export function useInstalledApp() {
  const [installed, setInstalled] = React.useState(false);
  React.useEffect(() => {
    setInstalled(isInstalledApp());
    const mq = window.matchMedia?.("(display-mode: standalone)");
    const on = () => setInstalled(isInstalledApp());
    mq?.addEventListener?.("change", on);
    return () => mq?.removeEventListener?.("change", on);
  }, []);
  return installed;
}

/**
 * True in the installed app on a phone or tablet (touch screen). The app
 * installed on a computer keeps everything, hosting included.
 */
export function useInstalledPhoneApp() {
  const installed = useInstalledApp();
  const [touch, setTouch] = React.useState(false);
  React.useEffect(() => {
    setTouch(Boolean(window.matchMedia?.("(pointer: coarse)").matches) && !window.matchMedia?.("(pointer: fine)").matches);
  }, []);
  return installed && touch;
}

type PromptEvent = Event & { prompt: () => Promise<void>; userChoice: Promise<{ outcome: "accepted" | "dismissed" }> };

let deferred: PromptEvent | null = null;
const listeners = new Set<() => void>();
if (typeof window !== "undefined") {
  // Chrome can offer installing before this code loads; the boot script in
  // layout.tsx keeps that early offer here so it isn't lost
  const early = (window as any).__qtInstallPrompt as PromptEvent | undefined;
  if (early) deferred = early;
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault(); // we show our own button
    deferred = e as PromptEvent;
    listeners.forEach((l) => l());
  });
  window.addEventListener("appinstalled", () => {
    deferred = null;
    listeners.forEach((l) => l());
  });
}

const isIOS = () =>
  typeof navigator !== "undefined" &&
  (/iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));

const isAndroid = () => typeof navigator !== "undefined" && /android/i.test(navigator.userAgent);

/**
 * Whether we can offer "Install app": Android/desktop Chrome and Edge give a
 * prompt; iPhone needs Share → Add to Home Screen, so we explain that instead.
 * Android browsers that give no prompt (Firefox, or Chrome before it decides
 * to) get the menu steps instead (`android`).
 */
export function useInstallPrompt() {
  const installed = useInstalledApp();
  const [, force] = React.useReducer((n: number) => n + 1, 0);
  const [ios, setIos] = React.useState(false);
  const [android, setAndroid] = React.useState(false);
  React.useEffect(() => {
    setIos(isIOS());
    setAndroid(isAndroid());
    listeners.add(force);
    return () => {
      listeners.delete(force);
    };
  }, []);
  const install = React.useCallback(async () => {
    if (!deferred) return false;
    await deferred.prompt();
    const { outcome } = await deferred.userChoice;
    deferred = null;
    force();
    return outcome === "accepted";
  }, []);
  return {
    installed,
    canPrompt: Boolean(deferred),
    ios: ios && !installed,
    android: android && !installed && !deferred,
    install,
  };
}
