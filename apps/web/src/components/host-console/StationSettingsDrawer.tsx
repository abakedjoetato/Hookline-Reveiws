"use client";

import { ScheduleEditor } from "./ScheduleEditor";
import { ModeratorsEditor } from "./ModeratorsEditor";
import { QueueCapsEditor } from "./QueueCapsEditor";
import * as React from "react";
import {
  HostStationDetail,
  HostStationSettings,
  StationBlockedUserSummary,
  StationPriorityTier,
  StreamingPlatform,
  UpdateStationDto,
} from "@platform/types";
import { Check, Loader2, X } from "lucide-react";
import { api } from "@/lib/api";
import { HostPriorityTierManager } from "@/components/HostPriorityTierManager";
import { ImageUpload, imageUrlForKey, pictureTarget } from "@/components/ImageUpload";
import { ControlKeysPanel } from "./ControlKeysPanel";

export type SettingsTab = "general" | "submission" | "tiers" | "limits" | "visibility" | "golive" | "schedule" | "moderators" | "blocked";

const TABS: { id: SettingsTab; label: string }[] = [
  { id: "general", label: "General" },
  { id: "submission", label: "Submission page" },
  { id: "tiers", label: "Priority tiers" },
  { id: "limits", label: "Limits" },
  { id: "visibility", label: "Public queue" },
  { id: "golive", label: "Go-live defaults" },
  { id: "schedule", label: "Schedule" },
  { id: "moderators", label: "Moderators" },
  { id: "blocked", label: "Blocked" },
];

const DEFAULT_SETTINGS: HostStationSettings = {
  repeatsAllowed: false,
  duplicateTracksAllowed: false,
  publicQueueVisibilityMode: "SHOW_FULL_TRACK_INFORMATION",
  showSongNamePublicly: true,
  showArtistNamePublicly: true,
  showTierPublicly: true,
  showCurrentTrackPublicly: true,
  defaultSubmissionsOpen: true,
  defaultFreeLineOpen: true,
  defaultPaidSubmissionsOpen: true,
  maxActivePerArtist: null,
  maxTotalPerArtist: null,
  freeTracksPerArtist: 1,
  artistMaxActive: null,
  artistMaxTotal: null,
  artistFreePerLive: null,
  paidCountsTowardLimits: false,
  liveTitle: null,
  freeSkipTierId: null,
  showTopSupporters: true,
  showAiFlags: false,
  songAlerts: true,
  evenVolume: { enabled: true, level: "NORMAL", boostQuiet: true },
  queueRules: { freeTurnEvery: null, noSameArtistTwice: false },
  guestSubmissions: false,
  queueCaps: { freeLine: null, tiers: {} },
};

interface Props {
  open: boolean;
  initialTab?: SettingsTab;
  station: HostStationDetail;
  onClose: () => void;
  onSaved: (station: HostStationDetail) => void;
}

/**
 * Every station setting in one place. Works the same live or offline; while
 * live, tier changes apply from the next broadcast (what people already paid
 * for this broadcast never changes).
 */
