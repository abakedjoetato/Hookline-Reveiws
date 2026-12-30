"use client";

import * as React from "react";
import { io, type Socket } from "socket.io-client";
import { readOnAirPrefs, saveOnAirPrefs } from "./onAirPrefs";

/**
 * Streaming a live's audio on TheQueue, from the host's browser.
 *
 * The host's mic and this tab's own sound (the songs the console plays) are
 * mixed and sent over the live connection in small pieces; the server turns
 * them into the stream listeners hear on the station page. The mixing uses its
 * own audio engine, separate from the player, so it can never affect what the
 * host hears.
 */
export type OnAirStatus = "off" | "starting" | "on" | "reconnecting";

export interface OnAirStartOptions {
  micDeviceId?: string;
  /** Voice cleanup (noise suppression) on the mic; off for a mixer or soundboard line */
  micCleanup: boolean;
  /** A second input mixed in: a soundboard, mixer or audio interface (sent as is) */
  extraDeviceId?: string;
  includeSongs: boolean;
}

const MIME = "audio/webm;codecs=opus";

export function onAirSupported() {
  if (typeof window === "undefined") return false;
  return (
    !!navigator.mediaDevices?.getUserMedia &&
    typeof MediaRecorder !== "undefined" &&
    MediaRecorder.isTypeSupported?.(MIME) === true
  );
}

/** Whether this browser can share a tab's sound (Chrome and Edge on a computer) */
export function tabAudioSupported() {
  return typeof window !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia && !/Firefox|iPhone|iPad|Android/i.test(navigator.userAgent);
}

