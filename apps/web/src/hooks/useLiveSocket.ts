"use client";

import * as React from "react";
import { io, Socket } from "socket.io-client";

/** Window event fired when a song battle in the joined live changes */
export const BATTLE_EVENT = "thequeue:battle";
/** The host started or stopped streaming audio on TheQueue */
export const ONAIR_EVENT = "thequeue:onair";
/** Live chat: a message arrived, messages were taken down, or the chat was cleared */
export const CHAT_EVENT = "thequeue:chat";

/** Window event fired when the host's picks of the night change */
export const PICKS_EVENT = "thequeue:picks";

export interface SocketSessionEventPayload {
  sessionId: string;
  queueRevision: number;
  status?: string;
  timestamp?: string;
}

export interface SocketPlayerEventPayload {
  sessionId: string;
  queueRevision: number;
  currentQueueEntryId?: string | null;
  loadedIntoPlayerAt?: string | null;
  timestamp?: string;
}

export interface SocketJoinResponse {
  success: boolean;
  snapshot?: Record<string, unknown>;
  message?: string;
  isHost?: boolean;
}

export interface SocketEventHandlers {
  onSessionStarted?: (payload: SocketSessionEventPayload) => void;
  onSessionPaused?: (payload: SocketSessionEventPayload) => void;
  onSessionEnded?: (payload: SocketSessionEventPayload) => void;
  onPlayerPlayNext?: (payload: SocketPlayerEventPayload) => void;
  onPlayerLoaded?: (payload: SocketPlayerEventPayload) => void;
  onPlayerCleared?: (payload: SocketPlayerEventPayload) => void;
  onQueueUpdated?: (payload: any) => void;
  /**
   * Reload what changed: "queue" for queue-only changes, "all" when the
   * player or the live itself changed (or it can't tell).
   */
  onReconcile?: (kind?: ReconcileKind) => void;
  /**
   * A cheap "did anything change?" check, used on (re)connect and on the
   * safety timer in place of a full reload. Without it, those reload all.
   */
  onSafetyCheck?: () => void;
}

export type ReconcileKind = "queue" | "all";

