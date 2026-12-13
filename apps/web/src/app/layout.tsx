import type { Metadata } from "next";
import "./globals.css";
import * as React from "react";
import { ThemeProvider } from "@/providers/ThemeProvider";
import { AuthProvider } from "@/providers/AuthProvider";
import { SiteChrome } from "@/components/layout/SiteChrome";

export const metadata: Metadata = {
  title: "TheQueue — Get your music played on live streams",
  description:
    "Submit your tracks to live streamers' queues, follow your place in line, and hear them reviewed on stream.",
  openGraph: {
    title: "TheQueue — Get your music played on live streams",
    description:
      "Submit your tracks to live streamers' queues, follow your place in line, and hear them reviewed on stream.",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className="dark h-full">
      <body className="bg-zinc-950 text-zinc-50 min-h-screen flex flex-col antialiased selection:bg-violet-500/30 selection:text-violet-200">
        <ThemeProvider>
          <AuthProvider>
            <SiteChrome>{children}</SiteChrome>
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
