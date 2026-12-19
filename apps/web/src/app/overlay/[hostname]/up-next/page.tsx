"use client";

import * as React from "react";
import { useParams, useSearchParams } from "next/navigation";
import type { OverlayUpNextResponse } from "@platform/types";
import { api } from "@/lib/api";
import { OVERLAY_STYLES, type OverlayStyle } from "@/lib/overlay-styles";
import { UpNextList, WIDGET_KEYFRAMES } from "@/components/overlay/StreamWidgets";
import { useLiveNudge } from "@/hooks/useLiveNudge";

/**
 * Up next overlay for OBS: the next few songs after the one in the player.
 *
 *   /overlay/<station>/up-next?style=…&count=1..5 (default 3)&tier=0 hides tiers
 */
const POLL_MS = 4000;

export default function UpNextOverlayPage() {
  const params = useParams();
  const q = useSearchParams();
  const hostname = (params?.hostname as string)?.toLowerCase().trim();
  const styleParam = q.get("style") as OverlayStyle | null;
  const style: OverlayStyle = OVERLAY_STYLES.some((s) => s.id === styleParam) ? styleParam! : "glass";
  const count = Math.min(5, Math.max(1, Number(q.get("count")) || 3));
  const showTier = q.get("tier") !== "0";

  const [data, setData] = React.useState<OverlayUpNextResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  // Live messages: update the moment the host changes songs (polling stays as a backup)
  const loadRef = React.useRef<() => void>(() => {});
  const liveConnected = useLiveNudge(data?.liveSessionId ?? null, () => loadRef.current());

  React.useEffect(() => {
    if (!hostname) return;
    let alive = true;
    const load = () =>
      api.overlays
        .getUpNext(hostname, count)
        .then((d) => {
          if (!alive) return;
          setData(d);
          setError(null);
        })
        .catch((err: any) => {
          if (alive && err?.status === 404) setError("Station not found");
        });
    load();
    loadRef.current = load;
    const t = setInterval(load, liveConnected ? POLL_MS * 5 : POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [hostname, count, liveConnected]);

  const site = typeof window !== "undefined" ? window.location.host : "thequeue.live";
  return (
    <>
      <style>{`html,body{background:transparent!important;margin:0;overflow:hidden}${WIDGET_KEYFRAMES}`}</style>
      {error ? (
        <div className="p-4 font-sans">
          <p className="inline-block rounded-lg bg-black/80 px-3 py-2 text-sm text-red-300">
            Up next overlay: {error}. Check the link in your host console.
          </p>
        </div>
      ) : data?.isLive ? (
        <div className="p-5">
          <UpNextList
            // Re-animate the rows only when the order changes
            key={data.items.map((i) => i.id).join(",")}
            items={data.items}
            style={style}
            showTier={showTier}
            waiting={data.waiting}
            emptyText={`Queue's open! Send your song at ${site}/${hostname}`}
            defaultArtworkUrl={data.defaultArtworkUrl}
          />
        </div>
      ) : null}
    </>
  );
}
