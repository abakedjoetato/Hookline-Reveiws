"use client";

import * as React from "react";
import { useParams } from "next/navigation";
import type { PublicStationDetail } from "@platform/types";
import { api } from "@/lib/api";
import { useLiveSocket } from "@/hooks/useLiveSocket";
import { LiveChat } from "@/components/LiveChat";

/**
 * The live chat in its own window (from the chat's Pop out button), for
 * listeners and the host. Just the chat, sized to the window.
 */
const NO_HANDLERS = {};

export default function ChatPopoutPage() {
  const params = useParams<{ hostname: string }>();
  const slug = String(params?.hostname ?? "");
  const [station, setStation] = React.useState<PublicStationDetail | null>(null);
  const [failed, setFailed] = React.useState(false);

  const load = React.useCallback(() => {
    api.stations
      .getByHostname(slug)
      .then(setStation)
      .catch(() => setFailed(true));
  }, [slug]);
  React.useEffect(() => {
    load();
    // Picks up a live that starts while the window is open
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, [load]);

  const sessionId = station?.currentSession?.id ?? null;
  // Keeps this window connected, so messages arrive straight away
  useLiveSocket(sessionId, NO_HANDLERS);

  React.useEffect(() => {
    if (station) document.title = `Chat · ${station.stationName}`;
  }, [station]);

  return (
    <main className="h-[100dvh] bg-zinc-950 text-zinc-100">
      {failed ? (
        <p className="p-6 text-center text-sm text-zinc-400">Couldn&apos;t find this station.</p>
      ) : !station ? null : !sessionId ? (
        <p className="p-6 text-center text-sm text-zinc-400">{station.stationName} isn&apos;t live right now.</p>
      ) : (
        <LiveChat sessionId={sessionId} slug={slug} popout />
      )}
    </main>
  );
}
