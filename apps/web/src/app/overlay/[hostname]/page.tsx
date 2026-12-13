"use client";

import * as React from "react";
import { useParams, useSearchParams } from "next/navigation";
import { Music } from "lucide-react";
import { api } from "@/lib/api";

/**
 * Stream overlay for OBS (browser source). Just a card: artwork, song and
 * artist for whatever the host is playing, or "Waiting for tracks" when
 * nothing is loaded. Transparent page, no site menus.
 *
 *   /overlay/<station>                 wide card (default)
 *   /overlay/<station>?layout=square   square card, art on top
 *
 * Artwork: the song's own art, else the default set in Admin → Customization,
 * else a built-in placeholder.
 */

interface OverlayData {
  stationName: string;
  isLive: boolean;
  nowPlaying: {
    id: string;
    songName: string;
    artistName: string;
    artworkUrl?: string | null;
  } | null;
  defaultArtworkUrl?: string | null;
}

const POLL_MS = 3000;

export default function StationOverlayPage() {
  const params = useParams();
  const searchParams = useSearchParams();
  const hostname = (params?.hostname as string)?.toLowerCase().trim();
  const layout =
    searchParams.get("layout") === "square" || searchParams.get("aspect") === "1:1" ? "square" : "wide";

  const [data, setData] = React.useState<OverlayData | null>(null);
  const [error, setError] = React.useState<string | null>(null);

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
    const t = setInterval(load, POLL_MS);
    return () => {
      alive = false;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hostname]);

  const song = data?.nowPlaying ?? null;

  return (
    <>
      {/* OBS shows the page over the stream, so it must be see-through */}
      <style>{`html,body{background:transparent!important;margin:0;overflow:hidden}`}</style>

      {error ? (
        <div className="p-4 font-sans">
          <p className="inline-block rounded-lg bg-black/80 px-3 py-2 text-sm text-red-300">
            Overlay: {error}. Check the link in your host console.
          </p>
        </div>
      ) : (
        <div className="p-4 font-sans">
          {song ? (
            <SongCard
              key={song.id}
              layout={layout}
              songName={song.songName}
              artistName={song.artistName}
              artwork={[song.artworkUrl, data?.defaultArtworkUrl].filter((u): u is string => Boolean(u))}
            />
          ) : data ? (
            <SongCard
              key="waiting"
              layout={layout}
              songName="Waiting for tracks"
              artistName={data.stationName}
              artwork={data.defaultArtworkUrl ? [data.defaultArtworkUrl] : []}
              muted
            />
          ) : null}
        </div>
      )}
    </>
  );
}

function SongCard({
  layout,
  songName,
  artistName,
  artwork,
  muted = false,
}: {
  layout: "wide" | "square";
  songName: string;
  artistName: string;
  /** Images to try in order; the placeholder shows if none load. */
  artwork: string[];
  /** The idle "Waiting for tracks" card: a little quieter than a playing song. */
  muted?: boolean;
}) {
  // Each new song mounts a fresh card (keyed by entry), so it animates in
  const [shown, setShown] = React.useState(false);
  React.useEffect(() => {
    const t = requestAnimationFrame(() => setShown(true));
    return () => cancelAnimationFrame(t);
  }, []);

  const enter = `transition-all duration-500 ease-out ${shown ? (muted ? "opacity-90" : "opacity-100") + " translate-y-0" : "opacity-0 translate-y-3"}`;
  const titleTone = muted ? "text-zinc-200" : "text-white";

  if (layout === "square") {
    return (
      <div className={`w-72 overflow-hidden rounded-2xl bg-zinc-950/85 shadow-2xl ring-1 ring-white/10 backdrop-blur-md ${enter}`}>
        <Artwork sources={artwork} className="aspect-square w-full" iconSize="h-16 w-16" />
        <div className="px-4 py-3">
          <p className={`text-lg font-extrabold leading-tight ${titleTone} line-clamp-2`}>{songName}</p>
          <p className="mt-0.5 truncate text-sm font-medium text-zinc-300">{artistName}</p>
        </div>
      </div>
    );
  }

  return (
    <div className={`flex w-[30rem] max-w-full items-center gap-4 rounded-2xl bg-zinc-950/85 p-3 pr-6 shadow-2xl ring-1 ring-white/10 backdrop-blur-md ${enter}`}>
      <Artwork sources={artwork} className="h-24 w-24 shrink-0 rounded-xl" iconSize="h-10 w-10" />
      <div className="min-w-0">
        <p className={`text-xl font-extrabold leading-tight ${titleTone} line-clamp-2`}>{songName}</p>
        <p className="mt-1 truncate text-base font-medium text-zinc-300">{artistName}</p>
      </div>
    </div>
  );
}

/** Tries each image in turn and falls back to a placeholder if none load. */
function Artwork({ sources, className, iconSize }: { sources: string[]; className: string; iconSize: string }) {
  const [index, setIndex] = React.useState(0);
  const src = sources[index];

  if (!src) {
    return (
      <div className={`${className} flex items-center justify-center bg-gradient-to-br from-violet-600 to-indigo-800`}>
        <Music className={`${iconSize} text-white/85`} aria-hidden />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className={`${className} object-cover bg-zinc-900`} onError={() => setIndex((i) => i + 1)} />
  );
}
