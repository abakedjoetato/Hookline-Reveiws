"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Home, Radio, Music, ListMusic, User } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";

/**
 * Phone-only tab bar pinned to the bottom of the screen, like a music app.
 * Wider screens use the links in the top bar instead.
 */
export function MobileTabBar() {
  const pathname = usePathname() ?? "";
  const { isAuthenticated } = useAuth();

  const tabs = [
    { href: "/", label: "Home", icon: Home, active: pathname === "/" },
    {
      href: "/hosts",
      label: "Live",
      icon: Radio,
      active: pathname.startsWith("/hosts"),
    },
    {
      href: "/library",
      label: "Library",
      icon: Music,
      active: pathname.startsWith("/library"),
    },
    {
      href: "/submissions",
      label: "Submissions",
      icon: ListMusic,
      active: pathname.startsWith("/submissions"),
    },
    {
      href: isAuthenticated ? "/account" : "/login",
      label: isAuthenticated ? "Account" : "Log in",
      icon: User,
      active: pathname.startsWith("/account") || pathname === "/login",
    },
  ];

  return (
    <nav
      aria-label="Main"
      className="md:hidden fixed inset-x-[max(0.5rem,env(safe-area-inset-left))] bottom-[max(0.5rem,env(safe-area-inset-bottom))] z-40 rounded-2xl border border-white/10 bg-zinc-950/80 shadow-[0_-8px_40px_-16px_rgb(0_0_0/0.9)] backdrop-blur-xl backdrop-saturate-150"
    >
      <ul className="grid grid-cols-5">
        {tabs.map(({ href, label, icon: Icon, active }) => (
          <li key={href}>
            <Link
              href={href}
              aria-current={active ? "page" : undefined}
              className={`relative flex flex-col items-center justify-center gap-1 py-2.5 text-[10px] font-semibold transition-colors ${
                active ? "text-zinc-50" : "text-zinc-500 hover:text-zinc-200"
              }`}
            >
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute top-0 h-0.5 w-8 rounded-full bg-violet-400 glow-sm"
                />
              )}
              <span
                className={`flex h-8 w-12 items-center justify-center rounded-full transition-all ${
                  active ? "bg-violet-500/20 text-violet-300" : ""
                }`}
              >
                <Icon className="h-5 w-5" />
              </span>
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
