"use client";

import * as React from "react";
import type { EvenVolumeSettings, HostEntryListen, HostQueueEntry, PublicLiveSessionDetail } from "@platform/types";
import { detectTrackLink } from "@platform/validation";
import {
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Music2,
  Pause,
  Play,
  Radio,
  SkipForward,
  Undo2,
  Volume1,
  Volume2,
  VolumeX,
  MessageSquareQuote,
  X,
  Flag,
  Timer,
} from "lucide-react";
import { ArtistLinkChip, PlatformIcon } from "@/components/MusicLink";
import { formatDuration, tierTint } from "./useConsoleData";
import { SongArt } from "@/components/SongArt";
import { AiFlagBadge } from "./AiFlagBadge";
import { MarkerControls, MarkerLines, MarkerPins, useReviewMarkers } from "./ReviewMarkers";
import { SoundCheckPanel } from "./SoundCheck";
import { useTheme } from "@/providers/ThemeProvider";
import { PLAYER_COMMAND_EVENT } from "./CommandPalette";
import { DEFAULT_EVEN_VOLUME, dbToGain, describeGain, evenVolumeGainDb } from "@/lib/even-volume";

const VOLUME_KEY = "thequeue.console.volume";
const AUTOLOAD_KEY = "thequeue.console.autoload";
const EVEN_KEY = "thequeue.console.evenVolume";
const FADE_KEY = "thequeue.console.fade";
const TIMED_KEY = "thequeue.console.timedPlaySeconds";
/** Fade in on play and out on pause (and at the end of a timed play) */
const FADE_MS = 2000;
/** Timed play lengths the host can pick, in seconds (0 = off) */
const TIMED_CHOICES = [0, 60, 90, 120, 180];

function readPref(key: string, fallback: number): number {
  try {
    const raw = window.localStorage.getItem(key);
    const n = raw === null ? NaN : Number(raw);
    return Number.isFinite(n) ? n : fallback;
  } catch {
    return fallback;
  }
}
function writePref(key: string, value: number) {
  try {
    window.localStorage.setItem(key, String(value));
  } catch {
    /* storage unavailable: keep the in-memory value */
  }
}

interface PlayerDeckProps {
  isLive: boolean;
  session: PublicLiveSessionDetail | null;
  loading: boolean;
  waitingCount: number;
  busyKey: string | null;
  onLoadNext: () => void;
  onComplete: () => void;
  onSkip: () => void;
  onClear: () => void;
  onGoLive: () => void;
  /** The artist's note for the loaded song (host-only) */
  artistNote?: string | null;
  /** The host's private AI music flag for the song playing (only when AI flags are on) */
  aiFlag?: HostQueueEntry["aiFlag"];
  /** Sound check of the loaded song (only when an admin gave the host sound check) */
  soundCheck?: HostQueueEntry["soundCheck"];
  /** Offline: a song from the last live's queue or history the host is listening to */
  preview?: HostEntryListen | null;
  onClosePreview?: () => void;
  /** The station's even volume settings (saved for the station); without them, the player's own switch is used */
  evenVolumeSettings?: EvenVolumeSettings;
  /** Saves a change to the station's even volume settings */
  onEvenVolumeChange?: (patch: Partial<EvenVolumeSettings>) => void;
}

/**
 * The centre "deck": what's loaded, and the controls to play it.
 *
 * Uploaded audio plays in an <audio> element that is never unmounted; its
 * source only changes when a *different* queue entry is loaded, so background
 * refreshes (which hand back a fresh signed URL each time) never restart it.
 * Link tracks never play here: the host opens them on their own site in a new tab.
 */