export function StationSettingsDrawer({ open, initialTab = "general", station, onClose, onSaved }: Props) {
  const [tab, setTab] = React.useState<SettingsTab>(initialTab);
  React.useEffect(() => {
    if (open) setTab(initialTab);
  }, [open, initialTab]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Station settings">
      <button type="button" aria-label="Close settings" onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div className="relative h-full w-full max-w-2xl bg-zinc-950 border-l border-zinc-800 shadow-2xl flex flex-col">
        <header className="flex items-center justify-between px-5 py-4 border-b border-zinc-800">
          <div>
            <h2 className="text-lg font-bold text-zinc-50">Station settings</h2>
            <p className="text-xs text-zinc-400">
              {station.isLive
                ? "Changes save now. Limits apply straight away; tier changes apply from your next broadcast."
                : "You're offline. Everything here is saved for your next broadcast."}
            </p>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
        </header>

        <nav className="flex gap-1 px-4 border-b border-zinc-800 overflow-x-auto" aria-label="Settings sections">
          {TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              aria-current={tab === t.id ? "page" : undefined}
              className={`px-3 py-3 text-xs font-bold uppercase tracking-wider whitespace-nowrap border-b-2 -mb-px transition-colors ${
                tab === t.id ? "border-violet-500 text-violet-300" : "border-transparent text-zinc-400 hover:text-zinc-300"
              }`}
            >
              {t.label}
            </button>
          ))}
        </nav>

        <div className="flex-1 overflow-y-auto p-5">
          {tab === "tiers" ? (
            <div className="space-y-6">
              <FreeSkipTierPicker station={station} onSaved={onSaved} />
              <HostPriorityTierManager />
            </div>
          ) : tab === "blocked" ? (
            <BlockedList />
          ) : tab === "schedule" ? (
            <ScheduleEditor hostName={station.hostName || station.stationName} photoUrl={imageUrlForKey(station.profileImageKey)} />
          ) : tab === "moderators" ? (
            <ModeratorsEditor />
          ) : tab === "limits" ? (
            <div className="space-y-8">
              <SettingsForm key={tab} tab={tab} station={station} onSaved={onSaved} />
              <QueueCapsEditor station={station} onSaved={onSaved} />
            </div>
          ) : (
            <SettingsForm key={tab} tab={tab} station={station} onSaved={onSaved} />
          )}
        </div>
      </div>
    </div>
  );
}

