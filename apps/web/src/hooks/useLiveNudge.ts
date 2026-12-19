"use client";

import * as React from "react";
import { useLiveSocket, type ReconcileKind } from "./useLiveSocket";

/**
 * Live messages for pages that watch a live (station page, overlays,
 * moderators): calls `onChange` as soon as the queue or player changes,
 * instead of waiting for the next poll. Returns whether the live connection
 * is up, so a page can poll slowly while it is and quickly while it isn't.
 */
export function useLiveNudge(sessionId: string | null | undefined, onChange: (kind: ReconcileKind) => void) {
  const ref = React.useRef(onChange);
  ref.current = onChange;
  const handlers = React.useMemo(() => ({ onReconcile: (kind?: ReconcileKind) => ref.current(kind ?? "all") }), []);
  const { isConnected } = useLiveSocket(sessionId ?? null, handlers);
  return isConnected;
}

/** Poll every `fast` ms while the live connection is down, every `slow` ms while it's up */
export function useAdaptivePoll(load: () => void, connected: boolean, fast: number, slow: number, enabled = true) {
  const ref = React.useRef(load);
  ref.current = load;
  React.useEffect(() => {
    if (!enabled) return;
    const t = setInterval(() => ref.current(), connected ? slow : fast);
    return () => clearInterval(t);
  }, [connected, fast, slow, enabled]);
}
