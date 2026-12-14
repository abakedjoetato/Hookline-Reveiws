"use client";

import Link from "next/link";
import { Monitor } from "lucide-react";

/** Shown instead of the host console in the phone app: hosting needs a computer */
export function HostOnComputerNotice() {
  return (
    <div className="mx-auto max-w-md py-16 text-center space-y-4">
      <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-violet-500/15 ring-1 ring-violet-500/40">
        <Monitor className="h-8 w-8 text-violet-300" aria-hidden />
      </div>
      <h1 className="text-xl font-bold text-zinc-100">Hosting works on a computer</h1>
      <p className="text-sm text-zinc-400 leading-relaxed">
        The host console plays songs into your stream and runs your overlays, so it can&apos;t run in the app. Open{" "}
        <b className="text-zinc-200">thequeue.live/host/studio</b> in a browser on your computer to go live.
      </p>
      <div className="flex flex-col gap-2 pt-2">
        <Link href="/host/income" className="h-11 inline-flex items-center justify-center rounded-lg border border-zinc-700 text-sm font-semibold text-zinc-200">
          See your income
        </Link>
        <Link href="/hosts" className="h-11 inline-flex items-center justify-center rounded-lg text-sm font-semibold text-zinc-400">
          Browse live stations
        </Link>
      </div>
    </div>
  );
}