export const useLiveSocket = (
  sessionId: string | null,
  handlers: SocketEventHandlers,
) => {
  const [isConnected, setIsConnected] = React.useState(false);
  const [reconnectAttempts, setReconnectAttempts] = React.useState(0);
  const [socketError, setSocketError] = React.useState<string | null>(null);
  const socketRef = React.useRef<Socket | null>(null);

  // Resilience tracking: track last known revision & processed event IDs
  const lastKnownRevisionRef = React.useRef<number>(0);
  const processedEventIdsRef = React.useRef<Set<string>>(new Set());
  const reconcileTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingKindRef = React.useRef<ReconcileKind | null>(null);

  // Keep handlers fresh in ref
  const handlersRef = React.useRef(handlers);
  React.useEffect(() => {
    handlersRef.current = handlers;
  }, [handlers]);

  const handleAuthoritativeEvent = React.useCallback(
    (
      payload: { queueRevision?: number; eventId?: string },
      action?: () => void,
      kind: ReconcileKind = "all",
    ) => {
      // 1. Deduplicate by eventId if present
      if (payload.eventId) {
        if (processedEventIdsRef.current.has(payload.eventId)) {
          return;
        }
        processedEventIdsRef.current.add(payload.eventId);
        if (processedEventIdsRef.current.size > 200) {
          const firstKey = processedEventIdsRef.current.keys().next().value;
          if (firstKey) processedEventIdsRef.current.delete(firstKey);
        }
      }

      // 2. Revision comparison
      if (typeof payload.queueRevision === "number") {
        // Out-of-order or duplicate event: discard if revision <= last known
        if (
          lastKnownRevisionRef.current > 0 &&
          payload.queueRevision <= lastKnownRevisionRef.current
        ) {
          return;
        }

        // Missing event gap detected: fetch full snapshot reconciliation
        if (
          lastKnownRevisionRef.current > 0 &&
          payload.queueRevision > lastKnownRevisionRef.current + 1
        ) {
          lastKnownRevisionRef.current = payload.queueRevision;
          handlersRef.current.onReconcile?.("all");
          return;
        }

        lastKnownRevisionRef.current = payload.queueRevision;
      }

      action?.();
      // A burst of messages (a multi-song payment, several moves) refreshes once
      pendingKindRef.current = pendingKindRef.current === "all" || kind === "all" ? "all" : "queue";
      if (reconcileTimerRef.current) return;
      reconcileTimerRef.current = setTimeout(() => {
        reconcileTimerRef.current = null;
        const k = pendingKindRef.current ?? "all";
        pendingKindRef.current = null;
        handlersRef.current.onReconcile?.(k);
      }, 120);
    },
    [],
  );

  /** On (re)connect and on the timer: the cheap check if the page has one, else a full reload */
  const safetyCheck = React.useCallback(() => {
    if (handlersRef.current.onSafetyCheck) handlersRef.current.onSafetyCheck();
    else handlersRef.current.onReconcile?.("all");
  }, []);

  React.useEffect(() => {
    if (!sessionId) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      setIsConnected(false);
      lastKnownRevisionRef.current = 0;
      processedEventIdsRef.current.clear();
      return;
    }

    const wsUrl = process.env.NEXT_PUBLIC_WS_URL;
    if (!wsUrl) {
      // When separate WS URL is not configured, use authoritative polling fallback
      setIsConnected(true);
      const pollInterval = setInterval(() => {
        safetyCheck();
      }, 5000);
      const onReturn = () => {
        if (document.visibilityState === "visible") safetyCheck();
      };
      document.addEventListener("visibilitychange", onReturn);
      return () => {
        clearInterval(pollInterval);
        document.removeEventListener("visibilitychange", onReturn);
      };
    }

    const socketUrl = wsUrl;

    let socket: Socket | null = null;
    try {
      // Keep trying for as long as the page is open, waiting longer each time
      // (1 s, 2 s, 4 s ... up to 30 s), so a panel left open through a phone
      // sleep or a network drop always comes back on its own
      socket = io(socketUrl, {
        withCredentials: true,
        transports: ["websocket", "polling"],
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 1000,
        reconnectionDelayMax: 30_000,
        randomizationFactor: 0.5,
        timeout: 8000,
      });

      socketRef.current = socket;

      socket.on("connect", () => {
        setIsConnected(true);
        setSocketError(null);
        // Join authoritative session room
        socket?.emit(
          "join-session",
          { sessionId },
          (res: SocketJoinResponse) => {
            if (res?.success) {
              safetyCheck();
            } else {
              setSocketError(res?.message || "Failed to join live session room");
            }
          },
        );
      });

      socket.on("disconnect", (reason) => {
        setIsConnected(false);
        // The server closed it on purpose: socket.io won't retry by itself
        if (reason === "io server disconnect") socket?.connect();
      });

      socket.on("connect_error", () => {
        setIsConnected(false);
      });

      socket.io.on("reconnect_attempt", (attempt) => setReconnectAttempts(attempt));
      socket.io.on("reconnect", () => setReconnectAttempts(0));

      // Authoritative event listeners with resilience filtering
      socket.on("session.started", (data: SocketSessionEventPayload) => {
        handleAuthoritativeEvent(data, () => handlersRef.current.onSessionStarted?.(data));
      });

      socket.on("session.paused", (data: SocketSessionEventPayload) => {
        handleAuthoritativeEvent(data, () => handlersRef.current.onSessionPaused?.(data));
      });

      socket.on("session.ended", (data: SocketSessionEventPayload) => {
        handleAuthoritativeEvent(data, () => handlersRef.current.onSessionEnded?.(data));
      });

      socket.on("player.playNext", (data: SocketPlayerEventPayload) => {
        handleAuthoritativeEvent(data, () => handlersRef.current.onPlayerPlayNext?.(data));
      });

      socket.on("player.loaded", (data: SocketPlayerEventPayload) => {
        handleAuthoritativeEvent(data, () => handlersRef.current.onPlayerLoaded?.(data));
      });

      socket.on("player.cleared", (data: SocketPlayerEventPayload) => {
        handleAuthoritativeEvent(data, () => handlersRef.current.onPlayerCleared?.(data));
      });

      socket.on("queue.entryAdded", (data: any) => {
        handleAuthoritativeEvent(data, () => handlersRef.current.onQueueUpdated?.(data), "queue");
      });

      socket.on("queue.entryMoved", (data: any) => {
        handleAuthoritativeEvent(data, () => handlersRef.current.onQueueUpdated?.(data), "queue");
      });

      socket.on("queue.entrySkipped", (data: any) => {
        handleAuthoritativeEvent(data, () => handlersRef.current.onQueueUpdated?.(data));
      });

      socket.on("queue.entryCompleted", (data: any) => {
        handleAuthoritativeEvent(data, () => handlersRef.current.onQueueUpdated?.(data));
      });

      socket.on("queue.entryRemoved", (data: any) => {
        handleAuthoritativeEvent(data, () => handlersRef.current.onQueueUpdated?.(data), "queue");
      });

      socket.on("queue.reordered", (data: any) => {
        handleAuthoritativeEvent(data, () => handlersRef.current.onQueueUpdated?.(data), "queue");
      });

      // Changes made outside the host's own buttons: a new song, a payment,
      // a boost, an artist editing their song, artwork or an AI flag ready
      for (const name of [
        "queue.changed",
        "queue.songChanged",
        "queue.entryRequeued",
        "queue.tierChanged",
        "queue.historyCleared",
      ]) {
        socket.on(name, (data: any) => {
          handleAuthoritativeEvent(data ?? {}, () => handlersRef.current.onQueueUpdated?.(data), "queue");
        });
      }
      // The host starred or unstarred a pick of the night
      socket.on("queue.picksChanged", (data: any) => {
        handleAuthoritativeEvent(data ?? {}, () => handlersRef.current.onQueueUpdated?.(data), "queue");
        window.dispatchEvent(new CustomEvent(PICKS_EVENT));
      });

      // Song battles keep their own state: tell battle cards on the page to refresh
      socket.on("battle.updated", () => {
        window.dispatchEvent(new CustomEvent(BATTLE_EVENT));
      });
      socket.on("onair.changed", (data: { sessionId: string; onAir: boolean }) => {
        window.dispatchEvent(new CustomEvent(ONAIR_EVENT, { detail: data }));
      });
      for (const type of ["chat.message", "chat.deleted", "chat.cleared"]) {
        socket.on(type, (payload: unknown) => {
          window.dispatchEvent(new CustomEvent(CHAT_EVENT, { detail: { sessionId, type, payload } }));
        });
      }
    } catch {
      // Fallback
    }

    // Safety check alongside the socket: every 30 s while connected, in case
    // a message was missed; every 8 s while the connection is down
    let lastCheck = Date.now();
    const pollInterval = setInterval(() => {
      const every = socket?.connected ? 30_000 : 8_000;
      if (Date.now() - lastCheck < every - 500) return;
      lastCheck = Date.now();
      safetyCheck();
    }, 2_000);

    // Phones pause pages in the background (switching to TikTok to watch the
    // live, or locking the screen), and the socket gives up after a few tries.
    // Coming back: catch up straight away and reconnect.
    const onReturn = () => {
      if (document.visibilityState !== "visible") return;
      safetyCheck();
      if (socket && !socket.connected) socket.connect();
    };
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("online", onReturn);

    return () => {
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("online", onReturn);
      clearInterval(pollInterval);
      if (socket) {
        socket.removeAllListeners();
        socket.disconnect();
      }
      socketRef.current = null;
      setIsConnected(false);
    };
  }, [sessionId, handleAuthoritativeEvent, safetyCheck]);

  return {
    isConnected,
    /** How many times it has tried to reconnect since the connection dropped (0 when connected) */
    reconnectAttempts,
    socketError,
    reconcile: () => handlersRef.current.onReconcile?.("all"),
  };
};
