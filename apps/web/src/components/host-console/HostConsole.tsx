"use client";

import * as React from "react";
import Link from "next/link";
import type { HostEntryListen, HostQueueEntry, HostSkipSaleStatus, HostStationDetail, HostTopSupportersResponse, LiveTierOption } from "@platform/types";
import {
  CalendarClock,
  Check,
  Command as CommandIcon,
  Copy,
  DollarSign,
  ExternalLink,
  Gift,
  Loader2,
  Play,
  ListMusic,
  History,
  Radio,
  Settings,
  SlidersHorizontal,
  Square,
  Swords,
  X,
  AlertTriangle,
  ArrowRightLeft,
  Handshake,
} from "lucide-react";
import { tabAudioSupported, useOnAir } from "./useOnAir";
import { keyLabel, readOnAirPrefs, useMuteKey } from "./onAirPrefs";
import { OnAirPanel, useOnAirClock } from "./OnAirPanel";
import { MicControl } from "./MicControl";
import { api } from "@/lib/api";
import { useLiveSocket, type ReconcileKind } from "@/hooks/useLiveSocket";
import { imageUrlForKey } from "@/components/ImageUpload";
import { QueuePanel, type QueueAction } from "./QueuePanel";
import { PlayerDeck } from "./PlayerDeck";
import { SidePanel } from "./SidePanel";
import { StationSettingsDrawer, type SettingsTab, Toggle } from "./StationSettingsDrawer";
import { SkipsMenu } from "./SkipsMenu";
import { formatLeft, saleLabel, useSecondsLeft } from "@/lib/skip-sale";
import { useHostQueue, useNowPlaying } from "./useConsoleData";
import { MIN_PLAYER_WIDTH, MIN_QUEUE_WIDTH, MIN_SIDE_WIDTH, useConsoleLayout } from "./useConsoleLayout";
import { ReportDialog } from "@/components/ReportDialog";
import { shareLink } from "@/lib/share";
import { SongWarsPanel } from "@/components/battles/SongWarsPanel";
import { useConfirm } from "@/providers/ConfirmProvider";
import { StatusStrip } from "./StatusStrip";
import { CommandPalette, playerCommand, useHostShortcuts, type Command } from "./CommandPalette";
import { PreShowCheck, ShowPresetPicker, type GoLiveChoices } from "./GoLiveExtras";
import { IncomingPasses, PassQueueDialog, usePassState } from "./PassQueue";
import { CollabDialog, CollabInvites, CollabStrip, useCollabState } from "./CollabLive";
import { LiveModule, withPending, type PendingChange } from "./LiveModule";
import { HostChecklist } from "./HostChecklist";

export type ConsolePart = "queue" | "player" | "side";

interface HostConsoleProps {
  station: HostStationDetail;
  onStationChange: (station: HostStationDetail) => void;
  reloadStation: () => Promise<void>;
  /** A popped-out window shows just this part, full size */
  only?: ConsolePart;
}

const POPOUT_SIZES: Record<ConsolePart, string> = {
  queue: "width=520,height=900",
  player: "width=640,height=820",
  side: "width=440,height=900",
};

/** Open one part of the console in its own window, for a second screen */
export function popOut(part: ConsolePart) {
  window.open(`/host/studio/popout?part=${part}`, `thequeue-${part}`, POPOUT_SIZES[part]);
}

/**
 * Three-column host console: queue (left), player (centre), session details
 * (right), with live controls along the bottom.
 *
 * Nothing here ever swaps the whole page for a spinner. The queue and the
 * player load and refresh independently, so a queue update can't interrupt
 * a track that's playing.
 */
