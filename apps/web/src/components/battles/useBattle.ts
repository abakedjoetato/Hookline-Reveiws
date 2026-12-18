"use client";

import * as React from "react";
import type { BattleState, BattleView, HostBattleState } from "@platform/types";
import { api } from "@/lib/api";
import { BATTLE_EVENT } from "@/hooks/useLiveSocket";

/**
 * Keeps a live's song battle up to date: refreshes on the live socket's
 * battle events, every couple of seconds while voting is open, and slower
 * otherwise (the socket isn't always available, so polling is the backstop).
 */
function useBattleData<T extends BattleState>(sessionId: string | null, load: (id: string) => Promise<T>) {
  const [data, setData] = React.useState<T | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const refresh = React.useCallback(async () => {
    if (!sessionId) return;
    try {
      setData(await load(sessionId));
      setError(null);
    } catch (err: any) {
      setError(err?.message || "Couldn't load the battle");
    }
  }, [sessionId, load]);

  React.useEffect(() => {
    if (!sessionId) {
      setData(null);
      return;
    }
    refresh();
    const onEvent = () => refresh();
    window.addEventListener(BATTLE_EVENT, onEvent);
    const onReturn = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onReturn);
    return () => {
      window.removeEventListener(BATTLE_EVENT, onEvent);
      document.removeEventListener("visibilitychange", onReturn);
    };
  }, [sessionId, refresh]);

  // Fast while a vote is open (counts and the close), slow otherwise
  const voting = data?.battle?.status === "VOTING";
  const active = Boolean(data?.enabled || data?.game?.status === "ACTIVE");
  React.useEffect(() => {
    if (!sessionId) return;
    const ms = voting ? 2_500 : active ? 6_000 : 20_000;
    const t = setInterval(refresh, ms);
    return () => clearInterval(t);
  }, [sessionId, voting, active, refresh]);

  return { data, error, refresh, setData };
}

const loadViewerState = (id: string) => api.battles.state(id);
const loadHostState = (id: string) => api.battles.hostState(id);

export function useBattle(sessionId: string | null) {
  return useBattleData<BattleState>(sessionId, loadViewerState);
}

export function useHostBattle(sessionId: string | null) {
  return useBattleData<HostBattleState>(sessionId, loadHostState);
}

/**
 * Seconds left in a battle's vote, ticking every 250ms. Uses the server's
 * clock from the last read so every device counts down together.
 */
export function useVoteCountdown(battle: BattleView | null): number | null {
  const endsAt = battle?.status === "VOTING" ? battle.votingEndsAt : null;
  const offset = React.useMemo(
    () => (battle ? new Date(battle.serverNow).getTime() - Date.now() : 0),
    // Re-measure the clock difference each time fresh data arrives
    [battle],
  );
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    if (!endsAt) return;
    const t = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(t);
  }, [endsAt]);
  if (!endsAt) return null;
  return Math.max(0, Math.ceil((new Date(endsAt).getTime() - (now + offset)) / 1000));
}

export function formatSeconds(total: number): string {
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m > 0 ? `${m}:${String(s).padStart(2, "0")}` : `${s}s`;
}
