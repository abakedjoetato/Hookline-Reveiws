"use client";

import * as React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Navbar } from "./Navbar";
import { RouteProgress } from "./RouteProgress";
import { MobileTabBar } from "./MobileTabBar";
import { InstallAppLink, InstallBanner } from "@/components/InstallApp";
import { reloadIfBackFromCheckout } from "@/lib/checkout";
import { useAuth } from "@/providers/AuthProvider";
import { Role } from "@platform/types";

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

      <SiteFooter withTabBar={showTabBar} />
      {showTabBar && <MobileTabBar />}
      <InstallBanner />
      <FreshAfterCheckout />
    </>
  );
}

/** Footer: link columns for artists, hosts and the site itself */
function SiteFooter({ withTabBar }: { withTabBar: boolean }) {
  const { user } = useAuth();
  const isHost = Boolean(user?.roles?.includes(Role.HOST));
  return (
    <footer
      className={`relative border-t border-white/10 bg-zinc-950/60 backdrop-blur-md pt-10 pb-8 text-sm text-zinc-500 ${withTabBar ? "qt-has-tabbar" : ""}`}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 -top-px h-px bg-gradient-to-r from-transparent via-violet-400/60 to-transparent"
      />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-2 gap-x-6 gap-y-8 md:grid-cols-[1.4fr_1fr_1fr_1fr]">
          <div className="col-span-2 md:col-span-1 space-y-2 max-w-xs">
            <Link href="/" className="font-display text-lg font-bold text-gradient">
              TheQueue
            </Link>
            <p className="text-xs leading-relaxed text-zinc-400">
              Send your music to streamers on Twitch, YouTube, Kick and TikTok, and hear it played and reviewed live.
            </p>
          </div>
          <FooterColumn title="For artists">
            <Link href="/hosts">Live Stations</Link>
            <Link href="/library">Music Library</Link>
            <Link href="/submissions">My Submissions</Link>
            <Link href="/following">Hosts you follow</Link>
          </FooterColumn>
          <FooterColumn title="For hosts">
            {isHost ? <Link href="/host/studio">Host Studio</Link> : <Link href="/host/onboarding">Become a Broadcaster</Link>}
            {isHost && <Link href="/host/payments">Income</Link>}
            <Link href="/help/glossary">What the words mean</Link>
          </FooterColumn>
          <FooterColumn title="TheQueue">
            <Link href="/account">Account</Link>
            <Link href="/privacy">Privacy</Link>
            <Link href="/terms">Terms</Link>
            <InstallAppLink align="left" />
          </FooterColumn>
        </div>
        <p className="mt-10 border-t border-white/5 pt-6 text-xs text-zinc-500">
          TheQueue · Live stream music submission platform
        </p>
      </div>
    </footer>
  );
}

/** One titled column of footer links (uppercase heading, quiet links) */
function FooterColumn({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <nav aria-label={title} className="space-y-3">
      <p className="text-[11px] font-bold uppercase tracking-[0.08em] text-zinc-300">{title}</p>
      <div className="qt-footer-links flex flex-col items-start gap-2 text-xs font-medium [&>a]:transition-colors [&>a:hover]:text-zinc-200">
        {children}
      </div>
    </nav>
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