export function useOnAir(sessionId: string | null) {
  const [status, setStatus] = React.useState<OnAirStatus>("off");
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [startedAt, setStartedAt] = React.useState<number | null>(null);
  const [songsCaptured, setSongsCaptured] = React.useState(false);
  const [micMuted, setMicMuted] = React.useState(false);
  // A mute from before a refresh still holds
  React.useEffect(() => setMicMuted(readOnAirPrefs({ includeSongs: true }).micMuted), []);
  const [micLevel, setMicLevel] = React.useState(0);
  const [songLevel, setSongLevel] = React.useState(0);
  const [extraLevel, setExtraLevel] = React.useState(0);
  const [extraCaptured, setExtraCaptured] = React.useState(false);
  const [extraVolume, setExtraVolumeState] = React.useState(1);
  const [micVolume, setMicVolumeState] = React.useState(1);
  const [songVolume, setSongVolumeState] = React.useState(1);

  const socketRef = React.useRef<Socket | null>(null);
  const recorderRef = React.useRef<MediaRecorder | null>(null);
  const ctxRef = React.useRef<AudioContext | null>(null);
  const destRef = React.useRef<MediaStreamAudioDestinationNode | null>(null);
  const streamsRef = React.useRef<MediaStream[]>([]);
  const micGainRef = React.useRef<GainNode | null>(null);
  const songGainRef = React.useRef<GainNode | null>(null);
  const micMeterRef = React.useRef<AnalyserNode | null>(null);
  const songMeterRef = React.useRef<AnalyserNode | null>(null);
  const extraGainRef = React.useRef<GainNode | null>(null);
  const extraMeterRef = React.useRef<AnalyserNode | null>(null);
  const meterTimer = React.useRef<ReturnType<typeof setInterval> | null>(null);
  const sessionRef = React.useRef(sessionId);
  const stoppingRef = React.useRef(false);
  // Pieces sent but not yet received by the server, with when they were sent.
  // If the host's upload falls behind, the browser queues audio and the
  // stream drifts later and later: past a few seconds, the console drops the
  // queue and restarts the stream at the live moment.
  const pendingRef = React.useRef(new Map<number, number>());
  const seqRef = React.useRef(0);
  const catchingUpRef = React.useRef(false);
  const [caughtUpAt, setCaughtUpAt] = React.useState<number | null>(null);

  const startRecorder = React.useCallback(() => {
    const dest = destRef.current;
    const socket = socketRef.current;
    if (!dest || !socket) return;
    const old = recorderRef.current;
    if (old && old.state !== "inactive") old.stop();
    // A new recording on every (re)connect, so the server always gets the
    // stream's opening header first
    const rec = new MediaRecorder(dest.stream, { mimeType: MIME, audioBitsPerSecond: 128_000 });
    rec.ondataavailable = async (e) => {
      if (!e.data.size || !socket.connected || recorderRef.current !== rec || catchingUpRef.current) return;
      const data = await e.data.arrayBuffer();
      const seq = ++seqRef.current;
      pendingRef.current.set(seq, performance.now());
      socket.timeout(20_000).emit("onair.chunk", { sessionId: sessionRef.current, data }, () => {
        pendingRef.current.delete(seq);
      });
    };
    recorderRef.current = rec;
    rec.start(250);
  }, []);

  const cleanup = React.useCallback(() => {
    if (meterTimer.current) clearInterval(meterTimer.current);
    meterTimer.current = null;
    const rec = recorderRef.current;
    recorderRef.current = null;
    if (rec && rec.state !== "inactive") rec.stop();
    for (const s of streamsRef.current) for (const t of s.getTracks()) t.stop();
    streamsRef.current = [];
    void ctxRef.current?.close().catch(() => {});
    ctxRef.current = null;
    destRef.current = null;
    micGainRef.current = songGainRef.current = extraGainRef.current = null;
    micMeterRef.current = songMeterRef.current = extraMeterRef.current = null;
    const socket = socketRef.current;
    socketRef.current = null;
    if (socket) {
      socket.removeAllListeners();
      socket.disconnect();
    }
    setMicLevel(0);
    setSongLevel(0);
    setExtraLevel(0);
  }, []);

  const stop = React.useCallback(() => {
    stoppingRef.current = true;
    const socket = socketRef.current;
    if (socket?.connected && sessionRef.current) socket.emit("onair.stop", { sessionId: sessionRef.current });
    cleanup();
    setStatus("off");
    setStartedAt(null);
    setSongsCaptured(false);
    setExtraCaptured(false);
    setNotice(null);
  }, [cleanup]);

  /** The upload fell behind: drop what's queued and restart at the live moment */
  const catchUp = React.useCallback(async () => {
    const socket = socketRef.current;
    if (!socket || catchingUpRef.current || stoppingRef.current) return;
    catchingUpRef.current = true;
    const rec = recorderRef.current;
    recorderRef.current = null;
    if (rec && rec.state !== "inactive") rec.stop();
    // Let what's already on its way arrive (or give up on it)
    const until = performance.now() + 8_000;
    while (pendingRef.current.size && performance.now() < until && socket.connected) {
      await new Promise((r) => setTimeout(r, 200));
    }
    pendingRef.current.clear();
    if (stoppingRef.current || !socket.connected) {
      catchingUpRef.current = false;
      return;
    }
    const ack = await socket.emitWithAck("onair.start", { sessionId: sessionRef.current }).catch(() => null);
    catchingUpRef.current = false;
    if (ack?.success) {
      startRecorder();
      setCaughtUpAt(Date.now());
    }
  }, [startRecorder]);
  const catchUpRef = React.useRef(catchUp);
  catchUpRef.current = catchUp;

  const start = React.useCallback(
    async ({ micDeviceId, micCleanup, extraDeviceId, includeSongs }: OnAirStartOptions, forSessionId?: string | null) => {
      // Straight after Go live the new live's id isn't in the page yet
      if (forSessionId) sessionRef.current = forSessionId;
      const sid = sessionRef.current;
      if (!sid) return;
      const wsUrl = process.env.NEXT_PUBLIC_WS_URL;
      if (!wsUrl) {
        setError("Streaming on TheQueue isn't set up on this server yet.");
        return;
      }
      setError(null);
      setNotice(null);
      setStatus("starting");
      stoppingRef.current = false;
      try {
        const mic = await navigator.mediaDevices.getUserMedia({
          audio: {
            deviceId: micDeviceId ? { exact: micDeviceId } : undefined,
            echoCancellation: false,
            noiseSuppression: micCleanup,
            autoGainControl: false,
          },
        });
        streamsRef.current.push(mic);

        // A soundboard or mixer line: sent exactly as it comes in
        let extra: MediaStream | null = null;
        if (extraDeviceId) {
          try {
            extra = await navigator.mediaDevices.getUserMedia({
              audio: {
                deviceId: { exact: extraDeviceId },
                echoCancellation: false,
                noiseSuppression: false,
                autoGainControl: false,
                channelCount: 2,
              },
            });
            streamsRef.current.push(extra);
          } catch {
            extra = null;
            setNotice("The extra input couldn't be opened, so it isn't included. Check it's plugged in, then start again.");
          }
        }

        let tab: MediaStream | null = null;
        if (includeSongs) {
          try {
            tab = await navigator.mediaDevices.getDisplayMedia({
              video: true,
              audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
              // Chrome and Edge: offer this tab first, with its sound
              preferCurrentTab: true,
              selfBrowserSurface: "include",
              systemAudio: "exclude",
              surfaceSwitching: "exclude",
            } as DisplayMediaStreamOptions);
          } catch {
            tab = null;
          }
          if (tab) {
            streamsRef.current.push(tab);
            for (const v of tab.getVideoTracks()) v.stop();
            if (!tab.getAudioTracks().length) tab = null;
          }
          if (!tab) {
            setNotice(
              "The songs aren't included: when your browser asks, pick this tab and turn on \"Also share tab audio\". Listeners hear your mic only for now.",
            );
          }
        }

        const ctx = new AudioContext({ sampleRate: 48_000 });
        await ctx.resume().catch(() => {});
        ctxRef.current = ctx;
        const dest = ctx.createMediaStreamDestination();
        destRef.current = dest;
        // Mic and songs together can add up past full volume: a limiter keeps
        // the mix from distorting for listeners
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -3;
        limiter.knee.value = 2;
        limiter.ratio.value = 20;
        limiter.attack.value = 0.003;
        limiter.release.value = 0.25;
        limiter.connect(dest);

        const micGain = ctx.createGain();
        micGain.gain.value = micMuted ? 0 : micVolume;
        const micMeter = ctx.createAnalyser();
        micMeter.fftSize = 512;
        // The meter reads the mic before muting, so the host still sees it
        // pick up sound while muted
        const micSource = ctx.createMediaStreamSource(mic);
        micSource.connect(micMeter);
        micSource.connect(micGain);
        micGain.connect(limiter);
        micGainRef.current = micGain;
        micMeterRef.current = micMeter;

        if (tab) {
          const songGain = ctx.createGain();
          songGain.gain.value = songVolume;
          const songMeter = ctx.createAnalyser();
          songMeter.fftSize = 512;
          ctx.createMediaStreamSource(tab).connect(songGain);
          songGain.connect(songMeter);
          songGain.connect(limiter);
          songGainRef.current = songGain;
          songMeterRef.current = songMeter;
          // The host stopped sharing the tab from the browser's own bar
          tab.getAudioTracks()[0].addEventListener("ended", () => {
            setSongsCaptured(false);
            setNotice("You stopped sharing this tab's sound, so listeners hear your mic only. Stop and start again to add the songs back.");
          });
        }
        setSongsCaptured(Boolean(tab));

        if (extra) {
          const extraGain = ctx.createGain();
          extraGain.gain.value = extraVolume;
          const extraMeter = ctx.createAnalyser();
          extraMeter.fftSize = 512;
          ctx.createMediaStreamSource(extra).connect(extraGain);
          extraGain.connect(extraMeter);
          extraGain.connect(limiter);
          extraGainRef.current = extraGain;
          extraMeterRef.current = extraMeter;
        }
        setExtraCaptured(Boolean(extra));

        const buf = new Uint8Array(512);
        const level = (a: AnalyserNode | null) => {
          if (!a) return 0;
          a.getByteTimeDomainData(buf);
          let peak = 0;
          for (const v of buf) peak = Math.max(peak, Math.abs(v - 128));
          return Math.min(1, peak / 128);
        };
        meterTimer.current = setInterval(() => {
          setMicLevel(level(micMeterRef.current));
          setSongLevel(level(songMeterRef.current));
          setExtraLevel(level(extraMeterRef.current));
          // The engine must keep running, or listeners hear silence
          if (ctxRef.current && ctxRef.current.state !== "running") void ctxRef.current.resume().catch(() => {});
          // The oldest piece still on its way: over 3 s means the stream is falling behind
          let oldest = Infinity;
          for (const t of pendingRef.current.values()) oldest = Math.min(oldest, t);
          if (oldest !== Infinity && performance.now() - oldest > 3_000) void catchUpRef.current();
        }, 120);

        const socket = io(wsUrl, {
          withCredentials: true,
          transports: ["websocket", "polling"],
          reconnection: true,
          reconnectionAttempts: Infinity,
          reconnectionDelay: 1000,
          reconnectionDelayMax: 10_000,
          timeout: 8000,
        });
        socketRef.current = socket;
        socket.on("connect", async () => {
          const ack = await socket.emitWithAck("onair.start", { sessionId: sessionRef.current }).catch(() => null);
          if (!ack?.success) {
            setError(ack?.message || "Couldn't start streaming");
            stop();
            return;
          }
          pendingRef.current.clear();
          startRecorder();
          setStatus("on");
          setStartedAt((t) => t ?? Date.now());
        });
        socket.on("disconnect", () => {
          if (stoppingRef.current) return;
          const rec = recorderRef.current;
          recorderRef.current = null;
          if (rec && rec.state !== "inactive") rec.stop();
          setStatus("reconnecting");
        });
      } catch (e: any) {
        cleanup();
        setStatus("off");
        setError(
          e?.name === "NotAllowedError"
            ? "Your browser didn't allow the microphone. Allow it in the address bar, then try again."
            : e?.name === "NotFoundError"
              ? "No microphone found. Plug one in, then try again."
              : e?.message || "Couldn't start streaming",
        );
      }
    },
    [cleanup, extraVolume, micMuted, micVolume, songVolume, startRecorder, stop],
  );

  // The live ended or changed to another one: stop streaming
  const lastPropRef = React.useRef(sessionId);
  React.useEffect(() => {
    const prev = lastPropRef.current;
    lastPropRef.current = sessionId;
    if (prev === sessionId) return;
    if (prev && status !== "off") stop();
    if (sessionId) sessionRef.current = sessionId;
  }, [sessionId, status, stop]);
  React.useEffect(() => () => cleanup(), [cleanup]);

  const setMicVolume = (v: number) => {
    setMicVolumeState(v);
    if (micGainRef.current && !micMuted) micGainRef.current.gain.value = v;
  };
  const setSongVolume = (v: number) => {
    setSongVolumeState(v);
    if (songGainRef.current) songGainRef.current.gain.value = v;
  };
  const setExtraVolume = (v: number) => {
    setExtraVolumeState(v);
    if (extraGainRef.current) extraGainRef.current.gain.value = v;
  };
  const toggleMicMuted = () => {
    setMicMuted((m) => {
      if (micGainRef.current) micGainRef.current.gain.value = m ? micVolume : 0;
      saveOnAirPrefs({ micMuted: !m });
      return !m;
    });
  };

  return {
    /** When the stream last jumped ahead because the upload fell behind */
    caughtUpAt,
    status,
    error,
    notice,
    startedAt,
    songsCaptured,
    micMuted,
    micLevel,
    songLevel,
    extraLevel,
    extraCaptured,
    extraVolume,
    setExtraVolume,
    micVolume,
    songVolume,
    start,
    stop,
    setMicVolume,
    setSongVolume,
    toggleMicMuted,
    clearError: () => setError(null),
  };
}