function SettingsForm({
  tab,
  station,
  onSaved,
}: {
  tab: Exclude<SettingsTab, "tiers" | "blocked">;
  station: HostStationDetail;
  onSaved: (station: HostStationDetail) => void;
}) {
  const initial = station.hostSettings ?? DEFAULT_SETTINGS;
  const [form, setForm] = React.useState({
    description: station.description || "",
    primaryStreamingPlatform: station.primaryStreamingPlatform || StreamingPlatform.TWITCH,
    streamUrl: station.streamUrl || "",
    discordUrl: station.discordUrl || "",
    acceptedContentRules: station.acceptedContentRules || "",
    explicitContentAllowed: station.explicitContentAllowed ?? true,
    maxTrackDurationSeconds: station.maxTrackDurationSeconds || 600,
    ...initial,
    liveTitle: initial.liveTitle ?? "",
    showAiFlags: initial.showAiFlags ?? false,
    songAlerts: initial.songAlerts ?? true,
    evenVolume: initial.evenVolume ?? { enabled: true, level: "NORMAL" as const, boostQuiet: true },
    queueRules: initial.queueRules ?? { freeTurnEvery: null, noSameArtistTwice: false },
    guestSubmissions: initial.guestSubmissions ?? false,
  });
  const [saving, setSaving] = React.useState(false);
  const [saved, setSaved] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setSaved(false);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    let payload: UpdateStationDto;
    if (tab === "general") {
      payload = {
        description: form.description.trim() || null,
        primaryStreamingPlatform: form.primaryStreamingPlatform,
        streamUrl: form.streamUrl.trim() || null,
        discordUrl: form.discordUrl.trim() || null,
        explicitContentAllowed: form.explicitContentAllowed,
        maxTrackDurationSeconds: Number(form.maxTrackDurationSeconds),
        repeatsAllowed: form.repeatsAllowed,
        duplicateTracksAllowed: form.duplicateTracksAllowed,
        showAiFlags: form.showAiFlags,
        songAlerts: form.songAlerts,
        guestSubmissions: form.guestSubmissions,
        evenVolume: form.evenVolume,
      };
    } else if (tab === "submission") {
      payload = {
        acceptedContentRules: form.acceptedContentRules.trim() || null,
        ...(form.liveTitle.trim() ? { liveTitle: form.liveTitle.trim() } : {}),
      };
    } else if (tab === "visibility") {
      payload = {
        publicQueueVisibilityMode: form.publicQueueVisibilityMode,
        showSongNamePublicly: form.showSongNamePublicly,
        showArtistNamePublicly: form.showArtistNamePublicly,
        showTierPublicly: form.showTierPublicly,
        showCurrentTrackPublicly: form.showCurrentTrackPublicly,
      };
    } else if (tab === "limits") {
      payload = {
        maxActivePerArtist: form.maxActivePerArtist,
        maxTotalPerArtist: form.maxTotalPerArtist,
        freeTracksPerArtist: form.freeTracksPerArtist,
        artistMaxActive: form.artistMaxActive,
        artistMaxTotal: form.artistMaxTotal,
        artistFreePerLive: form.artistFreePerLive,
        paidCountsTowardLimits: form.paidCountsTowardLimits,
        queueRules: form.queueRules,
      };
    } else {
      payload = {
        defaultSubmissionsOpen: form.defaultSubmissionsOpen,
        defaultFreeLineOpen: form.defaultFreeLineOpen,
        defaultPaidSubmissionsOpen: form.defaultPaidSubmissionsOpen,
      };
    }
    try {
      const updated = await api.host.updateStation(payload);
      onSaved(updated);
      setSaved(true);
    } catch (err: any) {
      setError(err?.message || "Couldn't save settings");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-6">
      {tab === "general" && (
        <>
          <div className="space-y-4 pb-5 border-b border-zinc-800">
            <Field label="Station picture" hint="Shown on your station page and in the station list. Saves as soon as it uploads.">
              <ImageUpload
                value={imageUrlForKey(station.profileImageKey)}
                shape="circle"
                label="picture"
                getTarget={pictureTarget(api, "station-profile", "key")}
                onChange={async (key) => onSaved(await api.host.updateStation({ profileImageKey: key }))}
              />
            </Field>
            <Field label="Banner" hint="Wide image across the top of your station page. Saves as soon as it uploads.">
              <ImageUpload
                value={imageUrlForKey(station.bannerImageKey)}
                shape="banner"
                label="banner"
                getTarget={pictureTarget(api, "station-banner", "key")}
                onChange={async (key) => onSaved(await api.host.updateStation({ bannerImageKey: key }))}
              />
            </Field>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Streaming platform">
              <select
                value={form.primaryStreamingPlatform}
                onChange={(e) => set("primaryStreamingPlatform", e.target.value as StreamingPlatform)}
                className={inputClass}
              >
                <option value={StreamingPlatform.TWITCH}>Twitch</option>
                <option value={StreamingPlatform.YOUTUBE}>YouTube</option>
                <option value={StreamingPlatform.KICK}>Kick</option>
                <option value={StreamingPlatform.TIKTOK}>TikTok</option>
              </select>
            </Field>
            <Field label="Channel link" hint="Where viewers watch and listen to you.">
              <input
                type="url"
                value={form.streamUrl}
                onChange={(e) => set("streamUrl", e.target.value)}
                placeholder="https://www.tiktok.com/@you"
                className={inputClass}
              />
            </Field>
          </div>
          <Field
            label="Discord invite (optional)"
            hint="Adds a Join Discord button to your station page. Leave empty to hide it."
          >
            <input
              type="url"
              value={form.discordUrl}
              onChange={(e) => set("discordUrl", e.target.value)}
              placeholder="https://discord.gg/yourserver"
              className={inputClass}
            />
          </Field>
          <Field label="Station description">
            <textarea
              rows={3}
              value={form.description}
              onChange={(e) => set("description", e.target.value)}
              placeholder="What your station is about and the music you're looking for. Set your show times in the Schedule tab."
              className={`${inputClass} h-auto py-2.5 resize-none`}
            />
          </Field>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field
              label="Max track length (seconds)"
              hint={`${Math.floor(form.maxTrackDurationSeconds / 60)}m ${form.maxTrackDurationSeconds % 60}s`}
            >
              <input
                type="number"
                min={30}
                max={1800}
                value={form.maxTrackDurationSeconds}
                onChange={(e) => set("maxTrackDurationSeconds", Number(e.target.value))}
                className={inputClass}
              />
            </Field>
          </div>
          <div className="space-y-3">
            <Toggle
              checked={form.explicitContentAllowed}
              onChange={(v) => set("explicitContentAllowed", v)}
              label="Allow explicit tracks"
            />
            <Toggle
              checked={form.repeatsAllowed}
              onChange={(v) => set("repeatsAllowed", v)}
              label="Allow repeat submissions"
              hint="The same listener can submit again after their track plays."
            />
            <Toggle
              checked={form.duplicateTracksAllowed}
              onChange={(v) => set("duplicateTracksAllowed", v)}
              label="Allow duplicate tracks"
              hint="The same song can be in the queue more than once."
            />
            <Toggle
              checked={form.showAiFlags}
              onChange={(v) => set("showAiFlags", v)}
              label="Show AI music flags"
              hint="Each uploaded song is checked once and marked Human, AI Generated, AI Vocal or AI Instrumental in your queue, history and player. Only you see these. Songs sent as links aren't checked and show a blue Link tag. The check is automatic and not perfect: it can make mistakes, so treat a flag as a hint, not proof."
            />
            <Toggle
              checked={form.songAlerts}
              onChange={(v) => set("songAlerts", v)}
              label="Send artists song alerts"
              hint="Artists get a note in their bell when their song is up next, playing, played or skipped. Each artist can also turn these off for themselves."
            />
            <Toggle
              checked={form.guestSubmissions}
              onChange={(v) => set("guestSubmissions", v)}
              label="Take songs without an account"
              hint="People can send a song link to your free line with just their name and email, after a quick human check. No uploads and no paid priority for guests. Your per-person limits apply to each email, and guests show as (guest) in your queue."
            />
            <fieldset className="space-y-3 rounded-xl border border-zinc-800 p-4">
              <legend className="px-1 text-sm font-bold text-zinc-100">Even volume</legend>
              <Toggle
                checked={form.evenVolume.enabled}
                onChange={(v) => set("evenVolume", { ...form.evenVolume, enabled: v })}
                label="Even out song volume in your player"
                hint="Every uploaded song is measured, and your player brings it to the same loudness so a quiet demo and a loud master sound about the same on stream. Songs played from YouTube or SoundCloud play as they are. You can also switch this from the Even button in your player."
              />
              {form.evenVolume.enabled && (
                <>
                  <div role="radiogroup" aria-label="Even volume level" className="space-y-1.5">
                    <p className="text-sm font-medium text-zinc-200">Level</p>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          ["QUIET", "Quiet", "-18 LUFS"],
                          ["NORMAL", "Normal", "-16 LUFS"],
                          ["LOUD", "Loud", "-14 LUFS"],
                        ] as const
                      ).map(([value, name, lufs]) => (
                        <button
                          key={value}
                          type="button"
                          role="radio"
                          aria-checked={form.evenVolume.level === value}
                          onClick={() => set("evenVolume", { ...form.evenVolume, level: value })}
                          className={`rounded-lg border px-3 py-2 text-left ${
                            form.evenVolume.level === value
                              ? "border-violet-500 bg-violet-500/15 text-violet-100"
                              : "border-zinc-700 text-zinc-300 hover:border-zinc-500"
                          }`}
                        >
                          <span className="block text-sm font-semibold">{name}</span>
                          <span className="block text-[11px] text-zinc-400">{lufs}</span>
                        </button>
                      ))}
                    </div>
                    <p className="text-xs text-zinc-400">
                      How loud songs are brought to. Normal suits most streams; Loud is close to Spotify and YouTube.
                    </p>
                  </div>
                  <Toggle
                    checked={form.evenVolume.boostQuiet}
                    onChange={(v) => set("evenVolume", { ...form.evenVolume, boostQuiet: v })}
                    label="Turn quiet songs up too"
                    hint="Quiet songs are raised to the level (at most 12 dB), with a limiter so they never clip. Off: only loud songs are turned down."
                  />
                </>
              )}
            </fieldset>
            <ControlKeysPanel />
          </div>
        </>
      )}

      {tab === "visibility" && (
        <>
          <Field label="What listeners see on your station page">
            <div className="space-y-2">
              {(
                [
                  ["SHOW_FULL_TRACK_INFORMATION", "Full queue", "Song, artist and tier for every track."],
                  ["SHOW_ARTIST_ONLY", "Artists only", "Artist names, song titles hidden."],
                  ["SHOW_POSITION_ONLY", "Positions only", "Listeners see how many tracks are ahead, nothing else."],
                  ["HIDE_PUBLIC_QUEUE", "Hidden", "The queue isn't shown publicly at all."],
                ] as const
              ).map(([value, title, hint]) => (
                <label
                  key={value}
                  className={`flex items-start gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
                    form.publicQueueVisibilityMode === value ? "border-violet-500/60 bg-violet-500/10" : "border-zinc-800 hover:border-zinc-700"
                  }`}
                >
                  <input
                    type="radio"
                    name="visibility"
                    value={value}
                    checked={form.publicQueueVisibilityMode === value}
                    onChange={() => set("publicQueueVisibilityMode", value)}
                    className="mt-1 accent-violet-500"
                  />
                  <span>
                    <span className="block text-sm font-semibold text-zinc-100">{title}</span>
                    <span className="block text-xs text-zinc-400">{hint}</span>
                  </span>
                </label>
              ))}
            </div>
          </Field>
          <div className="space-y-3">
            <Toggle checked={form.showSongNamePublicly} onChange={(v) => set("showSongNamePublicly", v)} label="Show song titles" />
            <Toggle checked={form.showArtistNamePublicly} onChange={(v) => set("showArtistNamePublicly", v)} label="Show artist names" />
            <Toggle checked={form.showTierPublicly} onChange={(v) => set("showTierPublicly", v)} label="Show priority tier badges" />
            <Toggle
              checked={form.showCurrentTrackPublicly}
              onChange={(v) => set("showCurrentTrackPublicly", v)}
              label="Show what's playing now"
              hint="Also used by your stream overlay."
            />
          </div>
        </>
      )}

      {tab === "submission" && (
        <>
          <p className="text-sm text-zinc-400">
            Shown at the top of the submit window and on your station page, so people know what you're
            looking for before they send a song.
          </p>
          <Field
            label="Live title"
            hint="If you're live, this changes the current broadcast's title straight away. It's also used next time you go live."
          >
            <input
              value={form.liveTitle}
              onChange={(e) => set("liveTitle", e.target.value)}
              maxLength={120}
              placeholder="e.g. Friday night indie reviews"
              className={inputClass}
            />
          </Field>
          <Field label="More information" hint="Rules, what you're looking for, how reviews work… Line breaks are kept.">
            <textarea
              rows={8}
              value={form.acceptedContentRules}
              onChange={(e) => set("acceptedContentRules", e.target.value)}
              maxLength={2000}
              placeholder={"e.g.\nOriginals only, no covers\nMixed and mastered tracks please\nRock, alt and indie this week\nBe in the chat when your song plays!"}
              className={`${inputClass} h-auto py-2.5 resize-y`}
            />
          </Field>
          <p className="text-[11px] text-zinc-400 text-right">{form.acceptedContentRules.length}/2000</p>
        </>
      )}

      {tab === "limits" && (
        <>
          <p className="text-sm text-zinc-400">
            Set limits for each person (their account) and for each artist. Both apply, and whichever is
            reached first wins. Changes apply straight away, even mid-broadcast.
          </p>
          <section className="space-y-5 rounded-xl border border-zinc-800 p-4" aria-labelledby="limits-person">
            <div>
              <h3 id="limits-person" className="text-sm font-bold text-zinc-100">Each person</h3>
              <p className="text-[11px] text-zinc-400">
                Counts everything one account sends, under any of their artists, so a second artist doesn&apos;t get
                around it.
              </p>
            </div>
            <LimitField
              label="Songs in your queue at once"
              hint="Once someone hits this, they wait for one of theirs to play before adding another."
              value={form.maxActivePerArtist}
              onChange={(v) => set("maxActivePerArtist", v)}
            />
            <LimitField
              label="Songs per broadcast"
              hint="Everything they send in one broadcast, played or not."
              value={form.maxTotalPerArtist}
              onChange={(v) => set("maxTotalPerArtist", v)}
            />
            <LimitField
              label="Free-line songs per broadcast"
              hint="How many free submissions each person gets. Paid songs don't use these up."
              value={form.freeTracksPerArtist}
              onChange={(v) => set("freeTracksPerArtist", v)}
            />
          </section>
          <section className="space-y-5 rounded-xl border border-zinc-800 p-4" aria-labelledby="limits-artist">
            <div>
              <h3 id="limits-artist" className="text-sm font-bold text-zinc-100">Each artist</h3>
              <p className="text-[11px] text-zinc-400">
                Counts songs under one artist profile. Useful when one person sends for several artists. Two
                people with the same artist name are separate artists.
              </p>
            </div>
            <LimitField
              label="Songs in your queue at once"
              hint="Per artist. Leave unlimited to only use the person limits."
              value={form.artistMaxActive}
              onChange={(v) => set("artistMaxActive", v)}
            />
            <LimitField
              label="Songs per broadcast"
              hint="Per artist, played or not."
              value={form.artistMaxTotal}
              onChange={(v) => set("artistMaxTotal", v)}
            />
            <LimitField
              label="Free-line songs per broadcast"
              hint="Per artist. Paid songs don't use these up."
              value={form.artistFreePerLive}
              onChange={(v) => set("artistFreePerLive", v)}
            />
          </section>
          <section className="space-y-4 rounded-xl border border-zinc-800 p-4" aria-labelledby="queue-rules">
            <div>
              <h3 id="queue-rules" className="text-sm font-bold text-zinc-100">Queue rules</h3>
              <p className="text-[11px] text-zinc-400">
                These change which song loads when you press Next. A song you set as Up next always plays first,
                and your queue tags the song your rules pick.
              </p>
            </div>
            <Toggle
              checked={form.queueRules.freeTurnEvery !== null}
              onChange={(v) => set("queueRules", { ...form.queueRules, freeTurnEvery: v ? 3 : null })}
              label="Give the free line a turn"
              hint="After a run of paid songs, the next free-line song plays, so free songs aren't stuck behind paid ones all night."
            />
            {form.queueRules.freeTurnEvery !== null && (
              <label className="flex items-center gap-2 pl-1 text-xs text-zinc-300">
                After every
                <select
                  value={form.queueRules.freeTurnEvery}
                  onChange={(e) => set("queueRules", { ...form.queueRules, freeTurnEvery: Number(e.target.value) })}
                  className="h-8 rounded-lg border border-zinc-800 bg-zinc-950 px-2 text-xs text-zinc-100"
                >
                  {[1, 2, 3, 4, 5, 6, 8, 10].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
                paid song{form.queueRules.freeTurnEvery === 1 ? "" : "s"} in a row
              </label>
            )}
            <Toggle
              checked={form.queueRules.noSameArtistTwice}
              onChange={(v) => set("queueRules", { ...form.queueRules, noSameArtistTwice: v })}
              label="Don't play the same artist twice in a row"
              hint="If the next song is by the artist who just played, a song from the same tier by someone else goes first. Nobody loses a paid place."
            />
          </section>
          <div className="pt-4 border-t border-zinc-800">
            <Toggle
              checked={form.paidCountsTowardLimits}
              onChange={(v) => set("paidCountsTowardLimits", v)}
              label="Paid priority songs count toward these limits (person and artist)"
              hint={
                form.paidCountsTowardLimits
                  ? "On: paid songs use up the same places, and someone at the limit can't buy more until one plays."
                  : "Off: the limits only cover free-line songs. People can always pay for priority, within each tier's own limits."
              }
            />
          </div>
          <p className="text-xs text-zinc-400">
            Example: 3 at once, unlimited per broadcast. Someone can keep sending songs all stream,
            but never have more than 3 waiting.
          </p>
        </>
      )}

      {tab === "golive" && (
        <>
          <p className="text-sm text-zinc-400">
            These are switched on or off automatically each time you go live. You can still flip them
            during a broadcast from the bar at the bottom of the console.
          </p>
          <div className="space-y-3">
            <Toggle
              checked={form.defaultSubmissionsOpen}
              onChange={(v) => set("defaultSubmissionsOpen", v)}
              label="Open submissions"
              hint="Viewers can send tracks as soon as you go live."
            />
            <Toggle
              checked={form.defaultFreeLineOpen}
              onChange={(v) => set("defaultFreeLineOpen", v)}
              label="Free line"
              hint="Free, first-come first-served submissions."
            />
            <Toggle
              checked={form.defaultPaidSubmissionsOpen}
              onChange={(v) => set("defaultPaidSubmissionsOpen", v)}
              label="Paid priority (skip the line)"
              hint="Viewers can pay one of your priority tiers to move up the queue."
            />
          </div>
        </>
      )}

      {error && <p className="text-sm text-rose-400">{error}</p>}

      <div className="flex items-center gap-3 pt-2 border-t border-zinc-800">
        <button
          type="submit"
          disabled={saving}
          className="inline-flex items-center gap-2 h-10 px-5 mt-4 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-bold disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
          Save
        </button>
        {saved && <span className="mt-4 text-sm text-emerald-400">Saved</span>}
      </div>
    </form>
  );
}

