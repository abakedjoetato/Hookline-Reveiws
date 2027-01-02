"use client";

import * as React from "react";
import type { detectTrackLink } from "@platform/validation";

export interface Embed {
  src: string;
  kind: "youtube" | "soundcloud";
}

/** The in-panel player for a link song, when its site allows full plays */
export function embedFor(link: ReturnType<typeof detectTrackLink>): Embed | null {
  if (!link?.embedUrl) return null;
  if (link.platform === "YOUTUBE" || link.platform === "YOUTUBE_MUSIC") {
    const id = link.externalId;
    if (!/^[\w-]{6,20}$/.test(id)) return null;
    const origin = typeof window === "undefined" ? "" : `&origin=${encodeURIComponent(window.location.origin)}`;
    return {
      src: `${YOUTUBE}/embed/${encodeURIComponent(id)}?rel=0&playsinline=1&enablejsapi=1${origin}`,
      kind: "youtube",
    };
  }
  if (link.platform === "SOUNDCLOUD" && link.embedUrl.startsWith(`${SOUNDCLOUD}/player/`)) {
    return { src: link.embedUrl, kind: "soundcloud" };
  }
  return null;
}

const YOUTUBE = "https://www.youtube-nocookie.com";
const SOUNDCLOUD = "https://w.soundcloud.com";
const SOUNDCLOUD_EVENTS = ["play", "pause", "finish", "playProgress", "seek"];

/**
 * Drives YouTube's and SoundCloud's own players with TheQueue's controls.
 *
 * Both answer messages sent to their frame (it's what their official scripts
 * do underneath), so no outside script runs on this page. Until the player
 * answers, `connected` is false and the host uses the controls inside it.
 */
export function useEmbedPlayer(
  embed: Embed | null,
  on: { time: (seconds: number, playing: boolean) => void; ended: () => void },
) {
  const frame = React.useRef<HTMLIFrameElement | null>(null);
  const [connected, setConnected] = React.useState(false);
  const [playing, setPlaying] = React.useState(false);
  const [buffering, setBuffering] = React.useState(false);
  const [duration, setDuration] = React.useState(0);
  // The last time it reported, and when, so the playhead moves smoothly in between
  const clock = React.useRef({ at: 0, seen: 0, playing: false });
  const onRef = React.useRef(on);
  onRef.current = on;
  const src = embed?.src ?? null;
  const kind = embed?.kind ?? null;
  const origin = kind === "youtube" ? YOUTUBE : SOUNDCLOUD;

  const post = React.useCallback(
    (message: unknown) => frame.current?.contentWindow?.postMessage(JSON.stringify(message), origin),
    [origin],
  );

  React.useEffect(() => {
    setConnected(false);
    setPlaying(false);
    setBuffering(false);
    setDuration(0);
    clock.current = { at: 0, seen: 0, playing: false };
    if (!src || !kind) return;
    let answered = false;
    const answer = () => {
      answered = true;
      setConnected(true);
    };
    const tick = (at: number) => {
      clock.current = { ...clock.current, at, seen: performance.now() };
      onRef.current.time(at, clock.current.playing);
    };
    const moving = (is: boolean) => {
      // Hold the time reached so far, so a pause doesn't jump back
      const c = clock.current;
      const at = c.playing ? c.at + (performance.now() - c.seen) / 1000 : c.at;
      clock.current = { at, seen: performance.now(), playing: is };
      setPlaying(is);
    };

    const fromYouTube = (m: { event?: string; info?: unknown }) => {
      if (m.event === "onReady" || m.event === "initialDelivery" || m.event === "infoDelivery") answer();
      const info = m.info && typeof m.info === "object" ? (m.info as Record<string, unknown>) : null;
      if (!info) return;
      if (typeof info.duration === "number" && info.duration > 0) setDuration(info.duration);
      if (typeof info.playerState === "number") {
        // 0 ended, 1 playing, 2 paused, 3 loading more
        const state = info.playerState;
        const was = clock.current.playing;
        setBuffering(state === 3);
        if (state !== 3) moving(state === 1);
        if (state === 0 && was) onRef.current.ended();
      }
      if (typeof info.currentTime === "number") tick(info.currentTime);
    };
    const fromSoundCloud = (m: { method?: string; value?: unknown }) => {
      if (m.method === "ready") {
        answer();
        for (const value of SOUNDCLOUD_EVENTS) post({ method: "addEventListener", value });
        post({ method: "getDuration" });
      } else if (m.method === "getDuration" && typeof m.value === "number") {
        setDuration(m.value / 1000);
      } else if (m.method === "play") {
        moving(true);
        post({ method: "getDuration" });
      } else if (m.method === "pause") {
        moving(false);
      } else if (m.method === "finish") {
        moving(false);
        onRef.current.ended();
      } else if (m.method === "playProgress" || m.method === "seek") {
        const at = (m.value as { currentPosition?: unknown } | null)?.currentPosition;
        if (typeof at === "number") tick(at / 1000);
      }
    };

    const onMessage = (e: MessageEvent) => {
      if (e.origin !== origin || e.source !== frame.current?.contentWindow) return;
      try {
        const m = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
        if (!m || typeof m !== "object") return;
        if (kind === "youtube") fromYouTube(m);
        else fromSoundCloud(m);
      } catch {
        /* not a message for us */
      }
    };
    window.addEventListener("message", onMessage);
    // YouTube starts reporting once it's told someone is listening
    let tries = 0;
    const hello = setInterval(() => {
      if (answered || ++tries > 60) return clearInterval(hello);
      if (kind === "youtube") post({ event: "listening", id: "thequeue", channel: "widget" });
    }, 500);
    return () => {
      window.removeEventListener("message", onMessage);
      clearInterval(hello);
    };
  }, [src, kind, origin, post]);

  return React.useMemo(() => {
    const youtube = (func: string, ...args: unknown[]) => post({ event: "command", func, args });
    const isYouTube = kind === "youtube";
    return {
      frame,
      connected,
      playing,
      buffering,
      duration,
      getTime: () => {
        const c = clock.current;
        return c.playing ? c.at + Math.min(1, (performance.now() - c.seen) / 1000) : c.at;
      },
      play: () => (isYouTube ? youtube("playVideo") : post({ method: "play" })),
      pause: () => (isYouTube ? youtube("pauseVideo") : post({ method: "pause" })),
      seek: (seconds: number) => {
        clock.current = { ...clock.current, at: seconds, seen: performance.now() };
        if (isYouTube) youtube("seekTo", seconds, true);
        else post({ method: "seekTo", value: Math.round(seconds * 1000) });
      },
      setVolume: (level: number) => {
        const percent = Math.round(level * 100);
        if (!isYouTube) return post({ method: "setVolume", value: percent });
        youtube("setVolume", percent);
        youtube(percent === 0 ? "mute" : "unMute");
      },
    };
  }, [kind, connected, playing, buffering, duration, post]);
}