export function HostConsole({ station, onStationChange, reloadStation, only }: HostConsoleProps) {
  const sessionId = station.isLive ? station.currentLiveSessionId ?? null : null;
  const isLive = Boolean(sessionId);

  // The queue and the player reload separately: a new song, a payment or a
  // move only reloads the queue, so the player never refreshes for them
  const [queueKey, setQueueKey] = React.useState(0);
  const [playerKey, setPlayerKey] = React.useState(0);
  const bump = React.useCallback(() => {
    setQueueKey((k) => k + 1);
    setPlayerKey((k) => k + 1);
  }, []);
  const reconcile = React.useCallback((kind?: ReconcileKind) => {
    setQueueKey((k) => k + 1);
    if (kind !== "queue") setPlayerKey((k) => k + 1);
  }, []);

  // Offline, the last live's queue and history stay on screen
  const queueSessionId = sessionId ?? station.lastLiveSessionId ?? null;
  const offline = !isLive && Boolean(queueSessionId);
  const queue = useHostQueue(queueSessionId, queueKey);
  const nowPlaying = useNowPlaying(sessionId, playerKey);

  // On reconnect and on the safety timer: ask the server where the live
  // stands and reload only what changed (nothing, most of the time)
  const known = React.useRef({ revision: -1, current: null as string | null, status: "", sequence: -1 });
  known.current.revision = queue.data?.queueRevision ?? known.current.revision;
  known.current.current = nowPlaying.data?.currentQueueEntryId ?? null;
  known.current.status = nowPlaying.data?.status ?? known.current.status;
  const syncCheck = React.useCallback(() => {
    if (!sessionId) return;
    const after = known.current.sequence;
    api.liveSessions
      .getSync(sessionId, after >= 0 ? after : undefined)
      .then((s) => {
        const playerMoved = s.currentQueueEntryId !== known.current.current || s.status !== known.current.status;
        const queueMoved = s.queueRevision !== known.current.revision;
        known.current.sequence = s.lastEventSequence;
        if (playerMoved) reconcile("all");
        else if (queueMoved) reconcile("queue");
      })
      .catch(() => reconcile("all"));
  }, [sessionId, reconcile]);
  React.useEffect(() => {
    known.current = { revision: -1, current: null, status: "", sequence: -1 };
  }, [sessionId]);

  const { isConnected, reconnectAttempts } = useLiveSocket(sessionId, { onReconcile: reconcile, onSafetyCheck: syncCheck });

  // The host's own card size and column widths, saved on this device
  const layout = useConsoleLayout(station.id);
  const columnsRef = React.useRef<HTMLDivElement>(null);
  const queueColRef = React.useRef<HTMLDivElement>(null);
  const sideColRef = React.useRef<HTMLDivElement>(null);
  const widthsCustom = layout.queueWidth !== null || layout.sideWidth !== null;

  /** The widths the columns have now, kept inside what fits beside the player */
  const fitWidths = React.useCallback((queueWidth: number, sideWidth: number, moving: "queue" | "side") => {
    const total = columnsRef.current?.getBoundingClientRect().width ?? 0;
    const room = total - MIN_PLAYER_WIDTH;
    if (moving === "queue") {
      const q = Math.round(Math.max(MIN_QUEUE_WIDTH, Math.min(queueWidth, room - sideWidth)));
      return { queueWidth: q, sideWidth: Math.round(sideWidth) };
    }
    const sd = Math.round(Math.max(MIN_SIDE_WIDTH, Math.min(sideWidth, room - queueWidth)));
    return { queueWidth: Math.round(queueWidth), sideWidth: sd };
  }, []);

  const currentWidths = () => ({
    queue: queueColRef.current?.getBoundingClientRect().width ?? MIN_QUEUE_WIDTH,
    side: sideColRef.current?.getBoundingClientRect().width ?? MIN_SIDE_WIDTH,
  });

  /** Drag a column edge; the player in the middle takes what's left */
  const startResize = (moving: "queue" | "side") => (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const start = currentWidths();
    const prevCursor = document.body.style.cursor;
    const prevSelect = document.body.style.userSelect;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
    const onMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      layout.setWidths(
        moving === "queue"
          ? fitWidths(start.queue + dx, start.side, "queue")
          : fitWidths(start.queue, start.side - dx, "side"),
      );
    };
    const onUp = () => {
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevSelect;
      handle.removeEventListener("pointermove", onMove);
      handle.removeEventListener("pointerup", onUp);
      handle.removeEventListener("pointercancel", onUp);
    };
    handle.addEventListener("pointermove", onMove);
    handle.addEventListener("pointerup", onUp);
    handle.addEventListener("pointercancel", onUp);
  };

  /** Arrow keys move a column edge too */
  const nudgeResize = (moving: "queue" | "side") => (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 64 : 16;
    const dir = e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
    if (!dir) return;
    e.preventDefault();
    const now = currentWidths();
    layout.setWidths(
      moving === "queue"
        ? fitWidths(now.queue + dir * step, now.side, "queue")
        : fitWidths(now.queue, now.side - dir * step, "side"),
    );
  };

  // If the window gets narrower, keep the saved widths inside it
  const { queueWidth, sideWidth, setWidths } = layout;
  React.useEffect(() => {
    if (queueWidth === null && sideWidth === null) return;
    const el = columnsRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => {
      // Columns only sit side by side on wide screens; leave phone sizes alone
      if (!window.matchMedia("(min-width: 1024px)").matches) return;
      const total = el.getBoundingClientRect().width;
      const q = queueWidth ?? MIN_QUEUE_WIDTH;
      const sd = sideWidth ?? MIN_SIDE_WIDTH;
      const over = q + sd + MIN_PLAYER_WIDTH - total;
      if (total <= 0 || over <= 0) return;
      const nq = Math.max(MIN_QUEUE_WIDTH, q - Math.ceil(over / 2));
      const ns = Math.max(MIN_SIDE_WIDTH, sd - (over - (q - nq)));
      if (nq === q && ns === sd) return;
      setWidths({
        ...(queueWidth !== null ? { queueWidth: nq } : {}),
        ...(sideWidth !== null ? { sideWidth: ns } : {}),
      });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [queueWidth, sideWidth, setWidths]);

  const ask = useConfirm();
  const [busyKey, setBusyKey] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<{
    tone: "error" | "info";
    text: string;
    sticky?: boolean;
    link?: { href: string; label: string };
    /** A button in the notice, like Undo */
    action?: { label: string; run: () => void };
  } | null>(null);
  const [settingsTab, setSettingsTab] = React.useState<SettingsTab | null>(null);
  const [songWarsOpen, setSongWarsOpen] = React.useState(false);
  const [showSkips, setShowSkips] = React.useState(false);
  const [skipSale, setSkipSale] = React.useState<HostSkipSaleStatus["sale"]>(null);
  // A sale started earlier (or in another window) shows on the Skips button
  React.useEffect(() => {
    api.host.getSkipSale().then((s) => setSkipSale(s?.sale ?? null)).catch(() => {});
  }, []);
  const [showGoLive, setShowGoLive] = React.useState(false);
  const [showPass, setShowPass] = React.useState(false);
  // Streaming audio on TheQueue (instead of TikTok/Twitch), if the host chooses to
  const onAir = useOnAir(sessionId);
  const [showOnAir, setShowOnAir] = React.useState(false);
  const [onAirTermsAccepted, setOnAirTermsAccepted] = React.useState(Boolean(station.onSiteStreamingTermsAccepted));
  const onAirClock = useOnAirClock(onAir.startedAt);
  const onAirLive = onAir.status === "on" || onAir.status === "reconnecting";
  const muteKey = useMuteKey();
  const streamsHere = Boolean(station.hostSettings?.streamOnSite) && station.onSiteStreamingAllowed !== false;
  /** Starts streaming with the host's last choices (the terms come first, the first time) */
  const startStreaming = (forSessionId?: string | null) => {
    if (!onAirTermsAccepted) {
      setShowOnAir(true);
      return;
    }
    const prefs = readOnAirPrefs({ includeSongs: tabAudioSupported() });
    void onAir.start(
      {
        micDeviceId: prefs.micId || undefined,
        micCleanup: prefs.micCleanup,
        extraDeviceId: prefs.extraId || undefined,
        includeSongs: prefs.includeSongs && tabAudioSupported(),
      },
      forSessionId,
    );
  };
  // Something went wrong starting: show the streaming box with what happened
  React.useEffect(() => {
    if (onAir.error) setShowOnAir(true);
  }, [onAir.error]);
  const [showCollab, setShowCollab] = React.useState(false);
  // Changes shown straight away while the server confirms them
  const [pending, setPending] = React.useState<Record<string, PendingChange>>({});
  const markPending = (id: string, change: PendingChange | null) =>
    setPending((p) => {
      const next = { ...p };
      if (change) next[id] = change;
      else delete next[id];
      return next;
    });
  // Phones show one part at a time, picked from the tab bar at the bottom
  const [phonePanel, setPhonePanel] = React.useState<"player" | "queue" | "more">("player");
  /** Shows or hides a column: one part in a pop-out, the picked one on a phone, all on a big screen */
  const partClass = (part: ConsolePart) =>
    only
      ? only === part
        ? "h-full"
        : "hidden"
      : `${phonePanel === (part === "side" ? "more" : part) ? "" : "hidden"} lg:block`;
  const passes = usePassState();
  const collab = useCollabState();
  const [ending, setEnding] = React.useState(false);
  const [supporters, setSupporters] = React.useState<HostTopSupportersResponse | null>(null);
  const loadSupporters = React.useCallback(() => {
    api.host.getTopSupporters().then(setSupporters).catch(() => {});
  }, []);
  const [blockTarget, setBlockTarget] = React.useState<HostQueueEntry | null>(null);
  const [reportTarget, setReportTarget] = React.useState<HostQueueEntry | null>(null);
  const [priorityTarget, setPriorityTarget] = React.useState<HostQueueEntry | null>(null);

  // The live can end without the host pressing End (90 minutes without a
  // song played, or another window): switch the console to offline.
  const sessionStatus = nowPlaying.data?.status;
  React.useEffect(() => {
    if (sessionId && sessionStatus === "ENDED" && !ending) {
      setNotice({
        tone: "info",
        text: "Your live has ended. A live ends by itself once it has been on for 90 minutes with no song played in the last 90. Your queue and history are kept.",
        sticky: true,
        link: { href: `/host/recaps?live=${sessionId}`, label: "See how it went" },
      });
      reloadStation();
    }
  }, [sessionId, sessionStatus, ending, reloadStation]);

  // Supporters change when paid songs come in, so refresh with the queue
  const queueRevision = queue.data?.queueRevision ?? 0;
  React.useEffect(() => {
    loadSupporters();
  }, [isLive, queueRevision, loadSupporters]);

  React.useEffect(() => {
    if (!notice || notice.sticky) return;
    const t = setTimeout(() => setNotice(null), notice.action ? 8000 : 5000);
    return () => clearTimeout(t);
  }, [notice]);

  const revision = queue.data?.queueRevision ?? nowPlaying.data?.queueRevision;
  const queueView = React.useMemo(() => withPending(queue.data, pending), [queue.data, pending]);
  const closeSongWars = React.useCallback(() => setSongWarsOpen(false), []);

  const run = async (key: string, fn: () => Promise<unknown>, failMessage: string): Promise<boolean> => {
    setBusyKey(key);
    try {
      const result = (await fn()) as { returnedToQueue?: { songName: string } | null } | undefined;
      // The song before was in the player under a minute: it went back to its spot
      if (result && typeof result === "object" && result.returnedToQueue) {
        setNotice({
          tone: "info",
          text: `"${result.returnedToQueue.songName}" went back to its spot in the queue: it was in the player for under a minute.`,
        });
      }
      return true;
    } catch (err: any) {
      if (err?.status === 409 || err?.code === "CONFLICT") {
        setNotice({ tone: "info", text: "The queue changed in another window, so it's been refreshed." });
      } else {
        setNotice({ tone: "error", text: err?.message || failMessage });
      }
      return false;
    } finally {
      setBusyKey(null);
      bump();
    }
  };

  // Offline: a song from the last live the host is listening to
  const [preview, setPreview] = React.useState<HostEntryListen | null>(null);
  React.useEffect(() => {
    if (isLive) setPreview(null);
  }, [isLive]);
  const listen = async (entry: HostQueueEntry) => {
    if (!queueSessionId) return;
    setBusyKey(`load:${entry.id}`);
    try {
      setPreview(await api.liveSessions.getEntryListen(queueSessionId, entry.id));
    } catch (err: any) {
      setNotice({ tone: "error", text: err?.message || "Couldn't open that song. Try again." });
    } finally {
      setBusyKey(null);
    }
  };

  const onQueueAction = (action: QueueAction, entry: HostQueueEntry) => {
    if (offline) {
      if (action === "load") return void listen(entry);
      // Loading, making next and marking played are for a live; the rest
      // (skip, remove, tier, block, report) apply to songs that carry over
      if (action === "next" || action === "complete" || action === "requeue") return;
    }
    const actSessionId = sessionId ?? queueSessionId;
    if (!actSessionId) return;
    if (action === "block") {
      setBlockTarget(entry);
      return;
    }
    if (action === "report") {
      setReportTarget(entry);
      return;
    }
    if (action === "priority") {
      setPriorityTarget(entry);
      return;
    }
    if (action === "pick") {
      run(
        `pick:${entry.id}`,
        () => api.liveSessions.setHostPick(actSessionId, entry.id, !entry.hostPick),
        "Couldn't change your pick",
      );
      return;
    }
    const key = `${action}:${entry.id}`;
    // On a phone, loading a song shows the player
    if (action === "load") setPhonePanel("player");
    const calls: Record<Exclude<QueueAction, "block" | "priority" | "report" | "pick">, () => Promise<unknown>> = {
      load: () => api.liveSessions.loadQueueEntry(actSessionId, entry.id, revision),
      next: () => api.liveSessions.moveToNext(actSessionId, entry.id, revision),
      complete: () => api.liveSessions.completeQueueEntry(actSessionId, entry.id, revision),
      skip: () => api.liveSessions.skipQueueEntry(actSessionId, entry.id, revision),
      remove: () => api.liveSessions.removeQueueEntry(actSessionId, entry.id, revision),
      requeue: () => api.liveSessions.requeueEntry(actSessionId, entry.id),
    };
    const undoable = isLive && (action === "skip" || action === "remove") && entry.status !== "PLAYING";
    // Waiting songs leave or move at once; the server's answer confirms or puts them back
    const instant: PendingChange | null =
      entry.status === "PLAYING" ? null : action === "skip" || action === "remove" ? "gone" : action === "next" ? "next" : null;
    if (instant) markPending(entry.id, instant);
    run(key, calls[action], "That didn't work. Try again.").then((ok) => {
      if (instant) setTimeout(() => markPending(entry.id, null), ok ? 1500 : 0);
      if (!ok || !undoable) return;
      setNotice({
        tone: "info",
        text: action === "skip" ? `Sent "${entry.songName}" to History.` : `Removed "${entry.songName}".`,
        action: {
          label: "Undo",
          run: () =>
            run(`undo:${entry.id}`, () => api.liveSessions.requeueEntry(actSessionId, entry.id, { undo: true }), "Couldn't undo that"),
        },
      });
    });
  };

  /** Skip or remove several waiting songs, one after another */
  const bulk = async (action: "skip" | "remove", entries: HostQueueEntry[]) => {
    if (!sessionId || entries.length === 0) return;
    const n = `${entries.length} song${entries.length === 1 ? "" : "s"}`;
    const ok = await ask({
      title: action === "skip" ? `Send ${n} to History?` : `Remove ${n}?`,
      body: "They go to history, and you can put any of them back from there.",
      confirmLabel: action === "skip" ? `Send ${n} to History` : `Remove ${n}`,
      danger: action === "remove",
    });
    if (!ok) return;
    setBusyKey(`bulk:${action}`);
    for (const e of entries) markPending(e.id, "gone");
    let done = 0;
    let failed = 0;
    for (const e of entries) {
      try {
        if (action === "skip") await api.liveSessions.skipQueueEntry(sessionId, e.id);
        else await api.liveSessions.removeQueueEntry(sessionId, e.id);
        done++;
      } catch {
        failed++;
      }
    }
    setBusyKey(null);
    bump();
    setTimeout(() => setPending({}), 1500);
    setNotice({
      tone: failed ? "error" : "info",
      text: `${action === "skip" ? "Sent" : "Removed"} ${done} song${done === 1 ? "" : "s"}${action === "skip" ? " to History" : ""}${
        failed ? `; ${failed} couldn't be changed (they may have moved or been played)` : ""
      }. You can put any of them back from History.`,
    });
  };

  const freeSkip = async () => {
    if (!sessionId) return;
    setBusyKey("free-skip");
    try {
      const r = await api.liveSessions.freeSkip(sessionId);
      setNotice({
        tone: "info",
        text: `Free skip: "${r.songName}" by ${r.artistName} (from ${r.submitterName}) moved up to ${r.tierName}.`,
      });
    } catch (err: any) {
      setNotice({ tone: "error", text: err?.message || "Free skip didn't work. Try again." });
    } finally {
      setBusyKey(null);
      bump();
    }
  };

  const clearHistory = async () => {
    if (!sessionId) return;
    if (
      !(await ask({
        title: "Clear your history?",
        body: "Played and skipped songs will no longer be listed.",
        confirmLabel: "Clear history",
        danger: true,
      }))
    )
      return;
    run("clear-history", () => api.liveSessions.clearHistory(sessionId), "Couldn't clear history");
  };

  const currentEntryId = nowPlaying.data?.currentQueueEntryId ?? null;
  const waitingCount = (queue.data?.active ?? []).filter((e) => e.status !== "PLAYING").length;

  // Live toggles: the session's own while live, the saved defaults while offline
  const toggles = isLive
    ? {
        submissionsOpen: nowPlaying.data?.submissionsOpen ?? true,
        freeLineOpen: nowPlaying.data?.freeLineOpen ?? true,
        paidSubmissionsOpen: nowPlaying.data?.paidSubmissionsOpen ?? true,
      }
    : {
        submissionsOpen: station.hostSettings?.defaultSubmissionsOpen ?? true,
        freeLineOpen: station.hostSettings?.defaultFreeLineOpen ?? true,
        paidSubmissionsOpen: station.hostSettings?.defaultPaidSubmissionsOpen ?? true,
      };

  const flip = (key: keyof typeof toggles) => {
    const next = !toggles[key];
    if (isLive && sessionId) {
      run(`toggle:${key}`, () => api.liveSessions.updateConfiguration(sessionId, { [key]: next }), "Couldn't update");
    } else {
      const defaultsKey = {
        submissionsOpen: "defaultSubmissionsOpen",
        freeLineOpen: "defaultFreeLineOpen",
        paidSubmissionsOpen: "defaultPaidSubmissionsOpen",
      }[key];
      run(
        `toggle:${key}`,
        async () => onStationChange(await api.host.updateStation({ [defaultsKey]: next })),
        "Couldn't update",
      );
    }
  };

  const endBroadcast = async () => {
    if (
      !(await ask({
        title: "End your broadcast?",
        body: "Submissions close. Songs still waiting and your history stay on screen and carry over to your next broadcast.",
        confirmLabel: "End broadcast",
        danger: true,
      }))
    )
      return;
    setEnding(true);
    const endedId = sessionId;
    try {
      await api.host.goOffline();
      await reloadStation();
      setNotice({
        tone: "info",
        text: "Broadcast ended. Your settings are saved for next time.",
        sticky: true,
        ...(endedId ? { link: { href: `/host/recaps?live=${endedId}`, label: "See your recap" } } : {}),
      });
    } catch (err: any) {
      setNotice({ tone: "error", text: err?.message || "Couldn't end the broadcast" });
    } finally {
      setEnding(false);
    }
  };

  const track = nowPlaying.data?.currentTrack ?? null;

  // Keyboard: Space play/pause, N load next, S skip, D mark played, B back to
  // queue, F free skip, ← → jump 10 s (1 s with Shift), 0 to 9 jump through the
  // song in tenths, L loop a section; Ctrl/Cmd+K or ? opens every command
  const [paletteOpen, setPaletteOpen] = React.useState(false);
  const loadNext = () => sessionId && run("play-next", () => api.liveSessions.playNext(sessionId, revision), "Couldn't load the next track");
  const markPlayed = () =>
    sessionId && currentEntryId && run("complete-current", () => api.liveSessions.completeQueueEntry(sessionId, currentEntryId, revision), "Couldn't mark as played");
  const skipCurrent = () =>
    sessionId && currentEntryId && run("skip-current", () => api.liveSessions.skipQueueEntry(sessionId, currentEntryId, revision), "Couldn't send it to History");
  const backToQueue = () => sessionId && run("clear-player", () => api.liveSessions.clearPlayer(sessionId, revision), "Couldn't clear the player");
  useHostShortcuts(
    {
      Space: () => playerCommand("toggle"),
      ArrowLeft: () => playerCommand("back10"),
      ArrowRight: () => playerCommand("forward10"),
      "Shift+ArrowLeft": () => playerCommand("back1"),
      "Shift+ArrowRight": () => playerCommand("forward1"),
      l: () => playerCommand("loop"),
      ...Object.fromEntries(Array.from({ length: 10 }, (_, n) => [String(n), () => playerCommand(`tenth${n}`)])),
      n: isLive ? loadNext : undefined,
      s: isLive && currentEntryId ? skipCurrent : undefined,
      d: isLive && currentEntryId ? markPlayed : undefined,
      b: isLive && currentEntryId ? backToQueue : undefined,
      f: isLive && station.hostSettings?.freeSkipTierId ? freeSkip : undefined,
      "?": () => setPaletteOpen(true),
      // The host's own mute shortcut, while streaming on TheQueue
      ...(onAirLive ? { [muteKey]: onAir.toggleMicMuted } : {}),
    },
    () => setPaletteOpen((o) => !o),
  );
  const waitingSongs = (queue.data?.active ?? []).filter((e) => e.status !== "PLAYING");
  const commands: Command[] = [
    { id: "toggle", group: "Player", label: "Play or pause", keys: "Space", run: () => playerCommand("toggle") },
    { id: "mute", group: "Player", label: "Mute or unmute your mic", hint: "While streaming on TheQueue", keys: keyLabel(muteKey), disabled: !onAirLive, run: onAir.toggleMicMuted },
    { id: "back10", group: "Player", label: "Back 10 seconds", keys: "←", run: () => playerCommand("back10") },
    { id: "fwd10", group: "Player", label: "Forward 10 seconds", keys: "→", run: () => playerCommand("forward10") },
    { id: "back1", group: "Player", label: "Back 1 second", keys: "Shift ←", run: () => playerCommand("back1") },
    { id: "fwd1", group: "Player", label: "Forward 1 second", keys: "Shift →", run: () => playerCommand("forward1") },
    { id: "loop", group: "Player", label: "Loop a section", hint: "Press at its start, at its end, and again to stop", keys: "L", run: () => playerCommand("loop") },
    { id: "restart", group: "Player", label: "Back to the start of the song", hint: "1 to 9 jump further in", keys: "0", run: () => playerCommand("tenth0") },
    { id: "next", group: "Player", label: "Load next song", keys: "N", disabled: !isLive || waitingCount === 0, run: () => void loadNext() },
    { id: "skip", group: "Player", label: "Send the loaded song to History", keys: "S", disabled: !isLive || !currentEntryId, run: () => void skipCurrent() },
    { id: "done", group: "Player", label: "Mark the loaded song played", keys: "D", disabled: !isLive || !currentEntryId, run: () => void markPlayed() },
    { id: "back", group: "Player", label: "Put the loaded song back in the queue", keys: "B", disabled: !isLive || !currentEntryId, run: () => void backToQueue() },
    { id: "freeskip", group: "Queue", label: "Free skip", hint: "Move a random free-line song up", keys: "F", disabled: !isLive || !station.hostSettings?.freeSkipTierId, run: () => void freeSkip() },
    { id: "subs", group: "Lines", label: toggles.submissionsOpen ? "Close submissions" : "Open submissions", run: () => flip("submissionsOpen") },
    { id: "free", group: "Lines", label: toggles.freeLineOpen ? "Close the free line" : "Open the free line", run: () => flip("freeLineOpen") },
    { id: "paid", group: "Lines", label: toggles.paidSubmissionsOpen ? "Close paid priority" : "Open paid priority", run: () => flip("paidSubmissionsOpen") },
    { id: "skips", group: "Open", label: "Skips and sales", run: () => setShowSkips(true) },
    { id: "wars", group: "Open", label: "Song Wars", run: () => setSongWarsOpen(true) },
    { id: "schedule", group: "Open", label: "Schedule", run: () => setSettingsTab("schedule") },
    { id: "settings", group: "Open", label: "Station settings", run: () => setSettingsTab("general") },
    isLive
      ? { id: "end", group: "Live", label: "End broadcast", run: () => void endBroadcast() }
      : { id: "golive", group: "Live", label: "Go live", run: () => setShowGoLive(true) },
    ...(isLive
      ? waitingSongs.slice(0, 40).map((e) => ({
          id: `play-${e.id}`,
          group: "Play a waiting song now",
          label: e.songName,
          hint: `${e.artistName} · from ${e.submitterName}${e.tierName ? ` · ${e.tierName}` : ""}`,
          run: () => onQueueAction("load", e),
        }))
      : []),
  ];

  return (
    <div
      className={
        only
          ? "fixed inset-0 z-40 flex flex-col bg-zinc-950"
          : "flex flex-col bg-zinc-950/85 lg:fixed lg:inset-x-0 lg:top-[calc(4.75rem+env(safe-area-inset-top))] lg:bottom-0 lg:z-30 -mx-4 sm:-mx-6 lg:mx-0 -my-8 lg:my-0"
      }
    >
      {/* ── Top strip: what's loaded + status ───────────────────────── */}
      <header
        className={`${only ? "hidden" : "flex"} items-center gap-3 px-4 py-2.5 border-b border-white/10 bg-gradient-to-r from-violet-600/10 via-zinc-900/60 to-violet-400/5`}
      >
        <div className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-gradient-to-br from-violet-500 to-violet-800 flex items-center justify-center text-sm font-black text-white">
          {station.profileImageKey ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={imageUrlForKey(station.profileImageKey)!} alt="" className="h-full w-full object-cover" />
          ) : (
            station.stationName.slice(0, 1).toUpperCase()
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400 truncate">
            {station.stationName}
          </p>
          <p className="text-sm font-bold text-zinc-100 truncate">
            {!isLive ? "Offline" : track ? `${track.songName} — ${track.artistName}` : "No track loaded"}
          </p>
        </div>

        <div className="hidden sm:flex items-center gap-2 text-[11px] font-mono text-zinc-400">
          {isLive && (
            <>
              <span className={`h-2 w-2 rounded-full ${isConnected ? "bg-emerald-400" : "bg-zinc-600"}`} />
              {isConnected ? "Synced" : "Reconnecting"}
            </>
          )}
        </div>

        {/* Streaming on TheQueue: the mic switch and meter stay in view everywhere */}
        {onAirLive && (
          <MicControl
            muted={onAir.micMuted}
            level={onAir.micLevel}
            onToggle={onAir.toggleMicMuted}
            shortcut={keyLabel(muteKey)}
          />
        )}
        {/* Live, streams here, but not streaming (e.g. after a refresh): one press resumes */}
        {isLive && streamsHere && !onAirLive && (
          <button
            type="button"
            onClick={() => startStreaming()}
            disabled={onAir.status === "starting"}
            className="inline-flex items-center gap-2 h-11 px-4 rounded-xl bg-rose-500 hover:bg-rose-400 text-sm font-black uppercase tracking-wide text-white shadow-lg shadow-rose-500/30 disabled:opacity-60"
          >
            {onAir.status === "starting" ? <Loader2 className="h-5 w-5 animate-spin" /> : <Radio className="h-5 w-5" />}
            {onAir.status === "starting" ? "Starting…" : "Start streaming"}
          </button>
        )}
        <span
          className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-black uppercase tracking-wider ${
            isLive ? "bg-red-500/15 text-red-300 border border-red-500/40" : "bg-zinc-800 text-zinc-400 border border-zinc-700"
          }`}
        >
          <span className={`h-2 w-2 rounded-full ${isLive ? "bg-red-500 animate-pulse" : "bg-zinc-500"}`} />
          {isLive ? "Live" : "Offline"}
        </span>
        <button
          type="button"
          onClick={() => setPaletteOpen(true)}
          title="Every host action, by keyboard (Ctrl+K or ⌘K)"
          className="hidden md:inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-700 text-xs font-semibold text-zinc-300 hover:bg-zinc-800"
        >
          <CommandIcon className="h-3.5 w-3.5" /> Commands
          <kbd className="ml-1 rounded border border-zinc-700 px-1 text-[11px] text-zinc-400">Ctrl K</kbd>
        </button>
        <PopOutMenu />
        <button
          type="button"
          onClick={() => setSettingsTab("general")}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold text-zinc-300 hover:bg-zinc-800"
        >
          <Settings className="h-4 w-4" /> <span className="hidden md:inline">Settings</span>
        </button>
      </header>

      <HostChecklist
        station={station}
        isLive={isLive}
        onOpenSettings={(tab) => setSettingsTab(tab)}
        onGoLive={() => setShowGoLive(true)}
      />

      <CollabInvites
        state={collab.state}
        onChanged={(next, text) => {
          collab.put(next);
          setNotice({ tone: "info", text });
        }}
      />
      <CollabStrip state={collab.state} onOpen={() => setShowCollab(true)} />

      <IncomingPasses
        state={passes.state}
        isLive={isLive}
        onChanged={(text) => {
          passes.reload();
          bump();
          setNotice({ tone: "info", text });
        }}
      />

      {notice && (
        <div
          role="status"
          className={`flex items-center gap-2 px-4 py-2 text-xs border-b ${
            notice.tone === "error" ? "bg-rose-950/60 text-rose-200 border-rose-900" : "bg-violet-950/60 text-violet-200 border-violet-900"
          }`}
        >
          <span className="flex-1">
            {notice.text}
            {notice.link && (
              <Link href={notice.link.href} className="ml-2 font-bold underline underline-offset-2 hover:text-white">
                {notice.link.label}
              </Link>
            )}
          </span>
          {notice.action && (
            <button
              type="button"
              onClick={() => {
                const act = notice.action!;
                setNotice(null);
                act.run();
              }}
              className="inline-flex items-center h-7 px-3 rounded-md bg-white/10 hover:bg-white/20 text-xs font-bold text-white"
            >
              {notice.action.label}
            </button>
          )}
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss">
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <StatusStrip
        isLive={isLive}
        startedAt={nowPlaying.data?.startedAt}
        connected={isConnected}
        reconnectAttempts={reconnectAttempts}
        queue={queue.data}
        lines={toggles}
      />
      {isLive && <IdleEndWarning autoEndsAt={queue.data?.autoEndsAt} />}
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} commands={commands} />
      <ReportDialog
        open={Boolean(reportTarget)}
        onClose={() => setReportTarget(null)}
        targetType="SONG"
        targetId={reportTarget?.id ?? ""}
        targetLabel={reportTarget ? `${reportTarget.songName} by ${reportTarget.artistName}` : ""}
      />

      {/* ── Three columns ───────────────────────────────────────────── */}
      <div
        ref={columnsRef}
        style={
          {
            ...(layout.queueWidth !== null ? { "--qc-queue": `${layout.queueWidth}px` } : {}),
            ...(layout.sideWidth !== null ? { "--qc-side": `${layout.sideWidth}px` } : {}),
          } as React.CSSProperties
        }
        className={
          only
            ? "flex-1 min-h-0 grid grid-cols-1"
            : "flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[var(--qc-queue,minmax(300px,1fr))_minmax(380px,1.5fr)_var(--qc-side,minmax(280px,0.95fr))]"
        }
      >
        <div
          ref={queueColRef}
          className={`relative order-2 lg:order-1 min-h-[24rem] lg:min-h-0 min-w-0 border-t lg:border-t-0 lg:border-r border-zinc-800 ${partClass("queue")}`}
        >
          <ColumnHandle
            edge="right"
            label="Resize the queue column"
            value={layout.queueWidth}
            onPointerDown={startResize("queue")}
            onKeyDown={nudgeResize("queue")}
            onReset={layout.resetWidths}
          />
          <LiveModule name="queue">
          <QueuePanel
            isLive={isLive}
            offline={offline}
            data={queueView}
            loading={queue.loading}
            error={queue.error}
            busyKey={busyKey}
            onAction={onQueueAction}
            onFreeSkip={freeSkip}
            freeSkipReady={Boolean(station.hostSettings?.freeSkipTierId)}
            onOpenFreeSkipSettings={() => setShowSkips(true)}
            onClearHistory={clearHistory}
            onBulk={isLive ? bulk : undefined}
            cardSize={layout.cardSize}
            onCardSizeChange={layout.setCardSize}
            onResetWidths={widthsCustom ? layout.resetWidths : undefined}
            onReorder={isLive ? (entry, intent, target) => {
              if (!sessionId || revision === undefined) return;
              run(
                `reorder:${entry.id}`,
                () => api.liveSessions.reorderEntry(sessionId, entry.id, { intent, targetEntryId: target?.id, expectedQueueRevision: revision }),
                "Couldn't move that song",
              );
            } : undefined}
          />
          </LiveModule>
        </div>
        <div className={`order-1 lg:order-2 min-h-0 min-w-0 ${partClass("player")}`}>
          <LiveModule name="player">
          <PlayerDeck
            isLive={isLive}
            artistNote={queue.data?.active.find((e) => e.id === currentEntryId)?.artistNote ?? null}
            aiFlag={queue.data?.active.find((e) => e.id === currentEntryId)?.aiFlag ?? null}
            soundCheck={(() => {
              // The song in the deck: the one playing, or (offline) the one being listened to
              const id = !isLive && preview ? preview.entryId : currentEntryId;
              const all = [...(queue.data?.active ?? []), ...(queue.data?.history ?? [])];
              return all.find((e) => e.id === id)?.soundCheck ?? null;
            })()}
            session={nowPlaying.data}
            loading={nowPlaying.loading}
            waitingCount={waitingCount}
            busyKey={busyKey}
            onLoadNext={() => sessionId && run("play-next", () => api.liveSessions.playNext(sessionId, revision), "Couldn't load the next track")}
            onComplete={() =>
              sessionId && currentEntryId &&
              run("complete-current", () => api.liveSessions.completeQueueEntry(sessionId, currentEntryId, revision), "Couldn't mark as played")
            }
            onSkip={() =>
              sessionId && currentEntryId &&
              run("skip-current", () => api.liveSessions.skipQueueEntry(sessionId, currentEntryId, revision), "Couldn't send it to History")
            }
            onClear={() => sessionId && run("clear-player", () => api.liveSessions.clearPlayer(sessionId, revision), "Couldn't clear the player")}
            onGoLive={() => setShowGoLive(true)}
            preview={preview}
            onClosePreview={() => setPreview(null)}
          />
          </LiveModule>
        </div>
        <div
          ref={sideColRef}
          className={`relative order-3 min-h-0 min-w-0 border-t lg:border-t-0 lg:border-l border-zinc-800 ${partClass("side")}`}
        >
          <ColumnHandle
            edge="left"
            label="Resize the session column"
            value={layout.sideWidth}
            onPointerDown={startResize("side")}
            onKeyDown={nudgeResize("side")}
            onReset={layout.resetWidths}
          />
          <LiveModule name="side panel">
          <SidePanel
            isLive={isLive}
            sessionId={sessionId}
            stationSlug={station.slug}
            history={queue.data?.history ?? []}
            supporters={supporters}
            onSupportersChanged={loadSupporters}
            activitySessionId={queueSessionId}
            activityKey={queue.data?.queueRevision}
            chat={streamsHere}
          />
          </LiveModule>
        </div>
      </div>

      {/* ── Phones: one part at a time ─────────────────────────────── */}
      <nav aria-label="Console parts" className={`${only ? "hidden" : "lg:hidden grid"} grid-cols-3 border-t border-zinc-800 bg-zinc-950`}>
        {(
          [
            ["player", "Player", <Play key="i" className="h-5 w-5" />],
            ["queue", "Queue", <ListMusic key="i" className="h-5 w-5" />],
            ["more", "History & more", <History key="i" className="h-5 w-5" />],
          ] as const
        ).map(([id, label, icon]) => (
          <button
            key={id}
            type="button"
            aria-pressed={phonePanel === id}
            onClick={() => setPhonePanel(id)}
            className={`relative flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${
              phonePanel === id ? "text-violet-200 bg-violet-500/10" : "text-zinc-400"
            }`}
          >
            {icon}
            {label}
            {id === "queue" && waitingCount > 0 && (
              <span className="absolute top-1 right-[calc(50%-1.6rem)] min-w-[18px] rounded-full bg-violet-600 px-1 text-[11px] font-bold leading-[18px] text-white tabular-nums">
                {waitingCount > 99 ? "99+" : waitingCount}
              </span>
            )}
          </button>
        ))}
      </nav>

      {/* ── Bottom action bar ───────────────────────────────────────── */}
      <footer
        className={`${only ? "hidden" : "flex"} flex-wrap items-center gap-2 px-3 py-2.5 border-t border-zinc-800 bg-zinc-900/80`}
      >
        <BarButton onClick={() => setShowSkips(true)} icon={<Gift className="h-4 w-4" />} tone="emerald">
          Skips
          {skipSale && <SaleBadge sale={skipSale} onEnded={() => setSkipSale(null)} />}
        </BarButton>
        <BarButton onClick={() => setSongWarsOpen(true)} icon={<Swords className="h-4 w-4" />} tone="violet">
          Song Wars
        </BarButton>
        <BarButton onClick={() => setShowPass(true)} icon={<ArrowRightLeft className="h-4 w-4" />}>
          Pass queue
        </BarButton>
        {isLive && station.onSiteStreamingAllowed !== false && (
          <BarButton
            onClick={() => setShowOnAir(true)}
            icon={<Radio className="h-4 w-4" />}
            tone={onAirLive ? "rose" : station.hostSettings?.streamOnSite ? "violet" : "default"}
          >
            {onAirLive ? (
              <>
                On air <span className="font-mono tabular-nums">{onAirClock}</span>
              </>
            ) : (
              "Stream on TheQueue"
            )}
          </BarButton>
        )}
        <BarButton onClick={() => setShowCollab(true)} icon={<Handshake className="h-4 w-4" />}>
          Collab
        </BarButton>
        <BarButton onClick={() => setSettingsTab("schedule")} icon={<CalendarClock className="h-4 w-4" />}>
          Schedule
        </BarButton>
        <BarButton onClick={() => setSettingsTab("general")} icon={<SlidersHorizontal className="h-4 w-4" />}>
          Station settings
        </BarButton>
        <ShareButton slug={station.slug} />
        <Link
          href={`/${station.slug}`}
          target="_blank"
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-800 text-xs font-semibold text-zinc-300 hover:bg-zinc-800"
        >
          <ExternalLink className="h-4 w-4" /> Public page
        </Link>
        <Link
          href="/host/payments"
          className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-800 text-xs font-semibold text-zinc-300 hover:bg-zinc-800"
        >
          <DollarSign className="h-4 w-4" /> Income
        </Link>

        <div className="flex-1" />

        <span className="hidden xl:inline text-[11px] text-zinc-400 mr-1">
          {isLive ? "This broadcast:" : "When you go live:"}
        </span>
        <StatusToggle label="Submissions" on={toggles.submissionsOpen} busy={busyKey === "toggle:submissionsOpen"} onClick={() => flip("submissionsOpen")} />
        <StatusToggle label="Free line" on={toggles.freeLineOpen} busy={busyKey === "toggle:freeLineOpen"} onClick={() => flip("freeLineOpen")} />
        <StatusToggle label="Paid priority" on={toggles.paidSubmissionsOpen} busy={busyKey === "toggle:paidSubmissionsOpen"} onClick={() => flip("paidSubmissionsOpen")} />

        {isLive ? (
          <button
            type="button"
            onClick={endBroadcast}
            disabled={ending}
            className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-black uppercase tracking-wider disabled:opacity-50"
          >
            {ending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Square className="h-3.5 w-3.5 fill-current" />}
            End broadcast
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setShowGoLive(true)}
            className="inline-flex items-center gap-2 h-9 px-4 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-black uppercase tracking-wider"
          >
            <Radio className="h-4 w-4" /> Go live
          </button>
        )}
      </footer>

      {showSkips && (
        <SkipsMenu
          station={station}
          onClose={() => setShowSkips(false)}
          onStationChange={onStationChange}
          onSaleChange={setSkipSale}
          onEditTiers={() => {
            setShowSkips(false);
            setSettingsTab("tiers");
          }}
        />
      )}

      <StationSettingsDrawer
        open={settingsTab !== null}
        initialTab={settingsTab ?? "general"}
        station={station}
        onClose={() => setSettingsTab(null)}
        onSaved={(next) => {
          onStationChange(next);
          // AI flags come with the queue, so turning them on or off shows straight away
          queue.reload();
        }}
      />

      <SongWarsPanel
        open={songWarsOpen}
        onClose={closeSongWars}
        sessionId={sessionId}
        revision={revision}
        onQueueChanged={bump}
        notify={(text, tone = "info") => setNotice({ tone, text })}
      />

      {priorityTarget && queueSessionId && (
        <PriorityDialog
          entry={priorityTarget}
          sessionId={queueSessionId}
          tiers={queue.data?.tiers ?? []}
          onClose={() => setPriorityTarget(null)}
          onChanged={(text) => {
            setPriorityTarget(null);
            setNotice({ tone: "info", text });
            bump();
          }}
        />
      )}

      {blockTarget && (
        <BlockDialog
          entry={blockTarget}
          onClose={() => setBlockTarget(null)}
          onBlocked={(name, removed) => {
            setBlockTarget(null);
            setNotice({
              tone: "info",
              text: `${name} is blocked from submitting${removed ? ` and ${removed} waiting track${removed === 1 ? " was" : "s were"} removed` : ""}. Unblock them in Settings → Blocked.`,
            });
            bump();
          }}
        />
      )}

      {showCollab && (
        <CollabDialog
          state={collab.state}
          isLive={isLive}
          onClose={() => setShowCollab(false)}
          onChanged={(next, text) => {
            collab.put(next);
            if (text) setNotice({ tone: "info", text });
          }}
        />
      )}
      {showOnAir && (
        <OnAirPanel
          onAir={onAir}
          termsAccepted={onAirTermsAccepted}
          onTermsAccepted={() => setOnAirTermsAccepted(true)}
          slug={station.slug}
          onClose={() => setShowOnAir(false)}
        />
      )}
      {showPass && (
        <PassQueueDialog
          state={passes.state}
          onClose={() => setShowPass(false)}
          onChanged={() => {
            passes.reload();
            bump();
          }}
        />
      )}
      {showGoLive && (
        <GoLiveDialog
          station={station}
          onClose={() => setShowGoLive(false)}
          onLive={async (newSessionId) => {
            setShowGoLive(false);
            // Streams on TheQueue: start streaming right away, while the Go live
            // press still counts (browsers only open the mic and tab sharing
            // straight after a press)
            if (streamsHere) startStreaming(newSessionId);
            await reloadStation();
            bump();
          }}
        />
      )}
    </div>
  );
}

/** "20% off · 12:34" on the Skips button while a sale runs */
function SaleBadge({ sale, onEnded }: { sale: NonNullable<HostSkipSaleStatus["sale"]>; onEnded: () => void }) {
  const left = useSecondsLeft(sale.endsAt);
  React.useEffect(() => {
    if (left === 0) onEnded();
  }, [left, onEnded]);
  return (
    <span className="ml-1 inline-flex items-center rounded-full bg-emerald-500 px-1.5 py-0.5 text-[11px] font-black text-zinc-950 tabular-nums">
      {saleLabel(sale.kind, sale.amount)} · {formatLeft(left)}
    </span>
  );
}

/**
 * The edge between two columns. Drag it (or use the arrow keys) to make a
 * column wider; double-click puts the widths back. Desktop only, since the
 * columns stack on phones.
 */
function ColumnHandle({
  edge,
  label,
  value,
  onPointerDown,
  onKeyDown,
  onReset,
}: {
  edge: "left" | "right";
  label: string;
  value: number | null;
  onPointerDown: (e: React.PointerEvent<HTMLDivElement>) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLDivElement>) => void;
  onReset: () => void;
}) {
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value ?? undefined}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      onDoubleClick={onReset}
      className={`group hidden lg:block absolute inset-y-0 z-20 w-3 cursor-col-resize touch-none outline-none ${
        edge === "right" ? "-right-1.5" : "-left-1.5"
      }`}
    >
      <span className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 rounded-full bg-transparent transition-colors group-hover:bg-violet-500/70 group-focus-visible:bg-violet-500 group-active:bg-violet-400" />
    </div>
  );
}