const inputClass =
  "w-full h-10 px-3 rounded-lg bg-zinc-900 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-violet-500";

/** A per-person limit: a number, or unlimited (null). */
function LimitField({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: number | null;
  onChange: (value: number | null) => void;
}) {
  const id = React.useId();
  const unlimited = value === null;
  const [draft, setDraft] = React.useState(String(value ?? 3));
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-zinc-100">
        {label}
      </label>
      <div className="flex items-center gap-4">
        <input
          id={id}
          type="number"
          min={1}
          max={500}
          disabled={unlimited}
          value={unlimited ? "" : draft}
          placeholder="∞"
          onChange={(e) => {
            setDraft(e.target.value);
            const n = parseInt(e.target.value, 10);
            if (Number.isFinite(n) && n >= 1) onChange(Math.min(n, 500));
          }}
          className={`${inputClass} w-24 font-mono disabled:opacity-40`}
        />
        <label className="inline-flex items-center gap-2 text-sm text-zinc-300 cursor-pointer">
          <input
            type="checkbox"
            checked={unlimited}
            onChange={(e) => {
              if (e.target.checked) onChange(null);
              else {
                const n = Math.max(1, parseInt(draft, 10) || 3);
                setDraft(String(n));
                onChange(n);
              }
            }}
            className="h-4 w-4 rounded border-zinc-700 bg-zinc-950 text-violet-600 focus:ring-violet-500"
          />
          Unlimited
        </label>
      </div>
      <p className="text-[11px] text-zinc-400">{hint}</p>
    </div>
  );
}

