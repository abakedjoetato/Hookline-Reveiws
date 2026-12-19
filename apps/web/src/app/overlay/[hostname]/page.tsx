"use client";

import * as React from "react";
import { useParams, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { OVERLAY_STYLES, type OverlayStyle, tierHex } from "@/lib/overlay-styles";
import { OverlayCard, OVERLAY_KEYFRAMES, type OverlayLayout } from "@/components/overlay/OverlayCard";
import { useLiveNudge } from "@/hooks/useLiveNudge";

/**
 * Stream overlay for OBS (browser source): a card with the artwork, song,
 * artist and priority tier of whatever the host has loaded, or "Waiting for
 * tracks" when nothing is. Transparent page, no site menus.
 *
 *   /overlay/<station>?layout=wide|square&style=glass|aurora|visualizer|neon|vinyl|chrome
 *   &tier=0 hides the priority badge
 */

interface OverlayData {
  liveSessionId?: string | null;
  stationName: string;
  isLive: boolean;
  nowPlaying: {
    id: string;
    songName: string;
    artistName: string;
    artworkUrl?: string | null;
    isPriority?: boolean;
    tierName?: string | null;
    colorSlot?: string;
  } | null;
  defaultArtworkUrl?: string | null;
  theme?: { accentColor?: string };
}

const POLL_MS = 3000;

export default function StationOverlayPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const hostname = (params?.hostname as string)?.toLowerCase().trim();
  const layout: OverlayLayout =
    searchParams.get("layout") === "square" || searchParams.get("aspect") === "1:1" ? "square" : "wide";
  const styleParam = searchParams.get("style") as OverlayStyle | null;
  const style: OverlayStyle = OVERLAY_STYLES.some((s) => s.id === styleParam) ? styleParam! : "glass";
  const showTier = searchParams.get("tier") !== "0";

  const [data, setData] = React.useState<OverlayData | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  // Live messages: update the moment the host changes songs (polling stays as a backup)
  const loadRef = React.useRef<() => void>(() => {});
  const liveConnected = useLiveNudge(data?.liveSessionId ?? null, () => loadRef.current());

  React.useEffect(() => {
    if (!hostname) return;
    let alive = true;
    const load = () =>
      api.overlays
        .getByStation(hostname)
        .then((d: any) => {
          if (!alive) return;
          setData(d);
          setError(null);
        })
        .catch((err: any) => {
          // Keep showing the last song through a brief network blip
          if (alive && !data) setError(err?.status === 404 ? "Station not found" : null);
        });
    load();
    loadRef.current = load;
    const t = setInterval(load, liveConnected ? POLL_MS * 5 : POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostname, liveConnected]);

  const song = data?.nowPlaying ?? null;
  const fallbackAccent = data?.theme?.accentColor || "#8b5cf6";

  return (
    <>
      {/* OBS shows the page over the stream, so it must be see-through */}
      <style>{`html,body{background:transparent!important;margin:0;overflow:hidden}${OVERLAY_KEYFRAMES}`}</style>

      {error ? (
        <div className="p-4 font-sans">
          <p className="inline-block rounded-lg bg-black/80 px-3 py-2 text-sm text-red-300">
            Overlay: {error}. Check the link in your host console.
          </p>
        </div>
      ) : (
        <div className="p-5">
          {song ? (
            <OverlayCard
              key={song.id}
              style={style}
              layout={layout}
              songName={song.songName}
              artistName={song.artistName}
              tier={
                showTier
                  ? {
                      name: song.isPriority ? song.tierName || "Priority" : "Free line",
                      color: song.isPriority ? tierHex(song.colorSlot) : "#a1a1aa",
                      priority: Boolean(song.isPriority),
                    }
                  : null
              }
              accent={song.isPriority ? tierHex(song.colorSlot) : fallbackAccent}
              artwork={[song.artworkUrl, data?.defaultArtworkUrl].filter((u): u is string => Boolean(u))}
            />
          ) : data ? (
            <OverlayCard
              key="waiting"
              style={style}
              layout={layout}
              songName="Waiting for tracks"
              artistName={data.stationName}
              tier={null}
              accent={fallbackAccent}
              artwork={data.defaultArtworkUrl ? [data.defaultArtworkUrl] : []}
              idle
            />
          ) : null}
        </div>
      )}
    </>
  );
}
