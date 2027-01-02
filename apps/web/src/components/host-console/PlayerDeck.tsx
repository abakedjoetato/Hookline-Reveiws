"use client";

import * as React from "react";
import { api } from "@/lib/api";
import type { HostEntryListen, HostQueueEntry, PublicLiveSessionDetail } from "@platform/types";
import { detectTrackLink } from "@platform/validation";
import {
  AudioWaveform,
  CheckCircle2,
  Download,
  ExternalLink,
  History,
  Loader2,
  Music2,
  Pause,
  Play,
  Radio,
  Repeat,
  RotateCcw,
  RotateCw,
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
import { MarkerControls, useReviewMarkers } from "./ReviewMarkers";
import { SoundCheckPanel } from "./SoundCheck";
import { useTheme } from "@/providers/ThemeProvider";
import { PLAYER_COMMAND_EVENT } from "./CommandPalette";
import { Timeline, type LoopRange } from "./player/Timeline";
import { useLocalSong } from "./player/useLocalSong";
import { embedFor, useEmbedPlayer, type Embed } from "./player/useEmbedPlayer";

const VOLUME_KEY = "thequeue.console.volume";
const AUTOLOAD_KEY = "thequeue.console.autoload";
const FADE_KEY = "thequeue.console.fade";
const TIMED_KEY = "thequeue.console.timedPlaySeconds";
const CLOSE_UP_KEY = "thequeue.console.closeUp";
const TIME_LEFT_KEY = "thequeue.console.timeLeft";
/** Fade in on play and out on pause (and at the end of a timed play) */
const FADE_MS = 2000;
/** Timed play lengths the host can pick, in seconds (0 = off) */
const TIMED_CHOICES = [0, 60, 90, 120, 180];
/**
 * The artwork takes the height the controls leave, so on a laptop the title,
 * the artwork and every control fit without scrolling. (cqh: the player's own
 * height, known in the console's three-column layout.)
 */
const ART_SIZE = "max-w-[min(24rem,34dvh)] lg:max-w-[clamp(9rem,100cqh_-_28.5rem,24rem)]";
/** A loop shorter than this is a stutter, not a section */
const MIN_LOOP_SECONDS = 0.5;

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
}

