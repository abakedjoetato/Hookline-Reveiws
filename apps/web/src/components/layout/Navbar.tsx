"use client";

import React, { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "@/providers/AuthProvider";
import { useTheme } from "@/providers/ThemeProvider";
import { LiveDropdown } from "./LiveDropdown";
import { NotificationBell } from "./NotificationBell";
import { PeopleSearch } from "./PeopleSearch";
import {
  LayoutDashboard,
  Radio,
  Bell,
  ShieldCheck,
  User,
  Music,
  ListMusic,
  Shield,
  Settings,
  LogOut,
  ChevronDown,
  Search,
  Sparkles,
  Lock,
  DollarSign,
} from "lucide-react";
import { Role } from "@platform/types";
import type { ModeratedStation } from "@platform/types";
import { api } from "@/lib/api";

export function Navbar() {
  const pathname = usePathname();
  const { user, isAuthenticated, isLoading, logout } = useAuth();
  // Stations this person helps moderate (shown in the account menu)
  const [moderating, setModerating] = useState<ModeratedStation[]>([]);
  useEffect(() => {
    if (!user) return setModerating([]);
    api.mod.stations().then(setModerating).catch(() => setModerating([]));
  }, [user]);
  const { siteName, primaryLogoUrl } = useTheme();
  const [searchOpen, setSearchOpen] = useState(false);
  // Close the phone search row when moving to another page
  useEffect(() => setSearchOpen(false), [pathname]);

  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const userDropdownRef = useRef<HTMLDivElement>(null);

  // Close dropdown on outside click
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (userDropdownRef.current && !userDropdownRef.current.contains(event.target as Node)) {
        setUserDropdownOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Close mobile menu on path change
  useEffect(() => {
    setUserDropdownOpen(false);
  }, [pathname]);

  const isAdmin =
    user?.roles?.includes(Role.OWNER_ADMIN) ||
    user?.roles?.includes(Role.MODERATOR);

  const isHost = user?.roles?.includes(Role.HOST);

  const navLinks = [
    { href: "/", label: "Home" },
    { href: "/library", label: "Music Library" },
    { href: "/hosts", label: "Live Stations" },
    { href: "/submissions", label: "Submissions" },
  ];

  return (
    <header className="sticky top-0 z-40 w-full px-2 pt-[max(0.5rem,env(safe-area-inset-top))] sm:px-4 sm:pt-[max(0.75rem,env(safe-area-inset-top))]">
      {/* A floating glass bar rather than a full-width strip */}
      <div className="relative mx-auto flex h-14 max-w-7xl items-center justify-between gap-3 rounded-2xl border border-white/10 bg-zinc-950/65 px-3 shadow-[0_10px_40px_-16px_rgb(0_0_0/0.8)] backdrop-blur-xl backdrop-saturate-150 sm:h-16 sm:px-5">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-6 -bottom-px h-px bg-gradient-to-r from-transparent via-violet-400/50 to-transparent"
        />
        {/* Brand & Desktop Navigation */}
        <div className="flex items-center gap-6 min-w-0">
          <Link
            href="/"
            className="flex items-center gap-2.5 font-bold text-lg text-violet-400 hover:text-violet-300 font-sans tracking-wide transition-colors group"
          >
            {primaryLogoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={primaryLogoUrl}
                alt={siteName}
                className="h-7 w-auto object-contain"
              />
            ) : (
              <div className="h-8 w-8 rounded-lg bg-gradient-to-tr from-violet-600 to-violet-400 flex items-center justify-center text-white glow-sm ring-1 ring-white/20 group-hover:scale-105 group-hover:glow-sm transition-all">
                <Radio className="h-4.5 w-4.5" />
              </div>
            )}
            <span className="hidden min-[430px]:inline font-display text-zinc-50 font-bold tracking-tight text-base sm:text-lg group-hover:text-gradient">
              {siteName || "TheQueue"}
            </span>
          </Link>

          <nav className="hidden md:flex items-center gap-0.5 rounded-xl border border-white/5 bg-white/[0.03] p-1 text-sm font-medium">
            {navLinks.map((link) => {
              const isActive = pathname === link.href;
              return (
                <Link
                  key={link.href}
                  href={link.href}
                  className={`px-3 py-1.5 rounded-lg transition-all ${
                    isActive
                      ? "bg-violet-500/20 text-zinc-50 font-semibold ring-1 ring-inset ring-violet-400/40 glow-sm"
                      : "text-zinc-400 hover:text-zinc-100 hover:bg-white/5"
                  }`}
                >
                  {link.label}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Right Section: LIVE Dropdown & Auth Controls */}
        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {/* People search: a box on wide screens, a button that opens a search row otherwise */}
          <div className="hidden lg:block w-56 xl:w-72">
            <PeopleSearch />
          </div>
          <button
            type="button"
            onClick={() => setSearchOpen((v) => !v)}
            aria-label="Search people"
            aria-expanded={searchOpen}
            className={`lg:hidden p-2 rounded-lg transition-colors ${
              searchOpen ? "text-violet-300 bg-zinc-900" : "text-zinc-400 hover:text-zinc-100 hover:bg-zinc-900"
            }`}
          >
            <Search className="h-5 w-5" />
          </button>

          {/* Live Stations Dropdown Widget */}
          <LiveDropdown />
          {isAuthenticated && user && <NotificationBell />}

          {/* Hosts: straight to their console (phones use the menu's Host Studio link) */}
          {isAuthenticated && isHost && (
            <Link
              href="/host/studio"
              aria-current={pathname?.startsWith("/host") ? "page" : undefined}
              title="Host Panel"
              className={`hidden sm:inline-flex items-center gap-1.5 h-9 px-3 rounded-full border text-xs font-bold transition-colors ${
                pathname?.startsWith("/host")
                  ? "border-amber-400/60 bg-amber-400/15 text-amber-200"
                  : "border-amber-500/40 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20 hover:text-amber-200"
              }`}
            >
              <LayoutDashboard className="h-4 w-4" />
              <span>Host Panel</span>
            </Link>
          )}

          {/* User Section */}
          {isLoading ? (
            <div className="h-8 w-8 rounded-full bg-zinc-800 animate-pulse" />
          ) : isAuthenticated && user ? (
            <div className="relative" ref={userDropdownRef}>
              <button
                type="button"
                id="user-menu-button"
                onClick={() => setUserDropdownOpen(!userDropdownOpen)}
                className="flex items-center gap-2.5 p-1 rounded-full hover:bg-zinc-900 border border-zinc-800 transition-colors"
                aria-expanded={userDropdownOpen}
              >
                <div className="h-8 w-8 rounded-full bg-gradient-to-br from-violet-500 to-violet-800 flex items-center justify-center text-xs font-bold text-white shadow-inner">
                  {user.avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={user.avatarUrl}
                      alt={user.displayName}
                      className="h-full w-full rounded-full object-cover"
                    />
                  ) : (
                    user.displayName?.charAt(0).toUpperCase() || "U"
                  )}
                </div>
                <span className="hidden lg:inline text-xs font-medium text-zinc-200 max-w-[120px] truncate">
                  {user.displayName}
                </span>
                <ChevronDown
                  className={`h-3.5 w-3.5 text-zinc-400 transition-transform duration-200 hidden sm:block ${
                    userDropdownOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {userDropdownOpen && (
                <div
                  id="user-menu-dropdown"
                  className="absolute right-0 mt-2 w-64 rounded-xl border glass-blur z-50 py-1.5 animate-in fade-in slide-in-from-top-2 duration-150 divide-y divide-zinc-800/60"
                >
                  <div className="px-4 py-3">
                    <p className="text-xs font-bold text-zinc-100 truncate">
                      {user.displayName}
                    </p>
                    <p className="text-[11px] text-zinc-400 truncate">
                      {user.email}
                    </p>
                    <div className="flex items-center gap-1.5 mt-2">
                      {isAdmin && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-500/20 text-violet-300 border border-violet-500/30 flex items-center gap-1">
                          <Shield className="h-3 w-3" />
                          Admin
                        </span>
                      )}
                      {!["ACTIVE", "PENDING_EMAIL_VERIFICATION"].includes(String(user.accountStatus)) && (
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-zinc-800 text-zinc-400">
                          {String(user.accountStatus).replace(/_/g, " ").toLowerCase()}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="py-1 text-xs text-zinc-300">
                    <Link
                      href="/account"
                      onClick={() => setUserDropdownOpen(false)}
                      className="flex items-center gap-2.5 px-4 py-2 hover:bg-zinc-800/70 hover:text-violet-300 transition-colors"
                    >
                      <User className="h-4 w-4 text-zinc-400" />
                      <span>Account Profile</span>
                    </Link>
                    <Link
                      href="/account/security"
                      onClick={() => setUserDropdownOpen(false)}
                      className="flex items-center gap-2.5 px-4 py-2 hover:bg-zinc-800/70 hover:text-violet-300 transition-colors"
                    >
                      <Lock className="h-4 w-4 text-zinc-400" />
                      <span>Security & Sessions</span>
                    </Link>
                    <Link
                      href="/account/settings"
                      onClick={() => setUserDropdownOpen(false)}
                      className="flex items-center gap-2.5 px-4 py-2 hover:bg-zinc-800/70 hover:text-violet-300 transition-colors"
                    >
                      <Settings className="h-4 w-4 text-zinc-400" />
                      <span>Preferences</span>
                    </Link>
                    <Link
                      href="/library"
                      onClick={() => setUserDropdownOpen(false)}
                      className="flex items-center gap-2.5 px-4 py-2 hover:bg-zinc-800/70 hover:text-violet-300 transition-colors"
                    >
                      <Music className="h-4 w-4 text-zinc-400" />
                      <span>Music Library</span>
                    </Link>
                    <Link
                      href="/submissions"
                      onClick={() => setUserDropdownOpen(false)}
                      className="flex items-center gap-2.5 px-4 py-2 hover:bg-zinc-800/70 hover:text-violet-300 transition-colors"
                    >
                      <ListMusic className="h-4 w-4 text-zinc-400" />
                      <span>My Submissions</span>
                    </Link>
                    <Link
                      href="/following"
                      onClick={() => setUserDropdownOpen(false)}
                      className="flex items-center gap-2.5 px-4 py-2 hover:bg-zinc-800/70 hover:text-violet-300 transition-colors"
                    >
                      <Bell className="h-4 w-4 text-zinc-400" />
                      <span>Hosts you follow</span>
                    </Link>
                    {moderating.map((m) => (
                      <Link
                        key={m.slug}
                        href={`/mod/${m.slug}`}
                        onClick={() => setUserDropdownOpen(false)}
                        className="flex items-center gap-2.5 px-4 py-2 text-emerald-300 hover:bg-zinc-800/70 transition-colors"
                      >
                        <ShieldCheck className="h-4 w-4" />
                        <span className="truncate">Moderate {m.stationName}</span>
                        {m.isLive && <span className="ml-auto h-2 w-2 rounded-full bg-emerald-400" aria-label="Live" />}
                      </Link>
                    ))}
                  </div>

                  <div className="py-1 text-xs">
                    {isHost ? (
                      <>
                        <Link
                          href="/host/studio"
                          onClick={() => setUserDropdownOpen(false)}
                          className="flex items-center gap-2.5 px-4 py-2 text-amber-400 hover:bg-amber-950/40 hover:text-amber-300 font-semibold transition-colors"
                        >
                          <Radio className="h-4 w-4" />
                          <span>Host Studio & Broadcast</span>
                        </Link>
                        <Link
                          href="/host/payments"
                          onClick={() => setUserDropdownOpen(false)}
                          className="flex items-center gap-2.5 px-4 py-2 text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100 transition-colors"
                        >
                          <DollarSign className="h-4 w-4 text-emerald-400" />
                          <span>Income</span>
                        </Link>
                        <Link
                          href="/host/recaps"
                          onClick={() => setUserDropdownOpen(false)}
                          className="flex items-center gap-2.5 px-4 py-2 text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100 transition-colors"
                        >
                          <ListMusic className="h-4 w-4 text-violet-400" />
                          <span>Live recaps</span>
                        </Link>
                      </>
                    ) : (
                      <Link
                        href="/host/onboarding"
                        onClick={() => setUserDropdownOpen(false)}
                        className="flex items-center gap-2.5 px-4 py-2 text-emerald-400 hover:bg-emerald-950/40 hover:text-emerald-300 font-semibold transition-colors"
                      >
                        <Sparkles className="h-4 w-4" />
                        <span>Become a Broadcaster</span>
                      </Link>
                    )}
                  </div>

                  {isAdmin && (
                    <div className="py-1 text-xs">
                      <Link
                        href="/admin"
                        onClick={() => setUserDropdownOpen(false)}
                        className="flex items-center gap-2.5 px-4 py-2 text-violet-400 hover:bg-violet-950/40 hover:text-violet-300 font-semibold transition-colors"
                      >
                        <Shield className="h-4 w-4" />
                        <span>Admin HQ & Approvals</span>
                      </Link>
                    </div>
                  )}

                  <div className="py-1 text-xs">
                    <button
                      type="button"
                      onClick={() => {
                        setUserDropdownOpen(false);
                        logout();
                      }}
                      className="w-full flex items-center gap-2.5 px-4 py-2 text-red-400 hover:bg-red-950/30 hover:text-red-300 transition-colors text-left font-medium"
                    >
                      <LogOut className="h-4 w-4" />
                      <span>Sign Out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link
                href="/login"
                className="whitespace-nowrap px-2.5 sm:px-3.5 py-1.5 rounded-lg text-xs font-semibold text-zinc-300 hover:text-zinc-100 hover:bg-zinc-900 transition-colors"
              >
                Log In
              </Link>
              <Link
                href="/register"
                className="whitespace-nowrap px-2.5 sm:px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-violet-600 hover:bg-violet-500 text-white shadow-sm shadow-violet-600/30 transition-colors"
              >
                Sign Up
              </Link>
            </div>
          )}
        </div>
      </div>

      {searchOpen && (
        <div className="lg:hidden mx-auto mt-2 max-w-7xl rounded-2xl border border-white/10 glass-blur px-3 py-3 animate-in fade-in slide-in-from-top-2 duration-200">
          <PeopleSearch autoFocus onDone={() => setSearchOpen(false)} />
        </div>
      )}

    </header>
  );
}
