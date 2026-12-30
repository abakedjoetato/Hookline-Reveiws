"use client";

import * as React from "react";
import { Loader2, Pause, Play, Radio, Volume2 } from "lucide-react";
import { ONAIR_EVENT } from "@/hooks/useLiveSocket";

/**
 * Station page: the live's audio when the host streams on TheQueue instead of
 * TikTok or Twitch. Shows only while they're on air. Nothing downloads until
 * the listener presses play.
 */
/** Whether the host is streaming this live on TheQueue right now (updates live) */
export function useOnSiteAudio(sessionId: string | null, initialOnAir: boolean) {
  const [onAir, setOnAir] = React.useState(initialOnAir);
  React.useEffect(() => setOnAir(initialOnAir), [initialOnAir]);
  React.useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent<{ sessionId: string; onAir: boolean }>).detail;
      if (sessionId && d?.sessionId === sessionId) setOnAir(Boolean(d.onAir));
    };
    window.addEventListener(ONAIR_EVENT, on);
    return () => window.removeEventListener(ONAIR_EVENT, on);
  }, [sessionId]);
  return onAir;
}

export function ListenLive({
  sessionId,
  onAir,
  expected = false,
  hostName,
}: {
  sessionId: string;
  onAir: boolean;
  /** The host streams here, but hasn't started yet: say it's starting soon */
  expected?: boolean;
  hostName: string;
}) {
  const [playing, setPlaying] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [volume, setVolume] = React.useState(1);
  const [error, setError] = React.useState<string | null>(null);
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const wantRef = React.useRef(false);
  const retriesRef = React.useRef(0);

  const connect = React.useCallback(() => {
    const a = audioRef.current;
    if (!a) return;
    setLoading(true);
    setError(null);
    // A fresh request each time, so it always starts at the live moment
    a.src = `/api/v1/live-sessions/${sessionId}/live-audio?t=${Date.now()}`;
    a.volume = volume;
    void a.play().catch(() => {
      setLoading(false);
      setPlaying(false);
      wantRef.current = false;
      setError("Press play to listen.");
    });
  }, [sessionId, volume]);

  const disconnect = React.useCallback(() => {
    const a = audioRef.current;
    wantRef.current = false;
    setPlaying(false);
    setLoading(false);
    if (a) {
      a.pause();
      a.removeAttribute("src");
      a.load();
    }
  }, []);

  // Off air: stop downloading
  React.useEffect(() => {
    if (!onAir) disconnect();
  }, [onAir, disconnect]);
  React.useEffect(() => () => disconnect(), [disconnect]);

  const toggle = () => {
    if (playing || loading) {
      disconnect();
    } else {
      wantRef.current = true;
      retriesRef.current = 0;
      connect();
    }
  };

  // The stream dropped (network blip, host reconnecting): try again a few times
  const retry = () => {
    if (!wantRef.current || !onAir) return;
    if (retriesRef.current >= 5) {
      disconnect();
      setError("The stream stopped. Press play to try again.");
      return;
    }
    retriesRef.current += 1;
    setLoading(true);
    setTimeout(() => wantRef.current && connect(), 1500 * retriesRef.current);
  };

  if (!onAir) {
    if (!expected) return null;
    return (
      <section
        aria-label="Listen live"
        className="flex items-center gap-4 rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4"
      >
        <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-zinc-800 text-zinc-400">
          <Radio className="h-6 w-6" />
        </div>
        <div>
          <p className="text-sm font-bold text-zinc-100">Streaming on TheQueue</p>
          <p className="text-xs text-zinc-400">{hostName}&apos;s audio starts here soon. The player appears by itself.</p>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Listen live"
      className="flex flex-wrap items-center gap-4 rounded-2xl border border-rose-500/40 bg-gradient-to-r from-rose-500/15 via-zinc-900/60 to-zinc-900/60 p-4"
    >
      <button
        type="button"
        onClick={toggle}
        aria-label={playing ? "Stop listening" : "Listen live"}
        className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-rose-500 text-white shadow-lg shadow-rose-500/30 hover:bg-rose-400"
      >
        {loading ? (
          <Loader2 className="h-6 w-6 animate-spin" />
        ) : playing ? (
          <Pause className="h-6 w-6" />
        ) : (
          <Play className="h-6 w-6 translate-x-0.5" />
        )}
      </button>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-sm font-bold text-zinc-50">
          <span className="relative flex h-2 w-2">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75" />
            <span className="relative inline-flex h-2 w-2 rounded-full bg-rose-500" />
          </span>
          Live on TheQueue
          <Radio className="h-4 w-4 text-rose-300" />
        </p>
        <p className="text-xs text-zinc-400">
          {error ?? (playing ? `Listening to ${hostName}` : `${hostName} is streaming here. Press play to listen.`)}
        </p>
      </div>
      <label className="flex items-center gap-2 text-zinc-400">
        <Volume2 className="h-4 w-4" />
        <span className="sr-only">Volume</span>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={volume}
          onChange={(e) => {
            const v = Number(e.target.value);
            setVolume(v);
            if (audioRef.current) audioRef.current.volume = v;
          }}
          className="w-24 accent-rose-500"
        />
      </label>
      <audio
        ref={audioRef}
        preload="none"
        onPlaying={() => {
          setPlaying(true);
          setLoading(false);
          retriesRef.current = 0;
        }}
        onWaiting={() => setLoading(true)}
        onError={retry}
        onEnded={retry}
      />
    </section>
  );
}
