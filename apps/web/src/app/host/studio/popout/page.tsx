"use client";

import * as React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { HostStationDetail } from "@platform/types";
import { Loader2, AlertCircle } from "lucide-react";
import { useAuth } from "@/providers/AuthProvider";
import { api } from "@/lib/api";
import { HostConsole, type ConsolePart } from "@/components/host-console/HostConsole";
import { HostOnComputerNotice } from "@/components/host-console/HostOnComputerNotice";
import { useInstalledPhoneApp } from "@/lib/installed-app";

const PARTS: ConsolePart[] = ["queue", "player", "side"];

/** One part of the host console in its own window (opened from "Pop out") */
export default function PopOutPage() {
  // Reading ?part= needs a Suspense boundary on a static page
  return (
    <React.Suspense fallback={null}>
      <PopOut />
    </React.Suspense>
  );
}

function PopOut() {
  const params = useSearchParams();
  const raw = params.get("part") as ConsolePart | null;
  const part: ConsolePart = raw && PARTS.includes(raw) ? raw : "queue";
  const router = useRouter();
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  // No hosting from the phone app (the app on a computer can host)
  const inApp = useInstalledPhoneApp();

  const [station, setStation] = React.useState<HostStationDetail | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  // Full-page loading only happens once; later reloads update in place so the
  // console (and anything playing in it) is never torn down.
  const loadStation = React.useCallback(async () => {
    try {
      const data = await api.host.getStation();
      setStation(data);
      setError(null);
    } catch (err: any) {
      if (err?.status === 403 || err?.status === 404) {
        router.push("/host/onboarding");
        return;
      }
      setError(err?.message || "Couldn't load your station");
    }
  }, [router]);

  React.useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.push(`/login?redirect=/host/studio/popout?part=${part}`);
      return;
    }
    if (isAuthenticated && !inApp) loadStation();
  }, [isAuthenticated, authLoading, loadStation, router, inApp, part]);

  if (inApp) return <HostOnComputerNotice />;

  if (error && !station) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3 text-center">
        <AlertCircle className="h-8 w-8 text-rose-400" />
        <p className="text-sm text-zinc-300">{error}</p>
        <button
          type="button"
          onClick={loadStation}
          className="h-9 px-4 rounded-lg border border-zinc-700 text-sm text-zinc-200 hover:bg-zinc-800"
        >
          Try again
        </button>
      </div>
    );
  }

  if (!station) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4">
        <Loader2 className="h-10 w-10 animate-spin text-violet-500" />
        <p className="text-sm text-zinc-400">Opening your console…</p>
      </div>
    );
  }

  return <HostConsole station={station} onStationChange={setStation} reloadStation={loadStation} only={part} />;
}
