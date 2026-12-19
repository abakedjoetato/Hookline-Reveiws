"use client";

import * as React from "react";
import { useParams, useSearchParams } from "next/navigation";
import type { OverlayAlert } from "@platform/types";
import { api } from "@/lib/api";
import { OVERLAY_STYLES, type OverlayStyle } from "@/lib/overlay-styles";
import { AlertPopup, WIDGET_KEYFRAMES, playChime } from "@/components/overlay/StreamWidgets";
import { useLiveNudge } from "@/hooks/useLiveNudge";

/**
 * Alerts overlay for OBS: pops up when someone tips or buys a priority spot.
 *
 *   /overlay/<station>/alerts?style=glass|aurora|visualizer|neon|vinyl|chrome
 *   &amount=0 hides amounts   &sound=0 no chime   &seconds=4..15 (default 7)
 */
const POLL_MS = 3000;

export default function AlertsOverlayPage() {
  const params = useParams();
  const q = useSearchParams();
  const hostname = (params?.hostname as string)?.toLowerCase().trim();
  const styleParam = q.get("style") as OverlayStyle | null;
  const style: OverlayStyle = OVERLAY_STYLES.some((s) => s.id === styleParam) ? styleParam! : "glass";
  const showAmount = q.get("amount") !== "0";
  const sound = q.get("sound") !== "0";
  const seconds = Math.min(15, Math.max(4, Number(q.get("seconds")) || 7));

  const [queue, setQueue] = React.useState<OverlayAlert[]>([]);
  const [current, setCurrent] = React.useState<OverlayAlert | null>(null);
  const [leaving, setLeaving] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const seen = React.useRef(new Set<string>());
  // Live messages: a paid song shows its alert at once (tips still come on the next check)
  const [liveId, setLiveId] = React.useState<string | null>(null);
  const loadRef = React.useRef<() => void>(() => {});
  useLiveNudge(liveId, () => loadRef.current());

  // Poll for new alerts, carrying the server's clock forward so none are missed or repeated
  React.useEffect(() => {
    if (!hostname) return;
    let alive = true;
    let since: string | undefined;
    const load = () =>
      api.overlays
        .getAlerts(hostname, since)
        .then((r) => {
          if (!alive) return;
          since = r.now;
          setLiveId(r.liveSessionId ?? null);
          setError(null);
          const fresh = r.alerts.filter((a) => !seen.current.has(a.id));
          fresh.forEach((a) => seen.current.add(a.id));
          if (fresh.length) setQueue((q) => [...q, ...fresh]);
        })
        .catch((err: any) => {
          if (alive && err?.status === 404) setError("Station not found");
        });
    load();
    loadRef.current = load;
    const t = setInterval(load, POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [hostname]);

  // Show one at a time
  React.useEffect(() => {
    if (current || queue.length === 0) return;
    const [next, ...rest] = queue;
    setQueue(rest);
    setLeaving(false);
    setCurrent(next);
    if (sound) playChime(next.kind);
  }, [queue, current, sound]);

  React.useEffect(() => {
    if (!current) return;
    const out = setTimeout(() => setLeaving(true), seconds * 1000);
    const done = setTimeout(() => setCurrent(null), seconds * 1000 + 650);
    return () => {
      clearTimeout(out);
      clearTimeout(done);
    };
  }, [current, seconds]);

  return (
    <>
      <style>{`html,body{background:transparent!important;margin:0;overflow:hidden}${WIDGET_KEYFRAMES}`}</style>
      {error ? (
        <div className="p-4 font-sans">
          <p className="inline-block rounded-lg bg-black/80 px-3 py-2 text-sm text-red-300">
            Alerts overlay: {error}. Check the link in your host console.
          </p>
        </div>
      ) : (
        <div className="p-5">
          {current && <AlertPopup key={current.id} alert={current} style={style} showAmount={showAmount} leaving={leaving} />}
        </div>
      )}
    </>
  );
}
