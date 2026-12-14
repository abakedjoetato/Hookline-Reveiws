"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Navbar } from "./Navbar";
import { RouteProgress } from "./RouteProgress";
import { InstallAppLink, InstallBanner } from "@/components/InstallApp";

/**
 * The site's menu, page frame and footer. Stream overlays are loaded into OBS
 * as browser sources, so they get none of it: just the overlay on a
 * transparent page.
 */
export function SiteChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  if (pathname.startsWith("/overlay")) return <>{children}</>;

  return (
    <>
      <RouteProgress />
      {/* Top Navigation Bar */}
      <Navbar />

      {/* Main Content Area */}
      <main className="flex-1 flex flex-col max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-8">
        {children}
      </main>

      {/* Footer */}
      <footer className="border-t border-zinc-800 bg-zinc-950 py-8 text-sm text-zinc-500">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-zinc-400">TheQueue</span>
            <span>— Live Stream Music Submission Platform</span>
          </div>
          <div className="flex flex-wrap justify-center gap-x-6 gap-y-2 text-xs font-medium">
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
      <InstallBanner />
    </>
  );
}
