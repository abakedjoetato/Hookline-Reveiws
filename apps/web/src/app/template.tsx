"use client";

import * as React from "react";
import { usePathname } from "next/navigation";

/**
 * Wraps every page and re-mounts on each navigation, so each page plays its
 * entrance (see .page-enter in globals.css). Stream overlays are left alone,
 * and the full-screen host console only fades in.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  if (pathname.startsWith("/overlay") || pathname.startsWith("/chat/")) return <>{children}</>;
  const effect = pathname.startsWith("/host/studio") ? "page-enter-fade" : "page-enter";
  return <div className={`${effect} flex-1 flex flex-col`}>{children}</div>;
}
