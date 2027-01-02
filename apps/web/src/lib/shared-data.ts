"use client";

import * as React from "react";

/**
 * One place that loads, caches and shares data between parts of the site.
 *
 * Every piece of data has a key (like "live:public"). However many parts of
 * the page ask for the same key, there is one request in flight, one copy of
 * the answer and one timer refreshing it. Moving between pages reuses what
 * was loaded a moment ago instead of starting from empty.
 *
 * - Timers pause while the tab is hidden and catch up when it comes back.
 * - `invalidateShared(prefix)` reloads keys after a change (a save, a socket
 *   message), and `setShared` writes a known answer straight in.
 */

type Fetcher<T> = () => Promise<T>;

interface Entry {
  data: unknown;
  error: unknown;
  hasData: boolean;
  updatedAt: number;
  inFlight: Promise<unknown> | null;
  fetcher: Fetcher<unknown> | null;
  listeners: Set<() => void>;
  /** Poll intervals asked for by the parts showing this key right now */
  polls: Map<symbol, number>;
  timer: ReturnType<typeof setInterval> | null;
  timerMs: number;
  /** Bumped on every change, so useSyncExternalStore sees a new snapshot */
  version: number;
  snapshot: SharedState<unknown>;
}

export interface SharedState<T> {
  data: T | undefined;
  error: unknown;
  /** True until the first answer (or error) for this key */
  loading: boolean;
  updatedAt: number;
}

const store = new Map<string, Entry>();
/** Keys not shown anywhere are dropped after this long */
const KEEP_UNUSED_MS = 5 * 60_000;

function entry(key: string): Entry {
  let e = store.get(key);
  if (!e) {
    e = {
      data: undefined,
      error: null,
      hasData: false,
      updatedAt: 0,
      inFlight: null,
      fetcher: null,
      listeners: new Set(),
      polls: new Map(),
      timer: null,
      timerMs: 0,
      version: 0,
      snapshot: { data: undefined, error: null, loading: true, updatedAt: 0 },
    };
    store.set(key, e);
  }
  return e;
}

function emit(e: Entry) {
  e.version += 1;
  e.snapshot = { data: e.data, error: e.error, loading: !e.hasData && !e.error, updatedAt: e.updatedAt };
  e.listeners.forEach((l) => l());
}

/**
 * Load a key, sharing a request already in flight. Answers from the cache
 * when the copy is younger than `maxAgeMs`.
 */
export function fetchShared<T>(key: string, fetcher: Fetcher<T>, maxAgeMs = 0): Promise<T> {
  const e = entry(key);
  e.fetcher = fetcher as Fetcher<unknown>;
  if (e.hasData && Date.now() - e.updatedAt < maxAgeMs) return Promise.resolve(e.data as T);
  if (e.inFlight) return e.inFlight as Promise<T>;
  const p = fetcher()
    .then((data) => {
      e.data = data;
      e.hasData = true;
      e.error = null;
      e.updatedAt = Date.now();
      return data;
    })
    .catch((err) => {
      // Keep the last good answer on screen; only report the error
      e.error = err;
      throw err;
    })
    .finally(() => {
      e.inFlight = null;
      emit(e);
    });
  e.inFlight = p;
  return p;
}

/** Write a known answer for a key (after a save that returned it) */
export function setShared<T>(key: string, value: T | ((prev: T | undefined) => T)) {
  const e = entry(key);
  e.data = typeof value === "function" ? (value as (p: T | undefined) => T)(e.data as T | undefined) : value;
  e.hasData = true;
  e.error = null;
  e.updatedAt = Date.now();
  emit(e);
}

/** Reload every key that starts with `prefix` and is on screen; forget the rest */
export function invalidateShared(prefix: string) {
  for (const [key, e] of store) {
    if (!key.startsWith(prefix)) continue;
    if (e.listeners.size > 0 && e.fetcher) {
      void fetchShared(key, e.fetcher).catch(() => undefined);
    } else {
      e.updatedAt = 0;
    }
  }
}

/** Read what's cached for a key without loading it */
export function peekShared<T>(key: string): T | undefined {
  return store.get(key)?.data as T | undefined;
}

