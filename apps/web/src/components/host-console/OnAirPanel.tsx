"use client";

import * as React from "react";
import { Headphones, Loader2, Mic, MicOff, Music, Radio, SlidersHorizontal, X } from "lucide-react";
import { api } from "@/lib/api";
import { onAirSupported, tabAudioSupported, type useOnAir } from "./useOnAir";
import { TAKEN_KEYS, keyFromEvent, keyLabel, readOnAirPrefs, saveOnAirPrefs, useMuteKey } from "./onAirPrefs";

type OnAir = ReturnType<typeof useOnAir>;

/** How long the host has been streaming, as h:mm:ss */
export function useOnAirClock(startedAt: number | null) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!startedAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [startedAt]);
  if (!startedAt) return "0:00";
  const s = Math.max(0, Math.floor((now - startedAt) / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/**
 * Host: stream this live's audio on TheQueue. Listeners hear it on the station
 * page. The first time, the host agrees to the streaming terms.
 */
export function OnAirPanel({
  onAir,
  termsAccepted,
  onTermsAccepted,
  slug,
  onClose,
}: {
  onAir: OnAir;
  termsAccepted: boolean;
  onTermsAccepted: () => void;
  slug: string;
  onClose: () => void;
}) {
  const [agree, setAgree] = React.useState(false);
  const [saving, setSaving] = React.useState(false);
  const [termsError, setTermsError] = React.useState<string | null>(null);
  const [mics, setMics] = React.useState<MediaDeviceInfo[]>([]);
  // Last time's choices, so Go live can start the stream by itself next time
  const saved = React.useMemo(() => readOnAirPrefs({ includeSongs: tabAudioSupported() }), []);
  const [micId, setMicId] = React.useState<string>(saved.micId);
  const [micCleanup, setMicCleanup] = React.useState(saved.micCleanup);
  const [extraId, setExtraId] = React.useState<string>(saved.extraId);
  const [includeSongs, setIncludeSongs] = React.useState(saved.includeSongs && tabAudioSupported());
  const clock = useOnAirClock(onAir.startedAt);
  const live = onAir.status === "on" || onAir.status === "reconnecting";

  React.useEffect(() => {
    if (!termsAccepted || !navigator.mediaDevices?.enumerateDevices) return;
    void navigator.mediaDevices.enumerateDevices().then((d) => setMics(d.filter((x) => x.kind === "audioinput" && x.deviceId)));
  }, [termsAccepted, onAir.status]);

  const accept = async () => {
    setSaving(true);
    setTermsError(null);
    try {
      await api.host.acceptOnSiteStreamingTerms();
      onTermsAccepted();
    } catch (e: any) {
      setTermsError(e?.message || "Couldn't save. Try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Stream on TheQueue">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/75 backdrop-blur-sm" />
      <div className="qt-pop relative w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-zinc-100">
              <Radio className="h-5 w-5 text-rose-400" /> Stream on TheQueue
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              Listeners hear your mic and the songs right on your station page, instead of TikTok or Twitch. Audio only.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800">
            <X className="h-4 w-4" />
          </button>
        </div>

        {!termsAccepted ? (
          <div className="space-y-3">
            <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-4 text-sm text-zinc-300 space-y-2">
              <p className="font-semibold text-zinc-100">Streaming terms</p>
              <p>When you stream on TheQueue:</p>
              <ul className="list-disc pl-5 space-y-1">
                <li>
                  No hate speech. Don&apos;t attack or put people down for their race, ethnicity, nationality, religion,
                  gender, sexual orientation, disability or anything like that.
                </li>
                <li>TheQueue can stop your stream or turn off streaming for your station if you break this.</li>
              </ul>
              <p className="text-zinc-400">Anything else is up to you.</p>
            </div>
            <label className="flex items-start gap-2 text-sm text-zinc-200">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 accent-rose-500" />
              I agree to the streaming terms
            </label>
            {termsError && <p className="text-sm text-rose-400">{termsError}</p>}
            <button
              type="button"
              disabled={!agree || saving}
              onClick={accept}
              className="inline-flex w-full items-center justify-center gap-2 h-10 rounded-lg bg-rose-500 hover:bg-rose-400 text-sm font-bold text-white disabled:opacity-50"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} Agree and continue
            </button>
          </div>
        ) : !onAirSupported() ? (
          <p className="text-sm text-amber-300">
            This browser can&apos;t stream. Use Chrome or Edge on a computer.
          </p>
        ) : live ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3">
              <span className="flex items-center gap-2 text-sm font-bold text-rose-200">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-75" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-rose-500" />
                </span>
                {onAir.status === "reconnecting" ? "Reconnecting…" : "On air"}
              </span>
              <span className="font-mono text-sm tabular-nums text-rose-100">{clock}</span>
            </div>
            <Meter
              icon={onAir.micMuted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
              label={onAir.micMuted ? "Mic (muted)" : "Mic"}
              level={onAir.micLevel}
              volume={onAir.micVolume}
              onVolume={onAir.setMicVolume}
            />
            {onAir.extraCaptured && (
              <Meter
                icon={<SlidersHorizontal className="h-4 w-4" />}
                label="Soundboard / extra input"
                level={onAir.extraLevel}
                volume={onAir.extraVolume}
                onVolume={onAir.setExtraVolume}
              />
            )}
            {onAir.songsCaptured && (
              <Meter
                icon={<Music className="h-4 w-4" />}
                label="Songs"
                level={onAir.songLevel}
                volume={onAir.songVolume}
                onVolume={onAir.setSongVolume}
              />
            )}
            {onAir.notice && <p className="text-xs text-amber-300">{onAir.notice}</p>}
            {onAir.caughtUpAt && Date.now() - onAir.caughtUpAt < 60_000 && (
              <p className="text-xs text-amber-300">
                Your upload fell behind, so the stream jumped ahead to keep listeners live. If this keeps happening,
                your internet upload is struggling.
              </p>
            )}
            <MuteShortcut />
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={onAir.toggleMicMuted}
                className="h-10 rounded-lg border border-zinc-700 text-sm font-semibold text-zinc-200 hover:bg-zinc-800"
              >
                {onAir.micMuted ? "Unmute mic" : "Mute mic"}
              </button>
              <button
                type="button"
                onClick={onAir.stop}
                className="h-10 rounded-lg bg-rose-500 hover:bg-rose-400 text-sm font-bold text-white"
              >
                Stop streaming
              </button>
            </div>
            <p className="text-[11px] text-zinc-500">
              Listeners are on{" "}
              <a href={`/${slug}`} target="_blank" rel="noreferrer" className="underline hover:text-zinc-300">
                your station page
              </a>
              . Keep this tab open while you stream; you can close this box.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-300">Microphone</span>
              <select
                value={micId}
                onChange={(e) => setMicId(e.target.value)}
                className="h-10 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100"
              >
                <option value="">Default microphone</option>
                {mics.map((m, i) => (
                  <option key={m.deviceId} value={m.deviceId}>
                    {m.label || `Microphone ${i + 1}`}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-start gap-2 text-sm text-zinc-200">
              <input
                type="checkbox"
                checked={micCleanup}
                onChange={(e) => setMicCleanup(e.target.checked)}
                className="mt-0.5 accent-rose-500"
              />
              <span>
                Voice cleanup
                <span className="block text-xs text-zinc-500">
                  Cuts background noise on your mic. Turn it off if your mic line carries a mixer, soundboard or music, so
                  it comes through untouched.
                </span>
              </span>
            </label>
            <label className="block space-y-1">
              <span className="text-xs font-semibold text-zinc-300">Soundboard or extra input (optional)</span>
              <select
                value={extraId}
                onChange={(e) => setExtraId(e.target.value)}
                className="h-10 w-full rounded-lg border border-zinc-800 bg-zinc-950 px-3 text-sm text-zinc-100"
              >
                <option value="">None</option>
                {mics
                  .filter((m) => m.deviceId !== micId && m.deviceId !== "default")
                  .map((m, i) => (
                    <option key={m.deviceId} value={m.deviceId}>
                      {m.label || `Input ${i + 1}`}
                    </option>
                  ))}
              </select>
              <span className="block text-xs text-zinc-500">
                A soundboard app, mixer, audio interface or virtual cable (like VoiceMeeter). It&apos;s mixed in as is,
                with its own volume. Your browser lists it once it&apos;s plugged in or running.
              </span>
            </label>
            <label className={`flex items-start gap-2 text-sm ${tabAudioSupported() ? "text-zinc-200" : "text-zinc-500"}`}>
              <input
                type="checkbox"
                checked={includeSongs}
                disabled={!tabAudioSupported()}
                onChange={(e) => setIncludeSongs(e.target.checked)}
                className="mt-0.5 accent-rose-500"
              />
              <span>
                Include the songs
                <span className="block text-xs text-zinc-500">
                  {tabAudioSupported()
                    ? "Your browser will ask what to share: pick this tab and turn on \u201cAlso share tab audio\u201d."
                    : "Needs Chrome or Edge on a computer. Listeners will hear your mic only."}
                </span>
              </span>
            </label>
            <p className="flex items-start gap-2 text-xs text-zinc-400">
              <Headphones className="mt-0.5 h-4 w-4 shrink-0" />
              Wear headphones, so your mic doesn&apos;t pick up the songs from your speakers.
            </p>
            <MuteShortcut />
            {onAir.error && <p className="text-sm text-rose-400">{onAir.error}</p>}
            <button
              type="button"
              disabled={onAir.status === "starting"}
              onClick={() => {
                saveOnAirPrefs({ micId, micCleanup, extraId, includeSongs });
                void onAir.start({ micDeviceId: micId || undefined, micCleanup, extraDeviceId: extraId || undefined, includeSongs });
              }}
              className="inline-flex w-full items-center justify-center gap-2 h-11 rounded-lg bg-rose-500 hover:bg-rose-400 text-sm font-bold text-white disabled:opacity-60"
            >
              {onAir.status === "starting" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radio className="h-4 w-4" />}
              Start streaming
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function Meter({
  icon,
  label,
  level,
  volume,
  onVolume,
}: {
  icon: React.ReactNode;
  label: string;
  level: number;
  volume: number;
  onVolume: (v: number) => void;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs text-zinc-300">
        <span className="flex items-center gap-1.5">
          {icon} {label}
        </span>
        <span className="tabular-nums text-zinc-500">{Math.round(volume * 100)}%</span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
        <div
          className={`h-full rounded-full transition-[width] duration-100 ${level > 0.9 ? "bg-rose-500" : "bg-emerald-500"}`}
          style={{ width: `${Math.round(level * 100)}%` }}
        />
      </div>
      <input
        type="range"
        min={0}
        max={1.5}
        step={0.05}
        value={volume}
        onChange={(e) => onVolume(Number(e.target.value))}
        aria-label={`${label} volume`}
        className="w-full accent-rose-500"
      />
    </div>
  );
}

/** The host picks the key that mutes and unmutes their mic */
function MuteShortcut() {
  const key = useMuteKey();
  const [listening, setListening] = React.useState(false);
  const [note, setNote] = React.useState<string | null>(null);
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg border border-zinc-800 bg-zinc-950/50 px-3 py-2">
      <div className="min-w-0">
        <p className="text-xs font-semibold text-zinc-300">Mute shortcut</p>
        <p className="text-[11px] text-zinc-500">
          {note ?? "Works while the console tab is in front (not while typing in a box)."}
        </p>
      </div>
      <button
        type="button"
        onClick={() => {
          setListening(true);
          setNote("Press the key you want…");
        }}
        onBlur={() => {
          setListening(false);
          setNote(null);
        }}
        onKeyDown={(e) => {
          if (!listening) return;
          e.preventDefault();
          e.stopPropagation();
          if (e.key === "Escape") {
            setListening(false);
            setNote(null);
            return;
          }
          if (e.ctrlKey || e.metaKey || e.altKey || ["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;
          const k = keyFromEvent(e);
          if (TAKEN_KEYS.has(k)) {
            setNote(`${keyLabel(k)} is already a console shortcut. Pick another key.`);
            return;
          }
          saveOnAirPrefs({ muteKey: k });
          setListening(false);
          setNote(null);
        }}
        aria-label={`Mute shortcut: ${keyLabel(key)}. Press to change`}
        className={`h-9 min-w-[3.5rem] rounded-lg border px-3 font-mono text-sm font-bold ${
          listening ? "border-rose-500 bg-rose-500/15 text-rose-100 animate-pulse" : "border-zinc-700 text-zinc-100 hover:bg-zinc-800"
        }`}
      >
        {listening ? "…" : keyLabel(key)}
      </button>
    </div>
  );
}
