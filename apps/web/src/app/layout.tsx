import type { Metadata, Viewport } from "next";
import { UpdateWatcher } from "@/components/UpdateWatcher";
import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import "./globals.css";
import * as React from "react";
import { ThemeProvider } from "@/providers/ThemeProvider";
import { THEME_CACHE_KEY } from "@/lib/theme-cache";
import { AuthProvider } from "@/providers/AuthProvider";
import { ConfirmProvider } from "@/providers/ConfirmProvider";
import { SiteChrome } from "@/components/layout/SiteChrome";
import { PwaSupport } from "@/components/PwaSupport";

// Every page is made fresh for each visit (never a saved copy), so a refresh
// after an update always gets the new version. Code files keep long caching:
// their names change with every build.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "TheQueue — Get your music played on live streams",
  description:
    "Submit your tracks to live streamers' queues, follow your place in line, and hear them reviewed on stream.",
  applicationName: "TheQueue",
  icons: {
    icon: [
      { url: "/icons/icon.svg", type: "image/svg+xml" },
      { url: "/icons/favicon-32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: "/icons/apple-touch-icon.png",
  },
  appleWebApp: { capable: true, title: "TheQueue", statusBarStyle: "black-translucent" },
  // Newer Next.js versions only write the generic tag for appleWebApp.capable;
  // older iPhones still look for Apple's own one to open full screen
  other: { "apple-mobile-web-app-capable": "yes" },
  openGraph: {
    title: "TheQueue — Get your music played on live streams",
    description:
      "Submit your tracks to live streamers' queues, follow your place in line, and hear them reviewed on stream.",
  },
};

/**
 * Paints the last-seen admin theme before the page shows, so a site using a
 * non-default theme doesn't flash the default colours first. Only plain hex
 * colours are applied.
 */
const THEME_BOOT_SCRIPT = `try{var t=JSON.parse(localStorage.getItem("${THEME_CACHE_KEY}")||"null");if(t){var s=document.documentElement.style,m={primaryColor:"primary",primaryHoverColor:"primary-hover",secondaryColor:"secondary",accentColor:"accent",backgroundColor:"background",surfaceColor:"surface",textColor:"text",mutedTextColor:"muted",borderColor:"border",liveColor:"live",successColor:"success",warningColor:"warning",dangerColor:"danger"};for(var k in m){var v=t[k];if(typeof v==="string"&&/^#[0-9a-fA-F]{3,8}$/.test(v)){s.setProperty("--color-brand-"+m[k],v);if(k==="backgroundColor")s.setProperty("--color-background",v);if(k==="textColor")s.setProperty("--color-foreground",v)}}}}catch(e){}`;

/**
 * Chrome can offer installing the app before React has loaded. Keep that
 * offer for the "Install" button instead of losing it (installed-app.ts).
 */
const INSTALL_PROMPT_BOOT_SCRIPT = `window.addEventListener("beforeinstallprompt",function(e){e.preventDefault();window.__qtInstallPrompt=e});`;

export const viewport: Viewport = {
  themeColor: "#09090b",
  // Lets the app draw under the phone's notch/home bar (pages pad themselves)
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // The boot script sets theme colours on <html> before React loads
    <html lang="en" className="dark h-full" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: INSTALL_PROMPT_BOOT_SCRIPT }} />
      </head>
      <body className="bg-zinc-950 text-zinc-50 min-h-screen flex flex-col antialiased selection:bg-violet-500/30 selection:text-violet-200">
        <ThemeProvider>
          <AuthProvider>
            <ConfirmProvider>
              <SiteChrome>{children}</SiteChrome>
              <PwaSupport />
              <UpdateWatcher />
            </ConfirmProvider>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