function hidden() {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

function retime(key: string, e: Entry) {
  const want = e.polls.size ? Math.min(...e.polls.values()) : 0;
  if (want === e.timerMs) return;
  if (e.timer) clearInterval(e.timer);
  e.timer = null;
  e.timerMs = want;
  if (want > 0) {
    e.timer = setInterval(() => {
      if (hidden() || !e.fetcher) return;
      void fetchShared(key, e.fetcher).catch(() => undefined);
    }, want);
  }
}

let wired = false;
/** When the tab comes back, refresh anything on screen whose timer missed a beat */
function wireVisibility() {
  if (wired || typeof document === "undefined") return;
  wired = true;
  const catchUp = () => {
    if (hidden()) return;
    const now = Date.now();
    for (const [key, e] of store) {
      if (e.timerMs > 0 && e.fetcher && now - e.updatedAt >= e.timerMs) {
        void fetchShared(key, e.fetcher).catch(() => undefined);
      }
    }
  };
  document.addEventListener("visibilitychange", catchUp);
  window.addEventListener("focus", catchUp);
}

function scheduleDrop(key: string, e: Entry) {
  setTimeout(() => {
    if (e.listeners.size === 0 && store.get(key) === e && !e.inFlight) store.delete(key);
  }, KEEP_UNUSED_MS);
}

export interface SharedOptions {
  /** Refresh every this many ms while shown (the fastest asker wins) */
  pollMs?: number;
  /** Reuse a cached copy younger than this when the part first shows. Default 10s */
  maxAgeMs?: number;
  /** Set false to hold off loading (e.g. until signed in) */
  enabled?: boolean;
}

const EMPTY: SharedState<never> = { data: undefined, error: null, loading: true, updatedAt: 0 };

/**
 * Data shared by key. Pass `null` as the key to load nothing.
 * Returns the cached answer at once when there is one, and a `reload`.
 */
export function useShared<T>(
  key: string | null,
  fetcher: Fetcher<T>,
  { pollMs = 0, maxAgeMs = 10_000, enabled = true }: SharedOptions = {},
): SharedState<T> & { reload: () => Promise<T | undefined> } {
  const live = enabled && key !== null;
  const fetcherRef = React.useRef(fetcher);
  fetcherRef.current = fetcher;
  // A stable fetcher per key that always calls the newest one passed in
  const stableFetcher = React.useMemo<Fetcher<T>>(() => () => fetcherRef.current(), []);

  const subscribe = React.useCallback(
    (onChange: () => void) => {
      if (!live || key === null) return () => undefined;
      const e = entry(key);
      e.listeners.add(onChange);
      return () => {
        e.listeners.delete(onChange);
        if (e.listeners.size === 0) scheduleDrop(key, e);
      };
    },
    [key, live],
  );
  const getSnapshot = React.useCallback(
    () => (live && key !== null ? (entry(key).snapshot as SharedState<T>) : (EMPTY as SharedState<T>)),
    [key, live],
  );
  const state = React.useSyncExternalStore(subscribe, getSnapshot, () => EMPTY as SharedState<T>);

  React.useEffect(() => {
    if (!live || key === null) return;
    wireVisibility();
    void fetchShared(key, stableFetcher, maxAgeMs).catch(() => undefined);
    if (pollMs <= 0) return;
    const e = entry(key);
    const id = Symbol(key);
    e.polls.set(id, pollMs);
    retime(key, e);
    return () => {
      e.polls.delete(id);
      retime(key, e);
    };
  }, [key, live, pollMs, maxAgeMs, stableFetcher]);

  const reload = React.useCallback(async () => {
    if (!live || key === null) return undefined;
    try {
      return await fetchShared(key, stableFetcher);
    } catch {
      return undefined;
    }
  }, [key, live, stableFetcher]);

  return { ...state, reload };
}

/** Keys used in more than one place, so every caller spells them the same */
export const SHARED_KEYS = {
  publicLives: "live:public",
  notifications: "me:notifications",
  passState: "host:pass-state",
  collab: "host:collab",
  stripeStatus: "host:stripe-status",
  priorityTiers: "host:priority-tiers",
  schedule: "host:schedule",
  skipSale: "host:skip-sale",
  liveEarnings: (sessionId: string) => `host:live-earnings:${sessionId}`,
  played: (hostname: string) => `station:played:${hostname}`,
  picks: (sessionId: string) => `live:picks:${sessionId}`,
} as const;