export function PlayerDeck({
  isLive,
  session,
  loading,
  waitingCount,
  busyKey,
  onLoadNext,
  onComplete,
  onSkip,
  onClear,
  onGoLive,
  artistNote,
  aiFlag,
  soundCheck,
  preview,
  onClosePreview,
  evenVolumeSettings,
  onEvenVolumeChange,
}: PlayerDeckProps) {
  const audioRef = React.useRef<HTMLAudioElement | null>(null);
  const loadedKeyRef = React.useRef<string | null>(null);

  // Offline, the host can still listen to songs from their last live
  const previewing = !isLive && Boolean(preview);
  const showDeck = isLive || previewing;
  const track = previewing
    ? {
        songName: preview!.songName,
        artistName: preview!.artistName,
        durationSeconds: preview!.durationSeconds,
        submitterName: preview!.submitterName,
        audioUrl: preview!.audioUrl ?? undefined,
        artworkUrl: preview!.artworkUrl,
        externalUrl: preview!.externalUrl,
        spotifyUrl: preview!.spotifyUrl ?? null,
        isPriority: undefined as boolean | undefined,
      }
    : session?.currentTrack ?? null;
  const entryId = previewing ? `preview:${preview!.entryId}` : session?.currentQueueEntryId ?? null;

  // Freeze per-track media details the first time we see each entry
  const [media, setMedia] = React.useState<{
    key: string | null;
    audioUrl: string | null;
    artworkUrl: string | null;
    externalUrl: string | null;
  }>({ key: null, audioUrl: null, artworkUrl: null, externalUrl: null });

  const [isPlaying, setIsPlaying] = React.useState(false);
  const [position, setPosition] = React.useState(0);
  const [duration, setDuration] = React.useState(0);
  const [volume, setVolume] = React.useState(0.8);
  // iPhones and iPads ignore volume set by a page; only the hardware buttons change it.
  const [canSetVolume, setCanSetVolume] = React.useState(true);
  React.useEffect(() => {
    try {
      const probe = new Audio();
      probe.volume = 0.5;
      if (Math.abs(probe.volume - 0.5) > 0.01) setCanSetVolume(false);
    } catch {
      setCanSetVolume(false);
    }
  }, []);
  const [muted, setMuted] = React.useState(false);
  const [autoload, setAutoload] = React.useState(false);
  // Even volume: the station's settings, or (without them) this browser's own switch
  const [localEven, setLocalEven] = React.useState(true);
  const even: EvenVolumeSettings = evenVolumeSettings ?? { ...DEFAULT_EVEN_VOLUME, enabled: localEven };
  const evenVolume = even.enabled;
  const evenDb = evenVolumeGainDb(track?.loudnessLufs, (track as { truePeakDb?: number | null } | null)?.truePeakDb, even);
  // The browser's own audio processing (gain + limiter), so quiet songs can be
  // turned up, not just loud ones down. Built on first play; if a song's audio
  // can't be processed, the player falls back to turning loud songs down only.
  const ctxRef = React.useRef<AudioContext | null>(null);
  const gainRef = React.useRef<GainNode | null>(null);
  const corsOkRef = React.useRef(true);
  const [processing, setProcessing] = React.useState(false);
  // When a file won't play through the audio processing, the player swaps in a
  // fresh audio element that plays it plainly (no even-volume boost) instead
  const [plainAudio, setPlainAudio] = React.useState(false);
  const [audioGen, setAudioGen] = React.useState(0);
  const recoverRef = React.useRef<{ key: string | null; step: number }>({ key: null, step: 0 });
  const playAfterRecoverRef = React.useRef(false);
  const pendingSeekRef = React.useRef(0);
  const [fadeOn, setFadeOn] = React.useState(false);
  const [timedSeconds, setTimedSeconds] = React.useState(0);
  const [timeUp, setTimeUp] = React.useState(false);
  // 0..1 multiplier while fading in or out; 1 otherwise
  const fadeRef = React.useRef(1);
  const fadeRaf = React.useRef<number | null>(null);
  // Where this song's timed play started counting from
  const timedFromRef = React.useRef<number | null>(null);
  const [playError, setPlayError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setVolume(readPref(VOLUME_KEY, 0.8));
    setAutoload(readPref(AUTOLOAD_KEY, 0) === 1);
    setLocalEven(readPref(EVEN_KEY, 1) === 1);
    setFadeOn(readPref(FADE_KEY, 0) === 1);
    setTimedSeconds(readPref(TIMED_KEY, 0));
  }, []);

  // Artwork link that failed to load for the current song, and how many
  // fresh links we've tried since. A refresh hands back a new signed link, so
  // a picture that failed (expired link, file still being processed) gets
  // another go instead of staying blank for the whole song.
  const failedArtRef = React.useRef<string | null>(null);
  const artRetriesRef = React.useRef(0);
  const onArtError = React.useCallback(
    (src: string) => {
      if (src !== media.artworkUrl) return;
      failedArtRef.current = src;
      const fresh = track?.artworkUrl ?? null;
      if (fresh && fresh !== src && artRetriesRef.current < 3) {
        artRetriesRef.current += 1;
        failedArtRef.current = null;
        setMedia((m) => ({ ...m, artworkUrl: fresh }));
      }
    },
    [media.artworkUrl, track?.artworkUrl],
  );

  // New track loaded → capture its media once
  React.useEffect(() => {
    if (entryId === media.key) {
      // Same track: only fill in anything that arrived late (e.g. signed URL)
      if (track && !track.externalUrl && !media.audioUrl && track.audioUrl) {
        setMedia((m) => ({ ...m, audioUrl: track.audioUrl ?? null }));
      }
      // Artwork that wasn't ready when the song loaded, or that failed to load
      const freshArt = track?.artworkUrl ?? null;
      if (freshArt && freshArt !== media.artworkUrl) {
        const missing = !media.artworkUrl;
        const failed = failedArtRef.current !== null && failedArtRef.current === media.artworkUrl;
        if (missing || (failed && artRetriesRef.current < 3)) {
          if (failed) artRetriesRef.current += 1;
          failedArtRef.current = null;
          setMedia((m) => ({ ...m, artworkUrl: freshArt }));
        }
      }
      return;
    }
    failedArtRef.current = null;
    artRetriesRef.current = 0;
    // Only uploaded files play in the console; every link opens externally
    setMedia({
      key: entryId,
      audioUrl: track?.externalUrl ? null : track?.audioUrl ?? null,
      artworkUrl: track?.artworkUrl ?? null,
      externalUrl: track?.externalUrl ?? null,
    });
  }, [entryId, track, media.key, media.audioUrl, media.artworkUrl]);

  const loadTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(
    () => () => {
      if (loadTimer.current) clearTimeout(loadTimer.current);
      if (engineTimer.current) clearTimeout(engineTimer.current);
    },
    [],
  );
  // Point the audio element at the new source only when the track changes
  React.useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (loadedKeyRef.current === media.key && audio.src) return;
    const sameSong = loadedKeyRef.current === media.key || recoverRef.current.key === media.key;
    loadedKeyRef.current = media.key;
    if (!sameSong) recoverRef.current = { key: media.key, step: 0 };
    timedFromRef.current = null;
    setTimeUp(false);
    fadeRef.current = 1;
    setPosition(0);
    setDuration(0);
    setPlayError(null);
    if (loadTimer.current) clearTimeout(loadTimer.current);
    if (media.audioUrl) {
      audio.src = media.audioUrl;
      audio.load();
      // Still nothing after 12 seconds: try a fresh link, then plain playback
      loadTimer.current = setTimeout(() => {
        loadTimer.current = null;
        const a = audioRef.current;
        if (a && a.readyState < 1 && !recoverFnRef.current(false)) {
          setPlayError("This song's file isn't loading. Try reloading the page.");
        }
      }, 12_000);
    } else {
      audio.removeAttribute("src");
      audio.load();
      setIsPlaying(false);
    }
  }, [media.key, media.audioUrl, audioGen]);

  React.useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = baseVolume() * fadeRef.current;
    audio.muted = muted;
    const ctx = ctxRef.current;
    if (gainRef.current && ctx) gainRef.current.gain.setTargetAtTime(dbToGain(evenDb), ctx.currentTime, 0.05);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volume, muted, evenDb, processing, audioGen]);

  const onEndedRef = React.useRef<() => void>(() => {});
  onEndedRef.current = () => {
    setIsPlaying(false);
    if (isLive && autoload && waitingCount > 0) onLoadNext();
  };

  /**
   * The audio element's volume: the slider. Even volume happens in the audio
   * processing when it's running; otherwise loud songs are turned down here
   * (a page can't turn anything up past 100%).
   */
  const baseVolume = () => Math.min(1, volume * (gainRef.current ? 1 : Math.min(1, dbToGain(evenDb))));

  /** Sets up the audio processing (needs a tap or click to start) */
  const startProcessing = () => {
    const audio = audioRef.current;
    if (!audio || !corsOkRef.current || plainAudio) return;
    // Turning a song down needs no audio engine. Only start it for a song that
    // needs turning up, so ordinary playback never depends on it.
    if (!ctxRef.current && evenDb <= 0.5) return;
    try {
      if (!ctxRef.current) {
        const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AC) return;
        const ctx = new AC();
        const source = ctx.createMediaElementSource(audio);
        const gain = ctx.createGain();
        // Limiter: holds boosted songs (and hot masters) just under clipping
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -1.5;
        limiter.knee.value = 0;
        limiter.ratio.value = 20;
        limiter.attack.value = 0.003;
        limiter.release.value = 0.25;
        source.connect(gain).connect(limiter).connect(ctx.destination);
        gain.gain.value = dbToGain(evenDb);
        ctxRef.current = ctx;
        gainRef.current = gain;
        // If the engine stops (another app takes the sound device, the PC sleeps...)
        // while a song plays, check it and drop to plain playback if it stays stopped
        ctx.onstatechange = () => {
          if (ctx.state !== "running" && audioRef.current && !audioRef.current.paused) checkEngineRef.current();
        };
        setProcessing(true);
      }
      if (ctxRef.current.state === "suspended") void ctxRef.current.resume();
    } catch {
      // Not available here: even volume falls back to turning loud songs down
    }
  };

  /** Ramps the volume from where it is to `to` (0 or 1) over FADE_MS, then calls `done` */
  const fadeTo = (to: 0 | 1, done?: () => void) => {
    const audio = audioRef.current;
    if (fadeRaf.current) cancelAnimationFrame(fadeRaf.current);
    if (!audio) return done?.();
    const from = fadeRef.current;
    const start = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / FADE_MS);
      fadeRef.current = from + (to - from) * t;
      audio.volume = baseVolume() * fadeRef.current;
      if (t < 1) fadeRaf.current = requestAnimationFrame(step);
      else {
        fadeRaf.current = null;
        done?.();
      }
    };
    fadeRaf.current = requestAnimationFrame(step);
  };

  const pauseNow = (withFade: boolean, after?: () => void) => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!withFade) {
      audio.pause();
      after?.();
      return;
    }
    fadeTo(0, () => {
      audio.pause();
      fadeRef.current = 1;
      audio.volume = baseVolume();
      after?.();
    });
  };

  /**
   * A file that won't load or play: first try a fresh link (the old one may
   * have expired), then play it plainly on a new audio element, outside the
   * audio processing, which some files and browsers refuse. Returns false
   * once there's nothing left to try.
   */
  const recover = (playAfter: boolean): boolean => {
    const audio = audioRef.current;
    if (!audio || !media.audioUrl) return false;
    if (recoverRef.current.key !== media.key) recoverRef.current = { key: media.key, step: 0 };
    const r = recoverRef.current;
    const resumeAt = audio.currentTime || 0;
    if (r.step === 0) {
      r.step = 1;
      const fresh = track && !track.externalUrl ? track.audioUrl ?? null : null;
      if (fresh && fresh !== media.audioUrl) {
        playAfterRecoverRef.current = playAfter;
        pendingSeekRef.current = resumeAt;
        loadedKeyRef.current = null;
        setMedia((m) => ({ ...m, audioUrl: fresh }));
        return true;
      }
    }
    if (r.step === 1) {
      r.step = 2;
      if (plainAudio) return false;
      // Leave the audio processing on this page and play plainly
      corsOkRef.current = false;
      gainRef.current = null;
      void ctxRef.current?.close().catch(() => {});
      ctxRef.current = null;
      setProcessing(false);
      setPlainAudio(true);
      playAfterRecoverRef.current = playAfter;
      pendingSeekRef.current = resumeAt;
      loadedKeyRef.current = null;
      setAudioGen((g) => g + 1);
      return true;
    }
    return false;
  };

  /** Leaves the audio engine and plays this song plainly from where it is */
  const goPlain = () => {
    if (plainAudio) return;
    recoverRef.current = { key: media.key, step: 1 };
    recover(true);
  };
  /**
   * While a song plays through the audio engine, the engine must be running,
   * or the song plays silently. Give it a moment to start; if it doesn't,
   * play plainly instead (loud songs are still turned down).
   */
  const checkEngine = () => {
    const ctx = ctxRef.current;
    if (!ctx || plainAudio) return;
    if (ctx.state === "running") return;
    void ctx.resume().catch(() => {});
    if (engineTimer.current) clearTimeout(engineTimer.current);
    engineTimer.current = setTimeout(() => {
      engineTimer.current = null;
      const audio = audioRef.current;
      if (ctxRef.current && ctxRef.current.state !== "running" && audio && !audio.paused) goPlainRef.current();
    }, 800);
  };
  const engineTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const checkEngineRef = React.useRef(checkEngine);
  checkEngineRef.current = checkEngine;
  const goPlainRef = React.useRef(goPlain);
  goPlainRef.current = goPlain;
  const recoverFnRef = React.useRef(recover);
  recoverFnRef.current = recover;

  const togglePlay = async () => {
    const audio = audioRef.current;
    if (!audio || !media.audioUrl) return;
    if (audio.paused || fadeRaf.current !== null) {
      try {
        if (fadeOn) {
          fadeRef.current = audio.paused ? 0 : fadeRef.current;
          audio.volume = baseVolume() * fadeRef.current;
        }
        if (timedFromRef.current === null || timeUp) timedFromRef.current = audio.currentTime;
        setTimeUp(false);
        startProcessing();
        await audio.play();
        if (fadeOn) fadeTo(1);
        setPlayError(null);
      } catch (err) {
        const name = (err as { name?: string })?.name;
        // Blocked by the browser's autoplay rules: a press of play fixes it
        if (name === "NotAllowedError") setPlayError("The browser blocked playback. Press play again.");
        // The file itself wouldn't play: try a fresh link, then plain playback
        else if (name !== "AbortError" && !recover(true)) {
          setPlayError("This song's file couldn't be played. Try reloading the page.");
        }
      }
    } else {
      pauseNow(fadeOn);
    }
  };

  // Timed plays: once the song has played its set time, fade out and stop
  const onTime = (now: number) => {
    setPosition(now);
    const audio = audioRef.current;
    if (!timedSeconds || !audio || audio.paused || timeUp) return;
    const from = timedFromRef.current ?? 0;
    if (now - from >= timedSeconds) {
      setTimeUp(true);
      pauseNow(true, () => {
        if (isLive && autoload && waitingCount > 0) onLoadNext();
      });
    }
  };

  const seek = (value: number) => {
    const audio = audioRef.current;
    if (!audio || !Number.isFinite(audio.duration)) return;
    audio.currentTime = value;
    setPosition(value);
  };

  // Keyboard shortcuts and the command palette play, pause and jump here
  const commandRef = React.useRef<(cmd: string) => void>(() => {});
  commandRef.current = (cmd: string) => {
    const audio = audioRef.current;
    if (cmd === "toggle") void togglePlay();
    else if (audio && cmd === "back10") seek(Math.max(0, audio.currentTime - 10));
    else if (audio && cmd === "forward10") seek(Math.min(audio.duration || 0, audio.currentTime + 10));
  };
  React.useEffect(() => {
    const on = (e: Event) => commandRef.current(String((e as CustomEvent).detail));
    window.addEventListener(PLAYER_COMMAND_EVENT, on);
    return () => window.removeEventListener(PLAYER_COMMAND_EVENT, on);
  }, []);

  // Review markers: spots the host flags on this song's timeline. They're
  // cleared as soon as a different song loads.
  // Sound check's Heavy defects come in as automatic markers, each with its reason.
  const markers = useReviewMarkers(
    media.key && media.audioUrl ? media.key : null,
    soundCheck?.status === "DONE" ? soundCheck.summary?.marks : null,
  );
  const addMarkerHere = React.useCallback(() => {
    const audio = audioRef.current;
    markers.add(audio ? audio.currentTime : position);
  }, [markers, position]);
  const addMarkerRef = React.useRef(addMarkerHere);
  addMarkerRef.current = addMarkerHere;
  const canMark = showDeck && Boolean(media.audioUrl);
  React.useEffect(() => {
    if (!canMark) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "m" && e.key !== "M") return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (el?.isContentEditable || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        // The seek and volume sliders are inputs too, but nothing is typed into them
        if (!(tag === "INPUT" && (el as HTMLInputElement).type === "range")) return;
      }
      e.preventDefault();
      addMarkerRef.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canMark]);

  const changeVolume = (v: number) => {
    setVolume(v);
    setMuted(v === 0);
    writePref(VOLUME_KEY, v);
  };

  const toggleEvenVolume = () => {
    if (onEvenVolumeChange && evenVolumeSettings) {
      onEvenVolumeChange({ enabled: !evenVolumeSettings.enabled });
      return;
    }
    setLocalEven((on) => {
      writePref(EVEN_KEY, on ? 0 : 1);
      return !on;
    });
  };

  const toggleAutoload = () => {
    setAutoload((a) => {
      writePref(AUTOLOAD_KEY, a ? 0 : 1);
      return !a;
    });
  };

  const link = media.externalUrl ? detectTrackLink(media.externalUrl) : null;
  // YouTube and SoundCloud play whole songs in the panel with no sign-in.
  // Spotify and Apple Music only play a 30-second preview unless the viewer
  // is signed in, so those keep opening on their own site.
  const embed = showDeck && track ? embedFor(link) : null;
  const hasNativeAudio = Boolean(media.audioUrl);
  const shownDuration = duration || track?.durationSeconds || 0;
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <section className="flex flex-col min-h-0 h-full" aria-label="Player">
      {/* Persistent audio element: never conditionally rendered */}
      <audio
        key={audioGen}
        ref={audioRef}
        preload="auto"
        // Lets the browser process the audio (even volume can turn quiet songs up)
        crossOrigin={plainAudio ? undefined : "anonymous"}
        onCanPlay={(e) => {
          const audio = e.currentTarget;
          if (pendingSeekRef.current > 0) {
            audio.currentTime = pendingSeekRef.current;
            pendingSeekRef.current = 0;
          }
          if (playAfterRecoverRef.current) {
            playAfterRecoverRef.current = false;
            audio.volume = baseVolume();
            audio.muted = muted;
            setPlayError(null);
            audio.play().catch(() => setPlayError("Press play to start this song."));
          }
        }}
        onPlay={() => {
          setIsPlaying(true);
          // However it started (button, autoload, media key): the engine must be running
          checkEngineRef.current();
        }}
        onPause={() => setIsPlaying(false)}
        onTimeUpdate={(e) => onTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => {
          if (loadTimer.current) clearTimeout(loadTimer.current);
          loadTimer.current = null;
          setDuration(e.currentTarget.duration || 0);
        }}
        onEnded={() => onEndedRef.current()}
        onError={(e) => {
          const audio = e.currentTarget;
          // Audio that can't be processed: before the processing is set up,
          // load it plainly instead (even volume then only turns loud songs down)
          if (media.audioUrl && !gainRef.current && audio.crossOrigin) {
            corsOkRef.current = false;
            audio.removeAttribute("crossorigin");
            audio.src = media.audioUrl;
            audio.load();
            return;
          }
          if (media.audioUrl && !recover(isPlaying || playAfterRecoverRef.current)) {
            setPlayError("This song's file couldn't be played. Try reloading the page.");
          }
        }}
        className="hidden"
      />

      <div className="flex-1 min-h-0 overflow-y-auto">
        <div className="mx-auto w-full max-w-xl px-4 sm:px-6 py-6 flex flex-col items-center gap-5">
          {/* Artwork / offline art */}
          <div className="w-full">
            {!showDeck ? (
              <OfflineArt onGoLive={onGoLive} />
            ) : loading ? (
              <div className="aspect-square w-full max-w-[24rem] mx-auto rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center">
                <Loader2 className="h-6 w-6 animate-spin text-zinc-400" />
              </div>
            ) : embed ? (
              <EmbeddedPlayer key={embed.src} embed={embed} title={`${track?.songName ?? "Song"} on ${link?.label ?? "its site"}`} />
            ) : (
              <Artwork
                url={media.artworkUrl}
                hasTrack={Boolean(track)}
                platform={link?.platform}
                playing={isPlaying}
                onSourceError={onArtError}
              />
            )}
          </div>

          {/* Title block */}
          <div className="text-center space-y-1.5 w-full min-w-0">
            <h2 className="text-2xl sm:text-3xl font-bold text-zinc-50 truncate text-glow">
              {!showDeck ? "You're offline" : track?.songName ?? "No track loaded"}
            </h2>
            {previewing && (
              <p className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-300">
                <span className="h-1.5 w-1.5 rounded-full bg-zinc-400" /> Offline · from your last live
              </p>
            )}
            {showDeck && track ? (
              <>
                <p className="text-sm text-zinc-300 truncate">
                  {track.artistName}
                  {track.submitterName && (
                    <span className="text-zinc-400"> · submitted by {track.submitterName}</span>
                  )}
                </p>
                {track.credits && track.credits.length > 0 && (
                  <p className="text-xs text-zinc-400 line-clamp-2" aria-label="Credits">
                    {creditLine(track.credits)}
                  </p>
                )}
                <div className="flex items-center justify-center gap-1.5 flex-wrap pt-1">
                  {track.isPriority !== undefined && (
                    <span
                      className={`text-[11px] font-semibold px-1.5 py-0.5 rounded border ${tierTint(
                        null,
                        track.isPriority,
                      )}`}
                    >
                      {track.isPriority ? "Priority" : "Free Line"}
                    </span>
                  )}
                  <ArtistLinkChip url={track.spotifyUrl} artistName={track.artistName} size="xs" />
                  <AiFlagBadge flag={aiFlag} />
                  {aiFlag && aiFlag !== "LINK" && (
                    <span className="text-[10px] text-zinc-500">Automatic check, can make mistakes</span>
                  )}
                </div>
                {artistNote && (
                  <figure className="mx-auto mt-3 max-w-md rounded-xl border border-violet-500/25 bg-violet-500/[0.07] px-4 py-2.5 text-left">
                    <figcaption className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-violet-300">
                      <MessageSquareQuote className="h-3 w-3" /> Note from the artist
                    </figcaption>
                    <blockquote className="mt-1 text-sm text-zinc-200 whitespace-pre-line break-words">{artistNote}</blockquote>
                  </figure>
                )}
              </>
            ) : (
              <p className="text-sm text-zinc-400">
                {!isLive
                  ? "Go live to open your queue. Songs from your last live stay listed, and you can listen to any of them."
                  : waitingCount > 0
                    ? `${waitingCount} track${waitingCount === 1 ? "" : "s"} waiting. Press Load next.`
                    : "Waiting for submissions."}
              </p>
            )}
          </div>

          {/* Link tracks: open on their own site (also offered under an embedded player) */}
          {showDeck && track && link && (
            <a
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 h-12 px-6 rounded-xl bg-zinc-100 text-zinc-900 text-sm font-bold hover:bg-white transition-colors"
            >
              <PlatformIcon platform={link.platform} className="h-4 w-4" />
              Open on {link.label}
              <ExternalLink className="h-3.5 w-3.5 opacity-60" />
            </a>
          )}

          {/* Seek bar (uploaded / direct audio only) */}
          {showDeck && hasNativeAudio && (
            <div className="w-full space-y-1">
              <MarkerPins markers={markers.markers} duration={shownDuration} onJump={seek} />
              <div className="relative">
                <input
                  type="range"
                  min={0}
                  max={Math.max(shownDuration, 1)}
                  step={0.1}
                  value={Math.min(position, shownDuration || 0)}
                  onChange={(e) => seek(Number(e.target.value))}
                  aria-label="Seek"
                  className="console-range w-full"
                  style={{ ["--fill" as any]: `${shownDuration ? (position / shownDuration) * 100 : 0}%` }}
                />
                <MarkerLines markers={markers.markers} duration={shownDuration} />
              </div>
              <div className="flex justify-between text-[11px] font-mono text-zinc-400 tabular-nums">
                <span>{formatDuration(position)}</span>
                <span>-{formatDuration(Math.max(shownDuration - position, 0))}</span>
              </div>
              <MarkerControls
                markers={markers.markers}
                position={position}
                full={markers.full}
                onAdd={addMarkerHere}
                onJump={seek}
                onRemove={markers.remove}
                onClear={markers.clear}
              />
              <SoundCheckPanel info={soundCheck} onJump={seek} hiddenAuto={markers.hiddenAuto} onRestoreAuto={markers.restoreAuto} />
            </div>
          )}

          {playError && <p className="text-xs text-amber-400">{playError}</p>}

          {/* The artist's "start here" mark, and the timed play's countdown */}
          {isLive && hasNativeAudio && (track?.startAtSeconds != null || timedSeconds > 0) && (
            <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
              {track?.startAtSeconds != null && track.startAtSeconds > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    seek(track.startAtSeconds!);
                    timedFromRef.current = track.startAtSeconds!;
                  }}
                  className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-500/10 px-3 font-semibold text-violet-200 hover:bg-violet-500/20"
                  title="The artist marked where the best part begins"
                >
                  <Flag className="h-3.5 w-3.5" /> Jump to the start mark ({formatDuration(track.startAtSeconds)})
                </button>
              )}
              {timedSeconds > 0 && (
                <span className={`inline-flex h-8 items-center gap-1.5 rounded-lg px-3 font-semibold ${timeUp ? "bg-amber-500/15 text-amber-200" : "bg-zinc-800 text-zinc-200"}`}>
                  <Timer className="h-3.5 w-3.5" />
                  {timeUp
                    ? "Time's up"
                    : isPlaying
                      ? `Timed play: ${formatDuration(Math.max(0, timedSeconds - (position - (timedFromRef.current ?? position))))} left`
                      : `Timed play: ${formatDuration(timedSeconds)}`}
                </span>
              )}
            </div>
          )}

          {/* Transport */}
          {showDeck && (
            <div className="w-full flex flex-col items-center gap-4 rounded-3xl border border-white/10 bg-zinc-950/60 p-4 sm:p-5 backdrop-blur-xl shadow-[0_20px_60px_-30px_rgb(0_0_0/0.9)]">
              <div className="flex items-center justify-center gap-3 sm:gap-4 flex-wrap">
                {isLive && (
                <div className="flex flex-col items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onLoadNext}
                    disabled={busyKey === "play-next" || waitingCount === 0}
                    className="inline-flex items-center gap-2 h-11 px-4 rounded-xl bg-gradient-to-r from-violet-600 to-violet-400 hover:brightness-110 text-white text-sm font-black uppercase tracking-wide glow-sm ring-1 ring-inset ring-white/15 disabled:opacity-40 disabled:shadow-none transition-all"
                  >
                    {busyKey === "play-next" ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Download className="h-4 w-4" />
                    )}
                    Load next
                    {waitingCount > 0 && (
                      <span className="ml-0.5 rounded-md bg-white/20 px-1.5 py-0.5 text-[11px] font-bold tabular-nums">
                        {waitingCount}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoload}
                    onClick={toggleAutoload}
                    className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-wider text-zinc-400 hover:text-zinc-200"
                    title="When a track finishes, load the next one automatically"
                  >
                    <span
                      className={`relative h-4 w-7 rounded-full transition-colors ${
                        autoload ? "bg-violet-600" : "bg-zinc-700"
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 h-3 w-3 rounded-full bg-white transition-all ${
                          autoload ? "left-3.5" : "left-0.5"
                        }`}
                      />
                    </span>
                    Autoload {autoload ? "on" : "off"}
                  </button>
                </div>
                )}

                {isLive && (
                  <IconButton label="Send to History" onClick={onSkip} disabled={!entryId} busy={busyKey === "skip-current"}>
                    <SkipForward className="h-5 w-5" />
                  </IconButton>
                )}

                <button
                  type="button"
                  onClick={togglePlay}
                  disabled={!hasNativeAudio}
                  aria-label={isPlaying ? "Pause" : "Play"}
                  className={`h-16 w-16 rounded-full bg-gradient-to-br from-violet-500 to-violet-400 text-white flex items-center justify-center ring-1 ring-inset ring-white/25 glow-lg hover:glow-lg hover:scale-105 active:scale-95 disabled:from-zinc-800 disabled:via-zinc-800 disabled:to-zinc-800 disabled:text-zinc-400 disabled:shadow-none transition-all ${
                    isPlaying ? "animate-[qt-pulse-ring_2s_ease-out_infinite]" : ""
                  }`}
                >
                  {isPlaying ? <Pause className="h-7 w-7 fill-current" /> : <Play className="h-7 w-7 fill-current ml-1" />}
                </button>

                {isLive ? (
                  <>
                    <IconButton
                      label="Mark played"
                      onClick={onComplete}
                      disabled={!entryId}
                      busy={busyKey === "complete-current"}
                      tone="success"
                    >
                      <CheckCircle2 className="h-5 w-5" />
                    </IconButton>

                    <IconButton
                      label="Back to queue"
                      onClick={onClear}
                      disabled={!entryId}
                      busy={busyKey === "clear-player"}
                    >
                      <Undo2 className="h-5 w-5" />
                    </IconButton>
                  </>
                ) : (
                  <IconButton label="Stop listening" onClick={() => onClosePreview?.()} disabled={false} busy={false}>
                    <X className="h-5 w-5" />
                  </IconButton>
                )}
              </div>

              {/* Volume (only meaningful for audio we play ourselves) */}
              <div className={`w-full flex items-center gap-3 ${hasNativeAudio || !track ? "" : "hidden"}`}>
                <button
                  type="button"
                  onClick={() => setMuted((m) => !m)}
                  aria-label={muted ? "Unmute" : "Mute"}
                  className="-m-2 p-2 text-zinc-400 hover:text-zinc-100"
                >
                  <VolumeIcon className="h-4 w-4" />
                </button>
                {canSetVolume ? (
                <>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={muted ? 0 : volume}
                  onChange={(e) => changeVolume(Number(e.target.value))}
                  aria-label="Volume"
                  className="console-range flex-1"
                  style={{ ["--fill" as any]: `${(muted ? 0 : volume) * 100}%` }}
                />
                <span className="w-10 text-right text-xs font-mono text-zinc-400 tabular-nums">
                  {Math.round((muted ? 0 : volume) * 100)}%
                </span>
                </>
                ) : (
                  <span className="text-xs text-zinc-400">Use your device's volume buttons.</span>
                )}
                <button
                  type="button"
                  role="switch"
                  aria-checked={evenVolume}
                  onClick={toggleEvenVolume}
                  title={
                    evenVolume
                      ? track?.loudnessLufs !== undefined && track?.loudnessLufs !== null
                        ? evenDb > 0 && !gainRef.current && !corsOkRef.current
                          ? "Even volume on: this song is quieter than the others, but it can't be turned up in this browser"
                          : Math.round(evenDb) === 0 || (evenDb > 0 && !gainRef.current && !processing)
                            ? evenDb > 0
                              ? `Even volume on: this song will be turned up ${Math.round(evenDb)} dB when it plays`
                              : "Even volume on: this song already matches the others"
                            : `Even volume on: this song is ${describeGain(evenDb)} to match the others`
                        : "Even volume on: this song hasn't been measured yet, so it plays as it is"
                      : "Even volume off: every song plays as it was uploaded"
                  }
                  className={`shrink-0 inline-flex items-center gap-1 h-7 px-2 rounded-md text-[11px] font-bold uppercase tracking-wider border ${
                    evenVolume ? "border-violet-500/50 bg-violet-500/15 text-violet-200" : "border-zinc-700 text-zinc-400"
                  }`}
                >
                  Even
                </button>
              </div>
              {hasNativeAudio && (
                <div className="w-full flex items-center justify-center gap-2 flex-wrap">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={fadeOn}
                    onClick={() =>
                      setFadeOn((on) => {
                        writePref(FADE_KEY, on ? 0 : 1);
                        return !on;
                      })
                    }
                    title="Fade in when you press play and out when you pause, over 2 seconds"
                    className={`inline-flex items-center h-7 px-2 rounded-md text-[11px] font-bold uppercase tracking-wider border ${
                      fadeOn ? "border-violet-500/50 bg-violet-500/15 text-violet-200" : "border-zinc-700 text-zinc-400"
                    }`}
                  >
                    Fade 2s
                  </button>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-zinc-400">
                    Timed play
                    <select
                      value={timedSeconds}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        setTimedSeconds(v);
                        writePref(TIMED_KEY, v);
                        setTimeUp(false);
                      }}
                      className="h-7 rounded-md border border-zinc-700 bg-zinc-900 px-1.5 text-xs font-semibold normal-case tracking-normal text-zinc-200 focus:border-violet-500 focus:outline-none"
                    >
                      {TIMED_CHOICES.map((sec) => (
                        <option key={sec} value={sec}>
                          {sec === 0 ? "Off" : sec % 60 === 0 ? `${sec / 60} min` : `${formatDuration(sec)}`}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
              )}
              {!hasNativeAudio && track && (
                <p className="text-[11px] text-zinc-400 -mt-2">
                  {embed
                    ? `This ${link?.label ?? "link"} song plays in the player above. Press the ✓ (Mark played) button when it's finished.`
                    : `This is a link. It opens on ${link?.label ?? "its own site"} in a new tab. Press the ✓ (Mark played) button when it's finished.`}
                </p>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function IconButton({
  label,
  onClick,
  disabled,
  busy,
  tone = "default",
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  tone?: "default" | "success";
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      title={label}
      aria-label={label}
      className={`h-11 w-11 rounded-full flex items-center justify-center transition-colors disabled:opacity-30 ${
        tone === "success"
          ? "text-emerald-400 hover:bg-emerald-500/15"
          : "text-zinc-300 hover:bg-zinc-800 hover:text-zinc-50"
      }`}
    >
      {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : children}
    </button>
  );
}

function Artwork({
  url,
  hasTrack,
  platform,
  playing = false,
  onSourceError,
}: {
  url: string | null;
  hasTrack: boolean;
  platform?: string;
  playing?: boolean;
  onSourceError?: (src: string) => void;
}) {
  const { defaultArtworkUrl } = useTheme();
  const empty = (
    <div className="h-full w-full flex flex-col items-center justify-center gap-3 bg-[radial-gradient(circle_at_30%_20%,color-mix(in_oklab,var(--color-violet-500)_35%,transparent),transparent_55%),radial-gradient(circle_at_80%_90%,color-mix(in_oklab,var(--color-violet-400)_20%,transparent),transparent_50%)]">
      <div className="h-20 w-20 rounded-full border border-violet-400/30 bg-zinc-950/60 flex items-center justify-center">
        {platform ? (
          <PlatformIcon platform={platform} className="h-9 w-9 text-violet-200" />
        ) : (
          <Music2 className="h-9 w-9 text-violet-200" />
        )}
      </div>
      <p className="text-xs font-bold uppercase tracking-[0.25em] text-violet-200/70">
        {hasTrack ? "No artwork" : "TheQueue"}
      </p>
    </div>
  );
  return (
    <div className="relative w-full max-w-[24rem] mx-auto">
      {/* Halo of light behind the art; it breathes while a song plays */}
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute -inset-6 rounded-[2.5rem] bg-[radial-gradient(circle_at_30%_30%,var(--color-violet-500),transparent_60%),radial-gradient(circle_at_75%_75%,var(--color-violet-400),transparent_60%)] opacity-60 blur-2xl transition-opacity duration-700 ${
          playing ? "opacity-100 animate-qt-glow" : "opacity-40"
        }`}
      />
      <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-white/10 bg-zinc-900 shadow-2xl shadow-black/60 ring-1 ring-violet-400/20">
        {/* The song's own art, else the site's default art (only while a song is loaded) */}
        <SongArt
          sources={hasTrack ? [url, defaultArtworkUrl] : [url]}
          className="h-full w-full object-cover"
          fallback={empty}
          onSourceError={onSourceError}
        />
      </div>
    </div>
  );
}

function OfflineArt({ onGoLive }: { onGoLive: () => void }) {
  return (
    <div className="aspect-square w-full max-w-[24rem] mx-auto rounded-2xl border border-dashed border-zinc-700 bg-zinc-900/50 flex flex-col items-center justify-center gap-4 p-6 text-center">
      <div className="h-16 w-16 rounded-full bg-zinc-800 flex items-center justify-center">
        <Radio className="h-7 w-7 text-zinc-400" />
      </div>
      <button
        type="button"
        onClick={onGoLive}
        className="inline-flex items-center gap-2 h-11 px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-sm font-black uppercase tracking-wide transition-colors"
      >
        <Play className="h-4 w-4 fill-current" /> Go live
      </button>
    </div>
  );
}

const CREDIT_PREFIX: Record<string, string> = {
  FEATURED_ARTIST: "feat.",
  PRODUCER: "Produced by",
  WRITER: "Written by",
  MIX_ENGINEER: "Mixed by",
  MASTERING_ENGINEER: "Mastered by",
  OTHER: "With",
};

/** "feat. Ana · Produced by Bo, Cy · Written by Di" */
function creditLine(credits: { name: string; role: string }[]) {
  const order = ["FEATURED_ARTIST", "PRODUCER", "WRITER", "MIX_ENGINEER", "MASTERING_ENGINEER", "OTHER"];
  return order
    .map((role) => {
      const names = credits.filter((c) => c.role === role).map((c) => c.name);
      return names.length ? `${CREDIT_PREFIX[role]} ${names.join(", ")}` : "";
    })
    .filter(Boolean)
    .join(" · ");
}

/** The in-panel player for a link song, when its site allows full plays */
function embedFor(link: ReturnType<typeof detectTrackLink>): { src: string; kind: "video" | "audio" } | null {
  if (!link?.embedUrl) return null;
  if (link.platform === "YOUTUBE" || link.platform === "YOUTUBE_MUSIC") {
    const id = link.externalId;
    if (!/^[\w-]{6,20}$/.test(id)) return null;
    return { src: `https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?rel=0&playsinline=1`, kind: "video" };
  }
  if (link.platform === "SOUNDCLOUD" && link.embedUrl.startsWith("https://w.soundcloud.com/player/")) {
    return { src: link.embedUrl, kind: "audio" };
  }
  return null;
}

function EmbeddedPlayer({ embed, title }: { embed: { src: string; kind: "video" | "audio" }; title: string }) {
  return (
    <div
      className={`relative w-full max-w-[36rem] mx-auto overflow-hidden rounded-2xl border border-white/10 bg-black shadow-2xl shadow-black/60 ${
        embed.kind === "video" ? "aspect-video" : "h-[20rem]"
      }`}
    >
      <iframe
        src={embed.src}
        title={title}
        className="absolute inset-0 h-full w-full"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
        loading="lazy"
      />
    </div>
  );
}
