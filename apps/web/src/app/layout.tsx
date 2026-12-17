import type { Metadata, Viewport } from "next";
import "@fontsource-variable/inter";
import "@fontsource-variable/space-grotesk";
import "./globals.css";
import * as React from "react";
import { ThemeProvider } from "@/providers/ThemeProvider";
import { AuthProvider } from "@/providers/AuthProvider";
import { SiteChrome } from "@/components/layout/SiteChrome";
import { PwaSupport } from "@/components/PwaSupport";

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
  openGraph: {
    title: "TheQueue — Get your music played on live streams",
    description:
      "Submit your tracks to live streamers' queues, follow your place in line, and hear them reviewed on stream.",
  },
};

export const viewport: Viewport = {
  themeColor: "#05070f",
  // Lets the app draw under the phone's notch/home bar (pages pad themselves)
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark h-full">
      <body className="bg-[#05070f] text-zinc-50 min-h-screen flex flex-col antialiased selection:bg-violet-500/30 selection:text-violet-200">
        <ThemeProvider>
          <AuthProvider>
            <SiteChrome>{children}</SiteChrome>
            <PwaSupport />
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
