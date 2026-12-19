"use client";

import React from "react";

/** Query parts a storage service adds when it signs a link; they change every time */
const SIGNING_PARAM = /^x-(amz|goog)-/i;

/**
 * What a picture link points at, leaving out the signature. The site signs
 * each artwork link again every time the queue refreshes, so two links can
 * differ only in their signature and still show the same picture.
 */
export function pictureIdentity(src: string): string {
  const q = src.indexOf("?");
  if (q < 0) return src;
  const kept = src
    .slice(q + 1)
    .split("&")
    .filter(
      (part) =>
        part &&
        !SIGNING_PARAM.test(decodeURIComponent(part.split("=")[0] || "")),
    );
  return kept.length ? `${src.slice(0, q)}?${kept.join("&")}` : src.slice(0, q);
}

/**
 * Song artwork that tries each source in turn (the song's own art, then the
 * site's default art) and shows `fallback` when none load. Starts over when
 * the pictures change, so one song's broken art never hides the next song's.
 *
 * A freshly signed link to the same picture keeps the picture already on
 * screen, so pages that refresh every few seconds don't reload (and flash)
 * every image. If the link on screen stops working, the newest one is tried.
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
  const fresh = sources.filter((s): s is string => Boolean(s));
  const ids = fresh.map(pictureIdentity);
  const key = ids.join("|");

  // The link each picture is showing with, kept while only its signature changes
  const shown = React.useRef(new Map<string, string>());
  const [, redraw] = React.useReducer((n: number) => n + 1, 0);
  const list = fresh.map((src, i) => {
    const kept = shown.current.get(ids[i]);
    if (kept) return kept;
    shown.current.set(ids[i], src);
    return src;
  });
  for (const id of Array.from(shown.current.keys())) {
    if (!ids.includes(id)) shown.current.delete(id);
  }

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
        // An older link to this picture may have run out: try the newest first
        const newest = fresh[index];
        if (newest && newest !== src && ids[index] === pictureIdentity(src)) {
          shown.current.set(ids[index], newest);
          redraw();
          return;
        }
        onSourceError?.(src);
        setIndex((i) => i + 1);
      }}
    />
  );
}
