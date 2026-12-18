"use client";

import React from "react";

/**
 * Song artwork that tries each source in turn (the song's own art, then the
 * site's default art) and shows `fallback` when none load. Starts over when
 * the sources change, so one song's broken art never hides the next song's.
 */
export function SongArt({
  sources,
  fallback,
  className = "",
  style,
  onSourceError,
}: {
  sources: Array<string | null | undefined>;
  fallback: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
  /** Told which picture failed, so the caller can fetch a fresh link for it */
  onSourceError?: (src: string) => void;
}) {
  const list = sources.filter((s): s is string => Boolean(s));
  const key = list.join("|");
  const [index, setIndex] = React.useState(0);
  React.useEffect(() => setIndex(0), [key]);
  const src = list[index];
  if (!src) return <>{fallback}</>;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={src}
      src={src}
      alt=""
      className={className}
      style={style}
      onError={() => {
        onSourceError?.(src);
        setIndex((i) => i + 1);
      }}
    />
  );
}