/**
 * The centre "deck": what's loaded, and the controls to play it.
 *
 * Uploaded audio plays in an <audio> element that is never unmounted; its
 * source only changes when a *different* queue entry is loaded, so background
 * refreshes (which hand back a fresh signed URL each time) never restart it.
 * It starts from its link straight away; once the whole song is on this device
 * (see useLocalSong) jumps happen inside that copy. YouTube and SoundCloud
 * songs play in their own frame, driven by the same controls. Other links open
 * on their own site in a new tab.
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

  const link = media.externalUrl ? detectTrackLink(media.externalUrl) : null;
  // YouTube and SoundCloud play whole songs in the panel with no sign-in.
  // Spotify and Apple Music only play a 30-second preview unless the viewer
  // is signed in, so those keep opening on their own site.
  const embed = showDeck && track ? embedFor(link) : null;
  const embedPlayer = useEmbedPlayer(embed, {
    time: (now, moving) => onTimeRef.current(now, moving),
    ended: () => onEndedRef.current(),
  });
  const viaEmbed = Boolean(embed) && embedPlayer.connected;
  const hasNativeAudio = Boolean(media.audioUrl);
  /** The controls work this song: an uploaded file, or a frame that answers */
  const canControl = hasNativeAudio || viaEmbed;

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
  // A song that won't load gets a fresh link, then a fresh audio element
  const [audioGen, setAudioGen] = React.useState(0);
  const recoverRef = React.useRef<{ key: string | null; step: number }>({ key: null, step: 0 });
  // Song links expire, and a song can sit in the queue for hours, so every song
  // asks for a brand-new link when it loads (and again if its file fails)
  const freshFor = React.useRef<string | null>(null);
  const liveSessionId = session?.id ?? null;
  const fetchFreshAudio = React.useCallback(
    async (key: string | null): Promise<string | null> => {
      if (!key || key.startsWith("preview:") || !liveSessionId) return null;
      try {
        const r = await api.liveSessions.getEntryListen(liveSessionId, key);
        return r.audioUrl ?? null;
      } catch {
        return null;
      }
    },
    [liveSessionId],
  );
  const playAfterRecoverRef = React.useRef(false);
  // A jump waiting for the file to open; the timeline already shows it there
  const pendingSeekRef = React.useRef<number | null>(null);
  const [buffering, setBuffering] = React.useState(false);
  const [loop, setLoop] = React.useState<LoopRange | null>(null);
  const [closeUp, setCloseUp] = React.useState(true);
  const [showTimeLeft, setShowTimeLeft] = React.useState(true);
  const [fadeOn, setFadeOn] = React.useState(false);
  const [timedSeconds, setTimedSeconds] = React.useState(0);
  const [timeUp, setTimeUp] = React.useState(false);
  // 0..1 multiplier while fading in or out; 1 otherwise
  const fadeRef = React.useRef(1);
  const fadeRaf = React.useRef<number | null>(null);
  // Seconds of this song heard so far, for timed plays. Jumping around the
  // song isn't listening, so only time that actually played counts.
  const heardRef = React.useRef(0);
  const lastTimeRef = React.useRef(0);
  const [playError, setPlayError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setVolume(readPref(VOLUME_KEY, 0.8));
    setAutoload(readPref(AUTOLOAD_KEY, 0) === 1);
    setFadeOn(readPref(FADE_KEY, 0) === 1);
    setTimedSeconds(readPref(TIMED_KEY, 0));
    setCloseUp(readPref(CLOSE_UP_KEY, 1) === 1);
    setShowTimeLeft(readPref(TIME_LEFT_KEY, 1) === 1);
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
      if (track && !track.externalUrl && !media.audioUrl && track.audioUrl && freshFor.current !== entryId) {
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
    const uploaded = !!track && !track.externalUrl;
    const isPreview = !!entryId && entryId.startsWith("preview:");
    const askFresh = uploaded && !isPreview && !!entryId && !!liveSessionId;
    setMedia({
      key: entryId,
      // A new link is on its way: start with none, so the old one isn't loaded first
      audioUrl: uploaded && !askFresh ? track?.audioUrl ?? null : null,
      artworkUrl: track?.artworkUrl ?? null,
      externalUrl: track?.externalUrl ?? null,
    });
    if (askFresh) {
      const key = entryId;
      const fallback = track?.audioUrl ?? null;
      freshFor.current = key;
      void fetchFreshAudio(key).then((url) => {
        if (freshFor.current === key) freshFor.current = null;
        setMedia((m) => (m.key === key ? { ...m, audioUrl: url ?? fallback } : m));
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryId, track, media.key, media.audioUrl, media.artworkUrl]);

  // The same song, whole, on this device. A copy that won't play is left alone.
  const local = useLocalSong(media.key, media.audioUrl);
  const usingLocalRef = React.useRef(false);
  const badLocalRef = React.useRef<string | null>(null);

  const loadTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  React.useEffect(
    () => () => {
      if (loadTimer.current) clearTimeout(loadTimer.current);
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
    if (!sameSong) {
      heardRef.current = 0;
      lastTimeRef.current = 0;
      setTimeUp(false);
      pendingSeekRef.current = null;
      playAfterRecoverRef.current = false;
      setLoop(null);
    }
    usingLocalRef.current = false;
    setBuffering(false);
    fadeRef.current = 1;
    setPosition(pendingSeekRef.current ?? 0);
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volume, muted, audioGen]);
  const embedVolume = embedPlayer.setVolume;
  React.useEffect(() => {
    if (viaEmbed) embedVolume(muted ? 0 : Math.min(1, volume));
  }, [viaEmbed, embedVolume, volume, muted]);

  /** Swaps the streamed song for the copy on this device, at the same spot */
  const switchToLocal = (at: number, play: boolean) => {
    const audio = audioRef.current;
    if (!audio || !local.url) return;
    usingLocalRef.current = true;
    pendingSeekRef.current = at;
    playAfterRecoverRef.current = play;
    audio.src = local.url;
    audio.load();
  };
  const localUsable = () => Boolean(local.url) && badLocalRef.current !== local.url;
  const switchRef = React.useRef(switchToLocal);
  switchRef.current = switchToLocal;
  // Not playing yet: swap now, unheard. Otherwise the next jump swaps, where
  // the sound breaks anyway.
  React.useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !local.url || badLocalRef.current === local.url || usingLocalRef.current) return;
    if (audio.paused && !playAfterRecoverRef.current) {
      switchRef.current(pendingSeekRef.current ?? audio.currentTime, false);
    }
  }, [local.url]);

  const onEndedRef = React.useRef<() => void>(() => {});
  onEndedRef.current = () => {
    // A loop that runs to the very end of the song
    if (loop?.to != null && loop.to >= playLength() - 0.5) {
      seek(loop.from);
      if (viaEmbed) embedPlayer.play();
      else void audioRef.current?.play().catch(() => setIsPlaying(false));
      return;
    }
    setIsPlaying(false);
    if (isLive && autoload && waitingCount > 0) onLoadNext();
  };

  /** The audio element's volume: the slider. Songs play as they were uploaded. */
  const baseVolume = () => Math.min(1, volume);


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
   * have expired), then load it once more on a new audio element. Returns false
   * once there's nothing left to try.
   */
  const recover = (playAfter: boolean): boolean => {
    const audio = audioRef.current;
    if (!audio || !media.audioUrl) return false;
    if (recoverRef.current.key !== media.key) recoverRef.current = { key: media.key, step: 0 };
    const r = recoverRef.current;
    const resumeAt = pendingSeekRef.current ?? audio.currentTime ?? 0;
    // The copy on this device wouldn't play: go back to the song's own link
    if (usingLocalRef.current) {
      usingLocalRef.current = false;
      badLocalRef.current = local.url;
      pendingSeekRef.current = resumeAt;
      playAfterRecoverRef.current = playAfter;
      audio.src = media.audioUrl;
      audio.load();
      return true;
    }
    if (r.step === 0) {
      r.step = 1;
      const key = media.key;
      const old = media.audioUrl;
      playAfterRecoverRef.current = playAfter;
      pendingSeekRef.current = resumeAt;
      void fetchFreshAudio(key).then((url) => {
        const fresh = url ?? (track && !track.externalUrl ? track.audioUrl ?? null : null);
        if (fresh && fresh !== old) {
          loadedKeyRef.current = null;
          setMedia((m) => (m.key === key ? { ...m, audioUrl: fresh } : m));
        } else if (!recoverFnRef.current(playAfter)) {
          setPlayError("This song's file couldn't be played. Try reloading the page.");
        }
      });
      return true;
    }
    if (r.step === 1) {
      r.step = 2;
      playAfterRecoverRef.current = playAfter;
      pendingSeekRef.current = resumeAt;
      loadedKeyRef.current = null;
      setAudioGen((g) => g + 1);
      return true;
    }
    return false;
  };

  const recoverFnRef = React.useRef(recover);
  recoverFnRef.current = recover;

  const togglePlay = async () => {
    if (viaEmbed) {
      if (embedPlayer.playing) return embedPlayer.pause();
      if (timeUp) heardRef.current = 0;
      setTimeUp(false);
      embedPlayer.setVolume(muted ? 0 : baseVolume());
      return embedPlayer.play();
    }
    const audio = audioRef.current;
    if (!audio || !media.audioUrl) return;
    // Pressed while a jump is still opening the file: it just won't start
    if (audio.paused && playAfterRecoverRef.current) {
      playAfterRecoverRef.current = false;
      setIsPlaying(false);
      setBuffering(false);
      return;
    }
    if (audio.paused || fadeRaf.current !== null) {
      try {
        if (fadeOn) {
          fadeRef.current = audio.paused ? 0 : fadeRef.current;
          audio.volume = baseVolume() * fadeRef.current;
        }
        if (timeUp) heardRef.current = 0;
        setTimeUp(false);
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

  /** Called a few times a second while the song moves, by either kind of player */
  const onTime = (now: number, moving: boolean) => {
    setPosition(now);
    const step = now - lastTimeRef.current;
    const before = lastTimeRef.current;
    lastTimeRef.current = now;
    if (!moving || step <= 0 || step > 3) return;
    heardRef.current += step;
    // Loop: only when the song runs into the end of it, so a jump past it is left alone
    if (loop?.to != null && before < loop.to && now >= loop.to) return seek(loop.from);
    // Timed plays: once the song has played its set time, fade out and stop
    if (!timedSeconds || timeUp || heardRef.current < timedSeconds) return;
    setTimeUp(true);
    const next = () => {
      if (isLive && autoload && waitingCount > 0) onLoadNext();
    };
    if (viaEmbed) {
      embedPlayer.pause();
      next();
    } else pauseNow(true, next);
  };

  const playLength = () => {
    const audio = audioRef.current;
    const known = viaEmbed ? embedPlayer.duration : audio && Number.isFinite(audio.duration) ? audio.duration : 0;
    return known || track?.durationSeconds || 0;
  };

  /** Where the song is right now (or is about to be, while a jump opens the file) */
  const timeNow = (): number =>
    viaEmbed ? embedPlayer.getTime() : pendingSeekRef.current ?? audioRef.current?.currentTime ?? 0;

  const seek = (to: number) => {
    const length = playLength();
    const value = Math.max(0, length ? Math.min(to, Math.max(0, length - 0.1)) : to);
    lastTimeRef.current = value;
    setPosition(value);
    if (viaEmbed) return embedPlayer.seek(value);
    const audio = audioRef.current;
    if (!audio || !media.audioUrl) return;
    if (localUsable() && !usingLocalRef.current) {
      switchToLocal(value, !audio.paused || playAfterRecoverRef.current);
    } else if (audio.readyState < 1) {
      // The file is still opening: go there as soon as it has
      pendingSeekRef.current = value;
    } else {
      audio.currentTime = value;
    }
  };

  // The timeline reads the time on every frame, so it needs one steady function
  const seekRef = React.useRef(seek);
  seekRef.current = seek;
  const timeNowRef = React.useRef(timeNow);
  timeNowRef.current = timeNow;
  const getTime = React.useCallback(() => timeNowRef.current(), []);

  // Players report the time about four times a second, too rough to loop on
  const onTimeRef = React.useRef(onTime);
  onTimeRef.current = onTime;
  const loopCheckRef = React.useRef(() => {});
  loopCheckRef.current = () => {
    if (loop?.to != null && lastTimeRef.current < loop.to && timeNow() >= loop.to) seek(loop.from);
  };
  const looping = loop?.to != null && (viaEmbed ? embedPlayer.playing : isPlaying);
  React.useEffect(() => {
    if (!looping) return;
    const t = setInterval(() => loopCheckRef.current(), 30);
    return () => clearInterval(t);
  }, [looping]);

  /** One button: loop from here, then to here, then off */
  const stepLoop = () => {
    const now = timeNow();
    setLoop((l) => {
      if (!l) return { from: now, to: null };
      if (l.to !== null) return null;
      // Pressed at an earlier spot: that's the start instead
      const from = Math.min(l.from, now);
      const to = Math.max(l.from, now);
      return to - from < MIN_LOOP_SECONDS ? l : { from, to };
    });
  };

  // Keyboard shortcuts and the command palette play, pause and jump here
  const commandRef = React.useRef<(cmd: string) => void>(() => {});
  commandRef.current = (cmd: string) => {
    if (!canControl) return;
    if (cmd === "toggle") void togglePlay();
    else if (cmd === "back10") seek(timeNow() - 10);
    else if (cmd === "forward10") seek(timeNow() + 10);
    else if (cmd === "back1") seek(timeNow() - 1);
    else if (cmd === "forward1") seek(timeNow() + 1);
    else if (cmd === "loop") stepLoop();
    else if (/^tenth[0-9]$/.test(cmd)) seek((playLength() * Number(cmd.slice(5))) / 10);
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
    media.key,
    soundCheck?.status === "DONE" ? soundCheck.summary?.marks : null,
  );
  const addMarkerHere = React.useCallback(() => {
    markers.add(getTime());
  }, [markers, getTime]);
  const addMarkerRef = React.useRef(addMarkerHere);
  addMarkerRef.current = addMarkerHere;
  const canMark = showDeck && canControl;
  React.useEffect(() => {
    if (!canMark) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "m" && e.key !== "M") return;
      if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (el?.isContentEditable || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        // The volume slider is an input too, but nothing is typed into it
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

  const toggleAutoload = () => {
    setAutoload((a) => {
      writePref(AUTOLOAD_KEY, a ? 0 : 1);
      return !a;
    });
  };

  // The play and pause keys on a keyboard or headset, and the computer's own
  // media panel, work the song too
  const mediaTitle = track?.songName ?? null;
  const mediaArtist = track?.artistName ?? "";
  React.useEffect(() => {
    const session = typeof navigator === "undefined" ? undefined : navigator.mediaSession;
    if (!session || !hasNativeAudio || !mediaTitle || typeof MediaMetadata === "undefined") return;
    session.metadata = new MediaMetadata({
      title: mediaTitle,
      artist: mediaArtist,
      artwork: media.artworkUrl ? [{ src: media.artworkUrl }] : [],
    });
    const handlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ["play", () => audioRef.current?.paused && commandRef.current("toggle")],
      ["pause", () => !audioRef.current?.paused && commandRef.current("toggle")],
      ["seekbackward", () => commandRef.current("back10")],
      ["seekforward", () => commandRef.current("forward10")],
      ["seekto", (d) => d.seekTime != null && seekRef.current(d.seekTime)],
    ];
    const set = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        session.setActionHandler(action, handler);
      } catch {
        /* this browser doesn't have that key */
      }
    };
    for (const [action, handler] of handlers) set(action, handler);
    return () => {
      session.metadata = null;
      for (const [action] of handlers) set(action, null);
    };
  }, [hasNativeAudio, mediaTitle, mediaArtist, media.artworkUrl]);

  const shownDuration = (viaEmbed ? embedPlayer.duration : duration) || track?.durationSeconds || 0;
  const playing = viaEmbed ? embedPlayer.playing : isPlaying;
  const waiting = viaEmbed ? embedPlayer.buffering : buffering && isPlaying;
  const timeLeft = Math.max(shownDuration - position, 0);
  const loopHint = !loop ? "Loop from here" : loop.to === null ? "Loop ends here" : "Stop the loop";
  const clock = (s: number) => (s < 1 ? "0:00" : formatDuration(s));
  const VolumeIcon = muted || volume === 0 ? VolumeX : volume < 0.5 ? Volume1 : Volume2;

  return (
    <section className="flex flex-col min-h-0 h-full" aria-label="Player">
      {/* Persistent audio element: never conditionally rendered */}
      <audio
        key={audioGen}
        ref={audioRef}
        preload="auto"
        onCanPlay={(e) => {
          const audio = e.currentTarget;
          setBuffering(false);
          if (playAfterRecoverRef.current) {
            playAfterRecoverRef.current = false;
            audio.volume = baseVolume();
            audio.muted = muted;
            setPlayError(null);
            audio.play().catch((err) => {
              if ((err as { name?: string })?.name === "AbortError") return;
              setIsPlaying(false);
              setPlayError("Press play to start this song.");
            });
          }
        }}
        onPlay={() => {
          setIsPlaying(true);
        }}
        onPause={() => setIsPlaying(false)}
        onWaiting={() => setBuffering(true)}
        onPlaying={() => setBuffering(false)}
        onTimeUpdate={(e) => {
          const audio = e.currentTarget;
          if (pendingSeekRef.current === null && !audio.seeking) onTime(audio.currentTime, !audio.paused);
        }}
        onLoadedMetadata={(e) => {
          if (loadTimer.current) clearTimeout(loadTimer.current);
          loadTimer.current = null;
          const audio = e.currentTarget;
          setDuration(Number.isFinite(audio.duration) ? audio.duration : 0);
          if (pendingSeekRef.current !== null) {
            if (pendingSeekRef.current > 0) audio.currentTime = pendingSeekRef.current;
            pendingSeekRef.current = null;
          }
        }}
        onEnded={() => onEndedRef.current()}
        onError={() => {
          if (media.audioUrl && !recover(isPlaying || playAfterRecoverRef.current)) {
            setPlayError("This song's file couldn't be played. Try reloading the page.");
          }
        }}
        className="hidden"
      />

      <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden lg:[container-type:size]">
        <div className="mx-auto w-full max-w-xl px-4 sm:px-6 py-5 flex flex-col items-center gap-4">
          {/* What's loaded */}
          <div className="text-center space-y-1 w-full min-w-0">
            <h2 className="text-2xl sm:text-3xl font-bold text-zinc-50 truncate text-glow">
              {!showDeck ? "You're offline" : track?.songName ?? "No track loaded"}
            </h2>
            {previewing && (
              <p className="inline-flex items-center gap-1.5 rounded-full border border-zinc-700 bg-zinc-900 px-2.5 py-0.5 text-xs font-semibold text-zinc-300">
                <span className="h-1.5 w-1.5 rounded-full bg-zinc-400" /> Offline, from your last live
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
                    <span className="text-[11px] text-zinc-500">Automatic check, can make mistakes</span>
                  )}
                </div>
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

          {/* Artwork / offline art */}
          <div className="w-full">
            {!showDeck ? (
              <OfflineArt onGoLive={onGoLive} />
            ) : loading ? (
              <div className={`aspect-square w-full ${ART_SIZE} mx-auto rounded-2xl bg-zinc-900 border border-zinc-800 flex items-center justify-center`}>
                <Loader2 className="h-6 w-6 animate-spin text-zinc-400" />
              </div>
            ) : embed ? (
              <EmbeddedPlayer
                key={embed.src}
                embed={embed}
                frame={embedPlayer.frame}
                title={`${track?.songName ?? "Song"} on ${link?.label ?? "its site"}`}
              />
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

          {/* The controls: right under the artwork, and always in reach while the
              host scrolls through the notes and the sound check */}
          {showDeck && (
            <div className="@container z-20 w-full rounded-2xl border border-white/10 bg-zinc-950/95 p-3 sm:p-4 shadow-[0_20px_60px_-30px_rgb(0_0_0/0.9)] lg:sticky lg:top-0">
              <div className="grid grid-cols-[auto_1fr] items-center gap-3 @min-[30rem]:grid-cols-[1fr_auto_1fr]">
                {/* Play */}
                <div className="col-span-2 flex items-center justify-center gap-2 @min-[30rem]:col-span-1 @min-[30rem]:col-start-2 @min-[30rem]:row-start-1">
                  <JumpButton back onClick={() => seek(timeNow() - 10)} disabled={!canControl} />
                  <Tip label={playing ? "Pause" : "Play"} keys="Space">
                    <button
                      type="button"
                      onClick={togglePlay}
                      disabled={!canControl}
                      aria-label={playing ? "Pause" : "Play"}
                      aria-busy={waiting}
                      className={`relative h-16 w-16 rounded-full bg-gradient-to-br from-violet-500 to-violet-400 text-white flex items-center justify-center ring-1 ring-inset ring-white/25 glow-lg hover:scale-105 active:scale-95 disabled:from-zinc-800 disabled:via-zinc-800 disabled:to-zinc-800 disabled:text-zinc-400 disabled:shadow-none transition-all ${
                        playing && !waiting ? "animate-[qt-pulse-ring_2s_ease-out_infinite]" : ""
                      }`}
                    >
                      {playing ? <Pause className="h-7 w-7 fill-current" /> : <Play className="h-7 w-7 fill-current ml-1" />}
                      {waiting && (
                        <span
                          aria-hidden="true"
                          className="absolute -inset-1 animate-spin rounded-full border-2 border-transparent border-t-zinc-50"
                        />
                      )}
                    </button>
                  </Tip>
                  <JumpButton onClick={() => seek(timeNow() + 10)} disabled={!canControl} />
                </div>

                {/* Next song */}
                {isLive && (
                  <div className="flex flex-col items-start gap-1.5 @min-[30rem]:col-start-1 @min-[30rem]:row-start-1">
                    <Tip label="Load the next song" keys="N">
                      <button
                        type="button"
                        onClick={onLoadNext}
                        disabled={busyKey === "play-next" || waitingCount === 0}
                        className="qt-press inline-flex items-center gap-2 h-11 px-3.5 rounded-xl bg-gradient-to-r from-violet-600 to-violet-400 hover:brightness-110 text-white text-sm font-bold ring-1 ring-inset ring-white/15 disabled:opacity-40"
                      >
                        {busyKey === "play-next" ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Download className="h-4 w-4" />
                        )}
                        Load next
                        {waitingCount > 0 && (
                          <span className="rounded-md bg-white/20 px-1.5 py-0.5 text-xs font-bold tabular-nums">
                            {waitingCount}
                          </span>
                        )}
                      </button>
                    </Tip>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={autoload}
                      onClick={toggleAutoload}
                      className="inline-flex min-h-6 pointer-coarse:min-h-9 items-center gap-2 text-xs font-semibold text-zinc-400 hover:text-zinc-200"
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

                {/* Where this song goes */}
                <div
                  className={`flex items-center justify-self-end self-start @min-[30rem]:col-start-3 @min-[30rem]:row-start-1 @min-[30rem]:self-center ${
                    isLive ? "" : "col-span-2 @min-[30rem]:col-span-1"
                  }`}
                >
                  {isLive ? (
                    <>
                      <SongButton
                        label="Mark played"
                        name="Played"
                        keys="D"
                        onClick={onComplete}
                        disabled={!entryId}
                        busy={busyKey === "complete-current"}
                        tone="success"
                      >
                        <CheckCircle2 className="h-5 w-5" />
                      </SongButton>
                      <SongButton
                        label="Send to History"
                        name="History"
                        keys="S"
                        onClick={onSkip}
                        disabled={!entryId}
                        busy={busyKey === "skip-current"}
                      >
                        <History className="h-5 w-5" />
                      </SongButton>
                      <SongButton
                        label="Put back in the queue"
                        name="Queue"
                        keys="B"
                        onClick={onClear}
                        disabled={!entryId}
                        busy={busyKey === "clear-player"}
                      >
                        <Undo2 className="h-5 w-5" />
                      </SongButton>
                    </>
                  ) : (
                    <SongButton label="Stop listening" name="Close" onClick={() => onClosePreview?.()}>
                      <X className="h-5 w-5" />
                    </SongButton>
                  )}
                </div>
              </div>

              {canControl && (
                <div className="mt-4">
                  <Timeline
                    duration={shownDuration}
                    position={position}
                    getTime={getTime}
                    playing={playing}
                    onSeek={seek}
                    wave={local.wave}
                    waveLoading={hasNativeAudio && local.status === "loading"}
                    markers={markers.markers}
                    loop={loop}
                    closeUp={closeUp}
                  />
                  <div className="mt-1.5 flex items-center justify-between text-xs font-semibold tabular-nums text-zinc-300">
                    <span>{clock(position)}</span>
                    <button
                      type="button"
                      onClick={() =>
                        setShowTimeLeft((on) => {
                          writePref(TIME_LEFT_KEY, on ? 0 : 1);
                          return !on;
                        })
                      }
                      aria-label={showTimeLeft ? "Show the song's length" : "Show the time left"}
                      className="-my-1 -mr-1 rounded px-1 py-1 pointer-coarse:px-3 pointer-coarse:py-3 text-zinc-400 hover:text-zinc-100"
                    >
                      {showTimeLeft ? `-${clock(timeLeft)}` : formatDuration(shownDuration)}
                    </button>
                  </div>
                </div>
              )}

              {playError && (
                <p role="alert" className="mt-2 text-xs text-amber-400">
                  {playError}
                </p>
              )}

              {/* The artist's "start here" mark, and the timed play's countdown */}
              {isLive && canControl && ((track?.startAtSeconds ?? 0) > 0 || timedSeconds > 0) && (
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                  {track?.startAtSeconds != null && track.startAtSeconds > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        seek(track.startAtSeconds!);
                        heardRef.current = 0;
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-violet-500/40 bg-violet-500/10 px-3 font-semibold text-violet-200 hover:bg-violet-500/20"
                      title="The artist marked where the best part begins"
                    >
                      <Flag className="h-3.5 w-3.5" /> Jump to the start mark ({formatDuration(track.startAtSeconds)})
                    </button>
                  )}
                  {timedSeconds > 0 && (
                    <span className={`inline-flex h-9 items-center gap-1.5 rounded-lg px-3 font-semibold tabular-nums ${timeUp ? "bg-amber-500/15 text-amber-200" : "bg-zinc-800 text-zinc-200"}`}>
                      <Timer className="h-3.5 w-3.5" />
                      {timeUp
                        ? "Time's up"
                        : playing || heardRef.current > 0
                          ? `Timed play: ${clock(Math.max(0, timedSeconds - heardRef.current))} left`
                          : `Timed play: ${formatDuration(timedSeconds)}`}
                    </span>
                  )}
                </div>
              )}

              {/* Sound and playback */}
              {(canControl || !track) && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <div className="flex min-w-32 flex-1 items-center gap-1.5">
                    <Tip label={muted ? "Unmute the song" : "Mute the song"}>
                      <button
                        type="button"
                        onClick={() => setMuted((m) => !m)}
                        aria-label={muted ? "Unmute the song" : "Mute the song"}
                        className="flex h-9 w-9 pointer-coarse:h-11 pointer-coarse:w-11 items-center justify-center rounded-lg text-zinc-300 hover:bg-zinc-800 hover:text-zinc-50"
                      >
                        <VolumeIcon className="h-4 w-4" />
                      </button>
                    </Tip>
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
                          aria-valuetext={`${Math.round((muted ? 0 : volume) * 100)}%`}
                          className="console-range min-w-0 flex-1"
                          style={{ ["--at" as any]: muted ? 0 : volume }}
                        />
                      </>
                    ) : (
                      <span className="text-xs text-zinc-400">Use your device&apos;s volume buttons.</span>
                    )}
                  </div>
                  {canControl && (
                    <>
                      <Tip label={loopHint} keys="L">
                        <button
                          type="button"
                          onClick={stepLoop}
                          aria-label={loopHint}
                          className={`${TOOL} px-2.5 ${toolTint(Boolean(loop))} tabular-nums`}
                        >
                          <Repeat className="h-3.5 w-3.5" />
                          {!loop
                            ? "Loop"
                            : loop.to === null
                              ? `From ${clock(loop.from)}, set end`
                              : `${clock(loop.from)} to ${clock(loop.to)}`}
                        </button>
                      </Tip>
                      {local.wave && (
                        <Tip label={closeUp ? "Hide the close-up" : "Show the close-up"}>
                          <button
                            type="button"
                            aria-pressed={closeUp}
                            aria-label="Close-up of the waveform"
                            onClick={() =>
                              setCloseUp((on) => {
                                writePref(CLOSE_UP_KEY, on ? 0 : 1);
                                return !on;
                              })
                            }
                            className={`${TOOL} w-9 justify-center px-0 pointer-coarse:w-11 ${toolTint(closeUp)}`}
                          >
                            <AudioWaveform className="h-4 w-4" />
                          </button>
                        </Tip>
                      )}
                      {hasNativeAudio && (
                        <Tip label="Fade in on play and out on pause, over 2 seconds" align="end">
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
                            className={`${TOOL} px-2.5 ${toolTint(fadeOn)}`}
                          >
                            Fade
                          </button>
                        </Tip>
                      )}
                      <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-400">
                        Timed
                        <select
                          aria-label="Timed play: stop after"
                          value={timedSeconds}
                          onChange={(e) => {
                            const v = Number(e.target.value);
                            setTimedSeconds(v);
                            writePref(TIMED_KEY, v);
                            heardRef.current = 0;
                            setTimeUp(false);
                          }}
                          className="h-9 pointer-coarse:h-11 rounded-lg border border-zinc-700 bg-zinc-900 px-1.5 text-xs font-semibold text-zinc-200 focus:border-violet-500 focus:outline-none"
                        >
                          {TIMED_CHOICES.map((sec) => (
                            <option key={sec} value={sec}>
                              {sec === 0 ? "Off" : sec % 60 === 0 ? `${sec / 60} min` : `${formatDuration(sec)}`}
                            </option>
                          ))}
                        </select>
                      </label>
                    </>
                  )}
                </div>
              )}

              {!canControl && track && (
                <p className="mt-3 text-xs text-zinc-400">
                  {embed
                    ? `Use the controls inside the ${link?.label ?? "song's"} player above. Press Played when it's finished.`
                    : link
                      ? `This is a link. It opens on ${link.label} in a new tab. Press Played when it's finished.`
                      : "Getting the song…"}
                </p>
              )}
            </div>
          )}

          {/* Link tracks: open on their own site (also offered under an embedded player) */}
          {showDeck && track && link && (
            <a
              href={link.url}
              target="_blank"
              rel="noopener noreferrer"
              className={`inline-flex items-center gap-2 rounded-xl font-bold transition-colors ${
                embed
                  ? "h-10 border border-zinc-700 px-4 text-xs text-zinc-200 hover:bg-zinc-800"
                  : "h-12 bg-zinc-100 px-6 text-sm text-zinc-900 hover:bg-white"
              }`}
            >
              <PlatformIcon platform={link.platform} className="h-4 w-4" />
              Open on {link.label}
              <ExternalLink className="h-3.5 w-3.5 opacity-60" />
            </a>
          )}

          {showDeck && track && artistNote && (
            <figure className="w-full rounded-xl border border-violet-500/25 bg-violet-500/[0.07] px-4 py-2.5 text-left">
              <figcaption className="flex items-center gap-1.5 text-xs font-bold text-violet-300">
                <MessageSquareQuote className="h-3.5 w-3.5" /> Note from the artist
              </figcaption>
              <blockquote className="mt-1 text-sm text-zinc-200 whitespace-pre-line break-words">{artistNote}</blockquote>
            </figure>
          )}

          {canMark && (
            <MarkerControls
              markers={markers.markers}
              position={position}
              full={markers.full}
              onAdd={addMarkerHere}
              onJump={seek}
              onRemove={markers.remove}
              onClear={markers.clear}
            />
          )}
          {showDeck && hasNativeAudio && (
            <SoundCheckPanel info={soundCheck} onJump={seek} hiddenAuto={markers.hiddenAuto} onRestoreAuto={markers.restoreAuto} />
          )}
        </div>
      </div>
    </section>
  );
}