function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <span className="block text-xs font-semibold text-zinc-300">{label}</span>
      {children}
      {hint && <p className="text-[11px] text-zinc-400">{hint}</p>}
    </div>
  );
}

export function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  label: string;
  hint?: string;
}) {
  return (
    <label className="flex items-start justify-between gap-4 cursor-pointer">
      <span>
        <span className="block text-sm font-medium text-zinc-100">{label}</span>
        {hint && <span className="block text-xs text-zinc-400">{hint}</span>}
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        onClick={() => onChange(!checked)}
        className={`relative mt-0.5 h-6 w-11 shrink-0 rounded-full transition-colors ${checked ? "bg-violet-600" : "bg-zinc-700"}`}
      >
        <span className={`absolute top-1 h-4 w-4 rounded-full bg-white transition-all ${checked ? "left-6" : "left-1"}`} />
      </button>
    </label>
  );
}

function BlockedList() {
  const [rows, setRows] = React.useState<StationBlockedUserSummary[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState<string | null>(null);

  React.useEffect(() => {
    api.host.listBlocked().then(setRows).catch((e) => setError(e?.message || "Couldn't load"));
  }, []);

  const unblock = async (id: string) => {
    setBusy(id);
    try {
      await api.host.unblock(id);
      setRows((r) => (r ?? []).filter((x) => x.userId !== id));
    } catch (e: any) {
      setError(e?.message || "Couldn't unblock");
    } finally {
      setBusy(null);
    }
  };

  if (error) return <p className="text-sm text-rose-400">{error}</p>;
  if (!rows) return <Loader2 className="h-5 w-5 animate-spin text-zinc-400" />;

  return (
    <div className="space-y-4">
      <p className="text-sm text-zinc-400">
        People you've blocked can't submit to your station. Block someone from the queue: hover their
        track and press the block button.
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-zinc-400 py-6 text-center border border-dashed border-zinc-800 rounded-lg">
          You haven't blocked anyone.
        </p>
      ) : (
        <ul className="divide-y divide-zinc-800 border border-zinc-800 rounded-lg">
          {rows.map((r) => (
            <li key={r.userId} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-zinc-100 truncate">
                  {r.displayName} {r.username && <span className="text-zinc-400 font-normal">@{r.username}</span>}
                </p>
                <p className="text-xs text-zinc-400 truncate">
                  Blocked {new Date(r.blockedAt).toLocaleDateString()}
                  {r.reason ? ` · ${r.reason}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => unblock(r.userId)}
                disabled={busy === r.userId}
                className="h-8 px-3 rounded-lg border border-zinc-700 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
              >
                {busy === r.userId ? "…" : "Unblock"}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Which tier the console's Free skip button boosts a random free-line song to. */
export function FreeSkipTierPicker({
  station,
  onSaved,
}: {
  station: HostStationDetail;
  onSaved: (station: HostStationDetail) => void;
}) {
  const [tiers, setTiers] = React.useState<StationPriorityTier[] | null>(null);
  const [value, setValue] = React.useState(station.hostSettings?.freeSkipTierId ?? "");
  const [state, setState] = React.useState<"idle" | "saving" | "saved" | "error">("idle");
  const [message, setMessage] = React.useState<string | null>(null);

  React.useEffect(() => {
    api.host
      .getPriorityTiers()
      .then((t) => setTiers((t || []).filter((x) => x.isActive)))
      .catch(() => setTiers([]));
  }, []);

  const save = async (next: string) => {
    setValue(next);
    setState("saving");
    setMessage(null);
    try {
      onSaved(await api.host.updateStation({ freeSkipTierId: next || null }));
      setState("saved");
    } catch (err: any) {
      setState("error");
      setMessage(err?.message || "Couldn't save");
    }
  };

  return (
    <section className="rounded-xl border glass p-4 space-y-2">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-zinc-100">Free skip</h3>
          <p className="text-xs text-zinc-400">
            The Free skip button in your console picks a random song from the free line and moves it up to this tier.
            Nobody is charged.
          </p>
        </div>
        {state === "saving" && <Loader2 className="h-4 w-4 animate-spin text-zinc-400" />}
        {state === "saved" && <Check className="h-4 w-4 text-emerald-400" />}
      </div>
      <label htmlFor="free-skip-tier" className="sr-only">
        Free skip tier
      </label>
      <select
        id="free-skip-tier"
        value={value}
        disabled={tiers === null || state === "saving"}
        onChange={(e) => save(e.target.value)}
        className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
      >
        <option value="">{tiers === null ? "Loading tiers…" : "Off: choose a tier"}</option>
        {(tiers ?? []).map((t) => (
          <option key={t.id} value={t.id}>
            {t.name} (${(t.priceCents / 100).toFixed(2)})
          </option>
        ))}
      </select>
      {tiers?.length === 0 && <p className="text-xs text-amber-400">Add an active priority tier below first.</p>}
      {message && <p className="text-xs text-rose-400">{message}</p>}
    </section>
  );
}
