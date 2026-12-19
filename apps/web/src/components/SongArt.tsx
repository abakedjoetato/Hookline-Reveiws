"use client";

import React from "react";

/** Query parts a storage service adds when it signs a link; they change every time */
const SIGNING_PARAM = /^x-(amz|goog)-/i;

/** Waits before trying a picture that didn't load again (then the next source stays) */
const RETRY_DELAYS_MS = [2_000, 6_000];

const RETRY_MARK = /[?&]retry=\d+$/;

/**
 * What a picture link points at, leaving out the signature. Older links were
 * signed again every time the queue refreshed, so two links can differ only
 * in their signature and still show the same picture.
 */
export function pictureIdentity(src: string): string {
  const plain = src.replace(RETRY_MARK, "");
  const q = plain.indexOf("?");
  if (q < 0) return plain;
  const kept = plain
    .slice(q + 1)
    .split("&")
    .filter(
      (part) =>
        part &&
        !SIGNING_PARAM.test(decodeURIComponent(part.split("=")[0] || "")),
    );
  return kept.length ? `${plain.slice(0, q)}?${kept.join("&")}` : plain.slice(0, q);
}

/** The same link with a marker that makes the browser fetch it again */
function retryLink(src: string, attempt: number) {
  const plain = src.replace(RETRY_MARK, "");
  return `${plain}${plain.includes("?") ? "&" : "?"}retry=${attempt}`;
}

/**
 * Song artwork that tries each source in turn (the song's own art, then the
 * site's default art) and shows `fallback` when none load. Starts over when
 * the pictures change, so one song's broken art never hides the next song's.
 *
 * A picture that fails to load is tried again after 2 and 6 seconds (the
 * next source shows meanwhile), and at once whenever a new link to it
 * arrives, so one slow load never leaves a song on the default art for good.
 *
 * A freshly signed link to the same picture keeps the picture already on
 * screen, so pages that refresh don't reload (and flash) every image.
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
  // Pictures that failed: the link that failed (without retry marks) and retries made
  const failed = React.useRef(new Map<string, { link: string; tries: number }>());
  const [, redraw] = React.useReducer((n: number) => n + 1, 0);
  const [index, setIndex] = React.useState(0);
  const timer = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const list = fresh.map((src, i) => {
    const kept = shown.current.get(ids[i]);
    if (kept) return kept;
    shown.current.set(ids[i], src);
    return src;
  });
  for (const id of Array.from(shown.current.keys())) {
    if (!ids.includes(id)) {
      shown.current.delete(id);
      failed.current.delete(id);
    }
  }

  // New pictures: start from the first one again
  React.useEffect(() => {
    setIndex(0);
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
  }, [key]);
  React.useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  // A new link arrived for a picture that failed: go back to it straight away
  const backTo = fresh.findIndex((src, i) => {
    const f = failed.current.get(ids[i]);
    return Boolean(f && i < index && src !== f.link);
  });
  React.useEffect(() => {
    if (backTo < 0) return;
    const id = ids[backTo];
    shown.current.set(id, fresh[backTo]);
    failed.current.delete(id);
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setIndex(backTo);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [backTo, fresh[backTo]]);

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
      onLoad={() => failed.current.delete(ids[index])}
      onError={() => {
        const id = ids[index];
        // An older link to this picture may have run out: try the newest first
        const newest = fresh[index];
        if (newest && newest !== src && !RETRY_MARK.test(src) && id === pictureIdentity(src)) {
          shown.current.set(id, newest);
          redraw();
          return;
        }
        onSourceError?.(src);
        const tries = failed.current.get(id)?.tries ?? 0;
        const link = src.replace(RETRY_MARK, "");
        failed.current.set(id, { link: fresh[index] ?? link, tries });
        const at = index;
        setIndex((i) => i + 1);
        // Try this picture again shortly (the next source shows meanwhile)
        const delay = RETRY_DELAYS_MS[tries];
        if (delay === undefined) return;
        if (timer.current) clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          timer.current = null;
          const f = failed.current.get(id);
          if (!f) return;
          shown.current.set(id, retryLink(f.link, tries + 1));
          failed.current.set(id, { link: f.link, tries: tries + 1 });
          setIndex(at);
        }, delay);
      }}
    />
  );
}