function BarButton({
  onClick,
  icon,
  tone = "default",
  children,
}: {
  onClick: () => void;
  icon: React.ReactNode;
  tone?: "default" | "emerald" | "violet" | "rose";
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-semibold transition-colors ${
        tone === "emerald"
          ? "border-emerald-600/60 text-emerald-300 hover:bg-emerald-950/50"
          : tone === "violet"
            ? "border-violet-500/60 text-violet-200 hover:bg-violet-950/50"
            : tone === "rose"
              ? "border-rose-500/70 bg-rose-500/15 text-rose-100 hover:bg-rose-500/25"
              : "border-zinc-800 text-zinc-300 hover:bg-zinc-800"
      }`}
    >
      {icon}
      {children}
    </button>
  );
}

function StatusToggle({ label, on, busy, onClick }: { label: string; on: boolean; busy: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      onClick={onClick}
      disabled={busy}
      className={`inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border text-xs font-bold transition-colors disabled:opacity-60 ${
        on
          ? "border-emerald-600/50 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
          : "border-rose-700/50 bg-rose-500/10 text-rose-300 hover:bg-rose-500/20"
      }`}
    >
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <span className={`h-1.5 w-1.5 rounded-full ${on ? "bg-emerald-400" : "bg-rose-400"}`} />}
      {label} <span className="opacity-70">{on ? "on" : "off"}</span>
    </button>
  );
}

function ShareButton({ slug }: { slug: string }) {
  const [copied, setCopied] = React.useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        if ((await shareLink(`${window.location.origin}/${slug}`)) === "copied") {
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }
      }}
      className="inline-flex items-center gap-1.5 h-9 px-3 rounded-lg border border-zinc-800 text-xs font-semibold text-zinc-300 hover:bg-zinc-800"
    >
      {copied ? <Check className="h-4 w-4 text-emerald-400" /> : <Copy className="h-4 w-4" />}
      {copied ? "Link copied" : "Share station"}
    </button>
  );
}

function GoLiveDialog({
  station,
  onClose,
  onLive,
}: {
  station: HostStationDetail;
  onClose: () => void;
  onLive: (sessionId?: string) => Promise<void>;
}) {
  const s = station.hostSettings;
  const [title, setTitle] = React.useState(s?.liveTitle || `${station.stationName} — music reviews`);
  const [streamUrl, setStreamUrl] = React.useState(station.streamUrl || "");
  const [submissionsOpen, setSubmissionsOpen] = React.useState(s?.defaultSubmissionsOpen ?? true);
  const [freeLineOpen, setFreeLineOpen] = React.useState(s?.defaultFreeLineOpen ?? true);
  const [paidOpen, setPaidOpen] = React.useState(s?.defaultPaidSubmissionsOpen ?? true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const choices: GoLiveChoices = {
    liveTitle: title,
    streamUrl,
    submissionsOpen,
    freeLineOpen,
    paidSubmissionsOpen: paidOpen,
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const live = await api.host.goLive({
        liveTitle: title.trim(),
        primaryStreamingPlatform: station.primaryStreamingPlatform,
        streamUrl: streamUrl.trim() || undefined,
        submissionsOpen,
        freeLineOpen,
        paidSubmissionsOpen: paidOpen,
      });
      await onLive(live?.id);
    } catch (err: any) {
      setError(err?.message || "Couldn't go live");
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Go live">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/75 backdrop-blur-sm" />
      <form onSubmit={submit} className="qt-pop relative w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-5 shadow-2xl">
        <div>
          <h2 className="text-lg font-bold text-zinc-50">Go live</h2>
          <p className="text-xs text-zinc-400 mt-1">
            {station.hostSettings?.streamOnSite
              ? "You stream right here on TheQueue: after you go live, start your audio in the box that opens. Listeners hear you and submit tracks on your station page."
              : `Start your stream on ${labelFor(station.primaryStreamingPlatform)} first. Viewers listen there, and submit tracks on your station page.`}
          </p>
        </div>
        <ShowPresetPicker
          choices={choices}
          onPick={(c) => {
            setTitle(c.liveTitle);
            setStreamUrl(c.streamUrl);
            setSubmissionsOpen(c.submissionsOpen);
            setFreeLineOpen(c.freeLineOpen);
            setPaidOpen(c.paidSubmissionsOpen);
          }}
        />
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-zinc-300">Broadcast title</span>
          <input
            required
            minLength={3}
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 focus:outline-none focus:border-violet-500"
          />
        </label>
        {!station.hostSettings?.streamOnSite && (
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-zinc-300">Where viewers can watch and listen</span>
          <input
            type="url"
            value={streamUrl}
            onChange={(e) => setStreamUrl(e.target.value)}
            placeholder="https://www.tiktok.com/@you/live"
            className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-violet-500"
          />
        </label>
        )}
        <div className="space-y-3 pt-1 border-t border-zinc-800">
          <div className="pt-3 space-y-3">
            <Toggle checked={submissionsOpen} onChange={setSubmissionsOpen} label="Open submissions" />
            <Toggle checked={freeLineOpen} onChange={setFreeLineOpen} label="Free line" />
            <Toggle checked={paidOpen} onChange={setPaidOpen} label="Paid priority (skip the line)" />
          </div>
        </div>
        <div className="pt-3 border-t border-zinc-800">
          <PreShowCheck choices={choices} />
        </div>
        {error && <p className="text-sm text-rose-400">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="h-10 px-4 rounded-lg text-sm font-semibold text-zinc-300 hover:bg-zinc-800">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-sm font-black uppercase tracking-wide disabled:opacity-50"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4 fill-current" />}
            Go live
          </button>
        </div>
      </form>
    </div>
  );
}

function labelFor(platform?: string) {
  switch (platform) {
    case "TWITCH":
      return "Twitch";
    case "YOUTUBE":
      return "YouTube";
    case "KICK":
      return "Kick";
    case "TIKTOK":
      return "TikTok";
    default:
      return "your platform";
  }
}

function BlockDialog({
  entry,
  onClose,
  onBlocked,
}: {
  entry: HostQueueEntry;
  onClose: () => void;
  onBlocked: (name: string, removed: number) => void;
}) {
  const [reason, setReason] = React.useState("");
  const [removeQueued, setRemoveQueued] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await api.host.blockSubmitter({ queueEntryId: entry.id, reason: reason.trim() || undefined, removeQueued });
      onBlocked(entry.submitterName, res.removed);
    } catch (err: any) {
      setError(err?.message || "Couldn't block this person");
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Block submitter">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/75 backdrop-blur-sm" />
      <form onSubmit={submit} className="qt-pop relative w-full max-w-md rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-4 shadow-2xl">
        <div>
          <h2 className="text-lg font-bold text-zinc-50">Block {entry.submitterName}?</h2>
          <p className="text-xs text-zinc-400 mt-1">
            They won't be able to submit to your station, live or in future broadcasts. They aren't told why,
            and you can unblock them any time in Settings → Blocked.
          </p>
        </div>
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold text-zinc-300">Note for yourself (optional)</span>
          <input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={500}
            placeholder="e.g. Spamming the queue"
            className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-violet-500"
          />
        </label>
        <Toggle
          checked={removeQueued}
          onChange={setRemoveQueued}
          label="Also remove their waiting tracks"
          hint="Paid tracks are removed the normal way, including any refund."
        />
        {error && <p className="text-sm text-rose-400">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="h-10 px-4 rounded-lg text-sm font-semibold text-zinc-300 hover:bg-zinc-800">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-sm font-bold disabled:opacity-50"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Block
          </button>
        </div>
      </form>
    </div>
  );
}

/** The host moves a waiting song to another tier, or back to the free line. */
function PriorityDialog({
  entry,
  sessionId,
  tiers,
  onClose,
  onChanged,
}: {
  entry: HostQueueEntry;
  sessionId: string;
  tiers: LiveTierOption[];
  onClose: () => void;
  onChanged: (message: string) => void;
}) {
  const current = entry.isPriority ? entry.tierSnapshotId ?? null : "FREE";
  const [choice, setChoice] = React.useState<string>(current ?? "FREE");
  const [paidOutside, setPaidOutside] = React.useState(Boolean(entry.hostGrant));
  const [note, setNote] = React.useState(entry.hostGrant?.note ?? "");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const toFree = choice === "FREE";
  const unchanged = choice === current && (toFree || (paidOutside === Boolean(entry.hostGrant) && note === (entry.hostGrant?.note ?? "")));
  const chosen = tiers.find((t) => t.tierSnapshotId === choice);
  const money = (c: number) => `$${(c / 100).toFixed(2)}`;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api.liveSessions.changeEntryTier(sessionId, entry.id, {
        destinationType: toFree ? "FREE" : "PRIORITY_TIER",
        ...(toFree ? {} : { tierSnapshotId: choice, paidOutside, note: paidOutside ? note.trim() || undefined : undefined }),
      });
      onChanged(
        toFree
          ? `"${entry.songName}" moved to the free line.`
          : `"${entry.songName}" moved to ${chosen?.name ?? "that tier"}${paidOutside ? " (paid outside TheQueue)" : ""}.`,
      );
    } catch (err: any) {
      setError(err?.message || "Couldn't change the priority");
      setBusy(false);
    }
  };

  const option = (value: string, title: string, detail: string) => (
    <label
      key={value}
      className={`flex items-center gap-3 p-3 rounded-lg border cursor-pointer transition-colors ${
        choice === value ? "border-violet-500 bg-violet-950/30" : "border-zinc-800 hover:border-zinc-700"
      }`}
    >
      <input
        type="radio"
        name="priority-choice"
        value={value}
        checked={choice === value}
        onChange={() => setChoice(value)}
        className="h-4 w-4 text-violet-600 focus:ring-violet-500"
      />
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold text-zinc-100">
          {title}
          {value === current && <span className="ml-2 text-[11px] uppercase tracking-wider text-zinc-400">Now</span>}
        </span>
        <span className="block text-[11px] text-zinc-400">{detail}</span>
      </span>
    </label>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Change priority">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-black/75 backdrop-blur-sm" />
      <form onSubmit={submit} className="relative w-full max-w-md max-h-[90vh] supports-[height:100dvh]:max-h-[90dvh] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-900 p-6 space-y-4 shadow-2xl">
        <div>
          <h2 className="text-lg font-bold text-zinc-50">Change priority</h2>
          <p className="text-xs text-zinc-400 mt-1 truncate">
            "{entry.songName}" by {entry.artistName} · from {entry.submitterName}
          </p>
        </div>

        <fieldset className="space-y-2">
          <legend className="sr-only">Where this song goes</legend>
          {option("FREE", "Free line", "Back with the free submissions")}
          {tiers.map((t) =>
            option(
              t.tierSnapshotId,
              t.name,
              `${money(t.priceCents)}${t.trackCount > 1 ? ` for ${t.trackCount} songs` : ""} · rank ${t.priorityRank}`,
            ),
          )}
          {tiers.length === 0 && (
            <p className="text-xs text-zinc-400">This broadcast has no priority tiers. Add some in Station settings; they start with your next broadcast.</p>
          )}
        </fieldset>

        {!toFree && (
          <div className="space-y-3 pt-1">
            <Toggle
              checked={paidOutside}
              onChange={setPaidOutside}
              label="They paid me outside TheQueue"
              hint="PayPal, gifts, cash… The song gets a badge so you remember why it moved."
            />
            {paidOutside && (
              <label className="block space-y-1.5">
                <span className="text-xs font-semibold text-zinc-300">Note (optional)</span>
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  maxLength={200}
                  placeholder="e.g. PayPal $15, TikTok gift"
                  className="w-full h-10 px-3 rounded-lg bg-zinc-950 border border-zinc-800 text-sm text-zinc-100 placeholder:text-zinc-400 focus:outline-none focus:border-violet-500"
                />
              </label>
            )}
          </div>
        )}

        {entry.paidOnPlatform && choice !== current && (
          <p className="text-xs text-amber-300">
            They paid through TheQueue for this song. Moving it doesn't refund or charge anything.
          </p>
        )}
        <p className="text-[11px] text-zinc-400">It goes to the end of its new group in the queue.</p>

        {error && <p className="text-sm text-rose-400">{error}</p>}
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="h-10 px-4 rounded-lg text-sm font-semibold text-zinc-300 hover:bg-zinc-800">
            Cancel
          </button>
          <button
            type="submit"
            disabled={busy || unchanged}
            className="inline-flex items-center gap-2 h-10 px-5 rounded-lg bg-violet-600 hover:bg-violet-500 text-white text-sm font-bold disabled:opacity-50"
          >
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            Save
          </button>
        </div>
      </form>
    </div>
  );
}

/** Shown in the last 15 minutes before a live ends by itself (90 minutes without playing a song). */
const IDLE_WARN_MS = 15 * 60 * 1000;

function IdleEndWarning({ autoEndsAt }: { autoEndsAt?: string }) {
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  if (!autoEndsAt) return null;
  const endsAt = new Date(autoEndsAt).getTime();
  const left = endsAt - now;
  if (left > IDLE_WARN_MS) return null;
  const mins = Math.max(0, Math.ceil(left / 60000));
  const at = new Date(endsAt).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  return (
    <div
      role="alert"
      className="flex items-center gap-2 px-4 py-2 text-xs border-b bg-amber-950/60 text-amber-100 border-amber-900"
    >
      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />
      <span>
        No song played for a while. Your live ends by itself{" "}
        <strong>{mins <= 1 ? "in about a minute" : `in ${mins} minutes`}</strong> ({at}) unless you play a song from the
        queue. Your queue and history are kept.
      </span>
    </div>
  );
}

/** Open the queue, player or side panel in its own window */
function PopOutMenu() {
  const [open, setOpen] = React.useState(false);
  const box = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  return (
    <div ref={box} className="relative hidden lg:block">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        title="Open part of the console in its own window, for a second screen"
        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg border border-zinc-700 text-xs font-semibold text-zinc-300 hover:bg-zinc-800"
      >
        <ExternalLink className="h-3.5 w-3.5" /> Pop out
      </button>
      {open && (
        <div className="absolute right-0 z-50 mt-1 w-48 overflow-hidden rounded-lg border border-zinc-700 bg-zinc-900 shadow-xl">
          {(
            [
              ["queue", "The queue"],
              ["player", "The player"],
              ["side", "History and activity"],
            ] as const
          ).map(([part, label]) => (
            <button
              key={part}
              type="button"
              onClick={() => {
                popOut(part);
                setOpen(false);
              }}
              className="block w-full px-3 py-2 text-left text-xs text-zinc-200 hover:bg-zinc-800"
            >
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
