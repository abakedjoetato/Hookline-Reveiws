"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Navbar } from "./Navbar";
import { RouteProgress } from "./RouteProgress";
import { MobileTabBar } from "./MobileTabBar";
import { InstallAppLink, InstallBanner } from "@/components/InstallApp";
import { reloadIfBackFromCheckout } from "@/lib/checkout";

/**
 * The site's menu, page frame and footer. Stream overlays are loaded into OBS
 * as browser sources, so they get none of it: just the overlay on a
 * transparent page.
 */
export function SiteChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  // Stream overlays and the popped-out live chat window: just the content
  if (pathname.startsWith("/overlay") || pathname.startsWith("/chat/")) return <>{children}</>;
  // The host console fills the screen and has its own controls
  const showTabBar = !pathname.startsWith("/host/studio");

  return (
    <>
      {/* Slow moving glow behind every page, in the theme colours */}
      <div className="qt-backdrop" aria-hidden="true">
        <div className="qt-orb" />
        <div className="qt-orb" />
      </div>
      <RouteProgress />
      {/* Top Navigation Bar */}
      <Navbar />

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {children}
      </main>

      {/* Footer */}
      <footer
        className={`relative border-t border-white/10 bg-zinc-950/60 backdrop-blur-md py-8 text-sm text-zinc-500 ${showTabBar ? "qt-has-tabbar" : ""}`}
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -top-px h-px bg-gradient-to-r from-transparent via-violet-400/60 to-transparent"
        />
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="font-display font-semibold text-gradient">
              TheQueue
            </span>
            <span>— Live Stream Music Submission Platform</span>
          </div>
          <div className="qt-footer-links flex flex-wrap justify-center gap-x-6 gap-y-2 text-xs font-medium">
            <InstallAppLink />
            <Link
              href="/hosts"
              className="hover:text-zinc-300 transition-colors"
            >
              Live Stations
            </Link>
            <Link
              href="/library"
              className="hover:text-zinc-300 transition-colors"
            >
              Music Library
            </Link>
            <Link
              href="/account"
              className="hover:text-zinc-300 transition-colors"
            >
              Account
            </Link>
            <Link
              href="/privacy"
              className="hover:text-zinc-300 transition-colors"
            >
              Privacy
            </Link>
            <Link
              href="/terms"
              className="hover:text-zinc-300 transition-colors"
            >
              Terms
            </Link>
          </div>
        </div>
      </footer>
      {showTabBar && <MobileTabBar />}
      <InstallBanner />
      <FreshAfterCheckout />
    </>
  );
}

/** Back from Stripe's page: load the page fresh instead of showing a stuck spinner */
function FreshAfterCheckout() {
  React.useEffect(() => {
    window.addEventListener("pageshow", reloadIfBackFromCheckout);
    return () => window.removeEventListener("pageshow", reloadIfBackFromCheckout);
  }, []);
  return null;
}