/** Names a control, with its shortcut, on hover and on keyboard focus */
function Tip({
  label,
  keys,
  align = "center",
  children,
}: {
  label: string;
  keys?: string;
  /** "end" keeps the name inside the player for controls at its right edge */
  align?: "center" | "end";
  children: React.ReactNode;
}) {
  return (
    <span className="group/tip relative inline-flex">
      {children}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute top-full z-30 mt-1 hidden w-max max-w-44 items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs font-semibold text-zinc-100 shadow-lg group-hover/tip:flex group-has-[:focus-visible]/tip:flex ${
          align === "end" ? "right-0" : "left-1/2 -translate-x-1/2"
        }`}
      >
        {label}
        {keys && <kbd className="rounded border border-zinc-600 px-1 font-sans text-[11px] text-zinc-300">{keys}</kbd>}
      </span>
    </span>
  );
}

/** Jump 10 seconds back or forward */
function JumpButton({ back = false, onClick, disabled }: { back?: boolean; onClick: () => void; disabled: boolean }) {
  const label = back ? "Back 10 seconds" : "Forward 10 seconds";
  const Icon = back ? RotateCcw : RotateCw;
  return (
    <Tip label={label} keys={back ? "←" : "→"}>
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        aria-label={label}
        className="qt-press relative flex h-12 w-12 items-center justify-center rounded-full text-zinc-200 hover:bg-zinc-800 hover:text-zinc-50 disabled:opacity-30"
      >
        <Icon className="h-8 w-8" strokeWidth={1.5} />
        <span className="absolute text-[11px] font-bold tabular-nums">10</span>
      </button>
    </Tip>
  );
}

/** What happens to the song next: a picture with its name under it */
function SongButton({
  label,
  name,
  keys,
  onClick,
  disabled,
  busy,
  tone = "default",
  children,
}: {
  label: string;
  /** The short name under the picture */
  name: string;
  keys?: string;
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  tone?: "default" | "success";
  children: React.ReactNode;
}) {
  return (
    <Tip label={label} keys={keys} align="end">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled || busy}
        aria-label={label}
        className={`qt-press flex h-12 w-12 flex-col items-center justify-center gap-0.5 rounded-lg disabled:opacity-30 ${
          tone === "success"
            ? "text-emerald-400 hover:bg-emerald-500/15"
            : "text-zinc-300 hover:bg-zinc-800 hover:text-zinc-50"
        }`}
      >
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : children}
        <span className="text-[11px] font-semibold leading-none">{name}</span>
      </button>
    </Tip>
  );
}

const TOOL = "inline-flex h-9 pointer-coarse:h-11 items-center gap-1.5 rounded-lg border text-xs font-semibold transition-colors";
const toolTint = (on: boolean) =>
  on
    ? "border-violet-500/50 bg-violet-500/15 text-violet-100"
    : "border-zinc-700 text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100";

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
    <div className={`relative w-full ${ART_SIZE} mx-auto`}>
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
    <div className="aspect-square w-full max-w-[min(24rem,34dvh)] mx-auto rounded-2xl border border-dashed border-zinc-700 bg-zinc-900/50 flex flex-col items-center justify-center gap-4 p-6 text-center">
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

function EmbeddedPlayer({
  embed,
  title,
  frame,
}: {
  embed: Embed;
  title: string;
  frame: React.RefObject<HTMLIFrameElement | null>;
}) {
  return (
    <div
      className={`relative w-full max-w-[36rem] mx-auto overflow-hidden rounded-2xl border border-white/10 bg-black shadow-2xl shadow-black/60 ${
        embed.kind === "youtube"
          ? "aspect-video lg:max-w-[clamp(20rem,(100cqh_-_25rem)*16/9,36rem)]"
          : "h-[20rem] lg:h-[clamp(10.5rem,100cqh_-_25rem,20rem)]"
      }`}
    >
      <iframe
        ref={frame}
        src={embed.src}
        title={title}
        className="absolute inset-0 h-full w-full"
        allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
        allowFullScreen
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </div>
  );
}
