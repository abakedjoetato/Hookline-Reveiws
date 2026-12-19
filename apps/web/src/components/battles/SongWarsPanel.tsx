"use client";

import * as React from "react";
import { Crown, Loader2, Play, Swords, Timer, Trophy, X } from "lucide-react";
import type { BattleSettings, BattleSideName, BattleView, HostBattleState } from "@platform/types";
import { BATTLE_MODE_LABELS, BATTLE_VOTE_SECONDS_MAX, BATTLE_VOTE_SECONDS_MIN } from "@platform/validation";
import { api } from "@/lib/api";
import { ImageUpload, imageUrlForKey, pictureTarget } from "@/components/ImageUpload";
import { Toggle } from "@/components/host-console/StationSettingsDrawer";
import { useTheme } from "@/providers/ThemeProvider";
import { SongWarsArt } from "./SongWarsCard";
import { formatSeconds, useHostBattle, useVoteCountdown } from "./useBattle";
import { useConfirm } from "@/providers/ConfirmProvider";

const VOTE_TIMES = [15, 30, 45, 60, 90, 120, 180, 300];

const TIE_LABELS: Record<BattleSettings["tieRule"], string> = {
  HOST_PICKS: "I pick the winner",
  REVOTE: "Vote again (half the time, once)",
  CHAMPION_KEEPS: "The champion keeps the crown (else I pick)",
};

const ENTRY_STATUS: Record<string, string> = {
  PLAYING: "Playing now",
  NEXT: "Waiting",
  QUEUED: "Waiting",
  MOVED_TO_HISTORY: "Played",
  COMPLETED: "Played",
  SKIPPED: "Skipped",
  REMOVED: "Removed",
};

type Notify = (text: string, tone?: "info" | "error") => void;

const selectClass =
  "w-full h-10 rounded-xl border border-zinc-800 bg-zinc-900 px-3 text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-violet-500/50";

function NumberField({
  label,
  hint,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex items-start justify-between gap-4">
      <span>
        <span className="block text-sm font-medium text-zinc-100">{label}</span>
        {hint && <span className="block text-xs text-zinc-400">{hint}</span>}
      </span>
      <input
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        value={value}
        onChange={(e) => {
          const n = Math.round(Number(e.target.value));
          if (Number.isFinite(n)) onChange(Math.min(max, Math.max(min, n)));
        }}
        className="h-10 w-24 shrink-0 rounded-xl border border-zinc-800 bg-zinc-900 px-3 text-right text-sm text-zinc-100 focus:outline-none focus:ring-2 focus:ring-violet-500/50"
      />
    </label>
  );
}

/** The host's Song Wars rules: mode, timer, points, ties, losers and the picture */
function RulesForm({
  initial,
  defaultImageUrl,
  onSaved,
  notify,
}: {
  initial: BattleSettings;
  defaultImageUrl: string | null;
  onSaved: (s: BattleSettings) => void;
  notify: Notify;
}) {
  const [s, setS] = React.useState<BattleSettings>(initial);
  const [saving, setSaving] = React.useState(false);
  React.useEffect(() => setS(initial), [initial]);
  const set = <K extends keyof BattleSettings>(key: K, value: BattleSettings[K]) => setS((prev) => ({ ...prev, [key]: value }));
  const dirty = JSON.stringify(s) !== JSON.stringify(initial);

  const save = async () => {
    setSaving(true);
    try {
      const { enabled: _enabled, ...rules } = s;
      const saved = await api.battles.saveSettings(rules);
      onSaved(saved);
      notify("Song Wars rules saved. They apply to the next game you start.");
    } catch (err: any) {
      notify(err?.message || "Couldn't save the Song Wars rules", "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <fieldset className="space-y-2">
        <legend className="mb-2 text-xs font-bold uppercase tracking-[0.18em] text-zinc-400">Game mode</legend>
        {(Object.keys(BATTLE_MODE_LABELS) as BattleSettings["mode"][]).map((m) => (
          <label
            key={m}
            className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 ${
              s.mode === m ? "border-violet-400/60 bg-violet-500/10" : "border-zinc-800 hover:bg-zinc-900"
            }`}
          >
            <input type="radio" name="song-wars-mode" checked={s.mode === m} onChange={() => set("mode", m)} className="mt-1 accent-violet-500" />
            <span>
              <span className="block text-sm font-semibold text-zinc-100">{BATTLE_MODE_LABELS[m].name}</span>
              <span className="block text-xs text-zinc-400">{BATTLE_MODE_LABELS[m].description}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <section className="space-y-4">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-zinc-400">Voting</p>
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium text-zinc-100">Time to vote</span>
          <select
            value={s.voteSeconds}
            onChange={(e) => set("voteSeconds", Number(e.target.value))}
            className={selectClass}
          >
            {[...new Set([...VOTE_TIMES, s.voteSeconds])]
              .filter((n) => n >= BATTLE_VOTE_SECONDS_MIN && n <= BATTLE_VOTE_SECONDS_MAX)
              .sort((a, b) => a - b)
              .map((n) => (
                <option key={n} value={n}>
                  {n < 60 ? `${n} seconds` : `${n / 60} minute${n === 60 ? "" : "s"}`.replace(".5 minutes", "½ minutes")}
                </option>
              ))}
          </select>
          <span className="block text-xs text-zinc-400">The timer starts when you open voting.</span>
        </label>
        <Toggle
          checked={s.showLiveCounts}
          onChange={(v) => set("showLiveCounts", v)}
          label="Show votes while voting is open"
          hint="Off keeps the count hidden until time runs out."
        />
        <Toggle
          checked={s.allowSelfVote}
          onChange={(v) => set("allowSelfVote", v)}
          label="Artists can vote for their own song"
        />
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium text-zinc-100">When it's a tie</span>
          <select value={s.tieRule} onChange={(e) => set("tieRule", e.target.value as BattleSettings["tieRule"])} className={selectClass}>
            {(Object.keys(TIE_LABELS) as BattleSettings["tieRule"][]).map((k) => (
              <option key={k} value={k}>
                {TIE_LABELS[k]}
              </option>
            ))}
          </select>
        </label>
      </section>

      <section className="space-y-4">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-zinc-400">Winners and losers</p>
        <label className="block space-y-1.5">
          <span className="block text-sm font-medium text-zinc-100">The losing song</span>
          <select
            value={s.loserOutcome}
            onChange={(e) => set("loserOutcome", e.target.value as BattleSettings["loserOutcome"])}
            className={selectClass}
          >
            <option value="OUT">Is out of this game</option>
            <option value="BACK_OF_LINE">Goes to the back of the line for another try</option>
          </select>
        </label>
        {s.mode === "KING_OF_THE_HILL" && (
          <>
            <label className="block space-y-1.5">
              <span className="block text-sm font-medium text-zinc-100">The champion defends with</span>
              <select
                value={s.championSong}
                onChange={(e) => set("championSong", e.target.value as BattleSettings["championSong"])}
                className={selectClass}
              >
                <option value="SAME_SONG">The same song</option>
                <option value="NEW_SONG">A new song they send in</option>
              </select>
            </label>
            <NumberField
              label="Champion retires after"
              hint="Wins in a row, then they leave undefeated. 0 means no limit."
              value={s.maxReign}
              min={0}
              max={100}
              onChange={(v) => set("maxReign", v)}
            />
          </>
        )}
        {s.mode === "TOURNAMENT" && (
          <label className="block space-y-1.5">
            <span className="block text-sm font-medium text-zinc-100">Bracket size</span>
            <select
              value={s.bracketSize}
              onChange={(e) => set("bracketSize", Number(e.target.value) as BattleSettings["bracketSize"])}
              className={selectClass}
            >
              {[4, 8, 16].map((n) => (
                <option key={n} value={n}>
                  {n} songs from the front of the line
                </option>
              ))}
            </select>
          </label>
        )}
      </section>

      <section className="space-y-4">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-zinc-400">Points</p>
        <Toggle
          checked={s.pointsEnabled}
          onChange={(v) => set("pointsEnabled", v)}
          label="Wins earn points"
          hint="Points go to the artist, so the same artist can build a lead over several songs."
        />
        {s.pointsEnabled && (
          <>
            <NumberField label="Points per win" value={s.pointsPerWin} min={1} max={100} onChange={(v) => set("pointsPerWin", v)} />
            <NumberField
              label="Points to win the game"
              hint="0 means play until you end the game; the leader wins."
              value={s.pointsToWin}
              min={0}
              max={1000}
              onChange={(v) => set("pointsToWin", v)}
            />
          </>
        )}
      </section>

      <section className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-[0.18em] text-zinc-400">Song Wars picture</p>
        <p className="text-xs text-zinc-400">
          Shown on your station while Song Wars is on. Wide images work best.
          {defaultImageUrl ? " With no picture, the site's default shows." : " With no picture, a built-in design shows."}
        </p>
        <ImageUpload
          value={imageUrlForKey(s.imageKey)}
          label="Song Wars picture"
          getTarget={pictureTarget(api, "song-wars", "key")}
          onChange={(key) => set("imageKey", key)}
        />
        {!s.imageKey && (
          <div className="overflow-hidden rounded-xl border border-zinc-800">
            <SongWarsArt imageUrl={defaultImageUrl} className="h-24 w-full" />
          </div>
        )}
      </section>

      <div className="sticky bottom-0 -mx-5 border-t border-zinc-800 bg-zinc-950/95 px-5 py-3 backdrop-blur">
        <button
          type="button"
          onClick={save}
          disabled={saving || !dirty}
          className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 text-sm font-bold text-white hover:bg-violet-500 disabled:opacity-50"
        >
          {saving && <Loader2 className="h-4 w-4 animate-spin" />}
          {dirty ? "Save rules" : "Rules saved"}
        </button>
      </div>
    </div>
  );
}

function SideControl({
  label,
  battle,
  state,
  busy,
  onPlay,
  onSwap,
  onPick,
}: {
  label: BattleSideName;
  battle: BattleView;
  state: HostBattleState;
  busy: boolean;
  onPlay: () => void;
  onSwap: (entryId: string | undefined) => void;
  onPick: (() => void) | null;
}) {
  const side = label === "A" ? battle.sideA : battle.sideB;
  const status = state.sideStatus[label];
  const decided = battle.status === "DECIDED";
  const canSwap = battle.status === "READY" && state.game?.mode !== "TOURNAMENT";
  const others = state.candidates.filter((c) => c.entryId !== battle.sideA.entryId && c.entryId !== battle.sideB.entryId);
  return (
    <div
      className={`flex min-w-0 flex-col gap-2 rounded-xl border p-3 ${
        decided && battle.winnerSide === label ? "border-violet-400/60 bg-violet-500/10" : "border-zinc-800 bg-zinc-900/60"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-display text-xs font-black text-violet-200">{label}</span>
        {side.isChampion && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-1.5 py-0.5 text-[11px] font-black text-zinc-950">
            <Crown className="h-3 w-3" /> {side.reign}
          </span>
        )}
      </div>
      <div className="min-w-0">
        <p className="truncate text-sm font-bold text-zinc-50" title={side.songName}>{side.songName}</p>
        <p className="truncate text-xs text-zinc-400">{side.artistName}</p>
        {status && <p className="text-[11px] text-zinc-400">{ENTRY_STATUS[status] ?? status}</p>}
      </div>
      {side.votes !== null && (
        <p className="font-mono text-xs text-zinc-300">
          {side.votes} vote{side.votes === 1 ? "" : "s"} · {side.percent}%
        </p>
      )}
      {!decided && battle.status !== "CANCELLED" && (
        <button
          type="button"
          onClick={onPlay}
          disabled={busy || status === "PLAYING"}
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border border-zinc-700 text-xs font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
        >
          <Play className="h-3.5 w-3.5" /> {status === "PLAYING" ? "Playing" : "Play"}
        </button>
      )}
      {canSwap && (
        <select
          aria-label={`Swap song ${label}`}
          value=""
          disabled={busy}
          onChange={(e) => onSwap(e.target.value === "__next" ? undefined : e.target.value)}
          className="h-9 rounded-lg border border-zinc-800 bg-zinc-950 px-2 text-xs text-zinc-300"
        >
          <option value="">Swap this song…</option>
          <option value="__next">Next song in line</option>
          {others.map((c) => (
            <option key={c.entryId} value={c.entryId}>
              {c.songName} · {c.artistName}
            </option>
          ))}
        </select>
      )}
      {onPick && (
        <button
          type="button"
          onClick={onPick}
          disabled={busy}
          className="inline-flex h-9 items-center justify-center gap-1.5 rounded-lg bg-violet-600 text-xs font-bold text-white hover:bg-violet-500 disabled:opacity-50"
        >
          <Trophy className="h-3.5 w-3.5" /> {label} wins
        </button>
      )}
    </div>
  );
}

/** Running the game: start, set up battles, play the songs, open and close voting */
function PlayControls({
  sessionId,
  revision,
  state,
  refresh,
  onQueueChanged,
  notify,
}: {
  sessionId: string;
  revision: number | undefined;
  state: HostBattleState;
  refresh: () => Promise<void>;
  onQueueChanged: () => void;
  notify: Notify;
}) {
  const ask = useConfirm();
  const [busy, setBusy] = React.useState<string | null>(null);
  const [needsVacate, setNeedsVacate] = React.useState(false);
  const battle = state.battle;
  const game = state.game;
  const seconds = useVoteCountdown(battle);

  const run = async (key: string, fn: () => Promise<unknown>, fail: string, done?: string) => {
    setBusy(key);
    try {
      await fn();
      if (done) notify(done);
      return true;
    } catch (err: any) {
      notify(err?.message || fail, "error");
      return false;
    } finally {
      setBusy(null);
      await refresh();
    }
  };

  const setupNext = async (vacateChampion = false) => {
    setBusy("next");
    try {
      await api.battles.setupNext(sessionId, { vacateChampion });
      setNeedsVacate(false);
    } catch (err: any) {
      const msg: string = err?.message || "Couldn't set up the next battle";
      if (/crown/i.test(msg)) setNeedsVacate(true);
      notify(msg, "error");
    } finally {
      setBusy(null);
      await refresh();
    }
  };

  if (!state.settings.enabled && game?.status !== "ACTIVE") {
    return <p className="text-sm text-zinc-400">Turn Song Wars on above to start a game.</p>;
  }

  const activeGame = game?.status === "ACTIVE";
  const modeName = BATTLE_MODE_LABELS[(activeGame ? game.mode : state.settings.mode) as BattleSettings["mode"]].name;
  const target = game?.settings.pointsEnabled && game.settings.pointsToWin > 0 ? game.settings.pointsToWin : null;

  return (
    <div className="space-y-5">
      {game?.status === "FINISHED" && game.winnerName && (
        <div className="flex items-center gap-3 rounded-xl border border-amber-400/40 bg-amber-400/10 p-3">
          <Trophy className="h-5 w-5 text-amber-300" />
          <p className="text-sm font-semibold text-amber-100">{game.winnerName} won the last game.</p>
        </div>
      )}

      {!activeGame ? (
        <div className="space-y-2">
          <button
            type="button"
            onClick={() => run("start", () => api.battles.startGame(sessionId), "Couldn't start the game", "Song Wars game started")}
            disabled={busy !== null}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 text-sm font-bold text-white hover:bg-violet-500 disabled:opacity-50"
          >
            {busy === "start" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Swords className="h-4 w-4" />}
            Start a {modeName.toLowerCase()} game
          </button>
          <p className="text-xs text-zinc-400">Battles use songs from the front of your line.</p>
        </div>
      ) : (
        <>
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="text-sm font-semibold text-zinc-100">
              {modeName}
              {target ? ` · first to ${target}` : ""} · {game.battlesPlayed} played
            </p>
            <button
              type="button"
              onClick={async () => {
                if (
                  await ask({
                    title: "End this Song Wars game?",
                    body: "The artist with the most points wins.",
                    confirmLabel: "End game",
                    danger: true,
                  })
                ) {
                  run("end", () => api.battles.endGame(sessionId), "Couldn't end the game", "Song Wars game ended");
                }
              }}
              disabled={busy !== null}
              className="h-8 rounded-lg border border-zinc-700 px-3 text-xs font-semibold text-zinc-300 hover:bg-zinc-800 disabled:opacity-50"
            >
              End game
            </button>
          </div>

          {battle ? (
            <div className="space-y-3 rounded-2xl border border-zinc-800 bg-zinc-950/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold uppercase tracking-[0.18em] text-zinc-400">
                  Battle {battle.round}
                  {battle.bracketRound !== null ? ` · round ${battle.bracketRound + 1}` : ""}
                </p>
                {battle.status === "VOTING" && seconds !== null && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-live/90 px-2 py-0.5 font-mono text-xs font-bold text-white">
                    <Timer className="h-3.5 w-3.5" /> {formatSeconds(seconds)}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-2">
                {(["A", "B"] as const).map((label) => (
                  <SideControl
                    key={label}
                    label={label}
                    battle={battle}
                    state={state}
                    busy={busy !== null}
                    onPlay={() => {
                      const entryId = label === "A" ? battle.sideA.entryId : battle.sideB.entryId;
                      run(`play:${label}`, () => api.liveSessions.loadQueueEntry(sessionId, entryId, revision), "Couldn't load that song").then(onQueueChanged);
                    }}
                    onSwap={(entryId) => run(`swap:${label}`, () => api.battles.swap(sessionId, battle.id, label, entryId), "Couldn't swap the song")}
                    onPick={
                      battle.status === "TIED"
                        ? () => run(`pick:${label}`, () => api.battles.pickWinner(sessionId, battle.id, label), "Couldn't pick the winner")
                        : null
                    }
                  />
                ))}
              </div>
              {battle.status === "READY" && (
                <button
                  type="button"
                  onClick={() => run("vote", () => api.battles.startVoting(sessionId, battle.id), "Couldn't start voting")}
                  disabled={busy !== null}
                  className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 text-sm font-bold text-white hover:bg-violet-500 disabled:opacity-50"
                >
                  <Timer className="h-4 w-4" /> Start voting ({formatSeconds(game.settings.voteSeconds)})
                </button>
              )}
              {battle.status === "VOTING" && (
                <button
                  type="button"
                  onClick={() => run("close", () => api.battles.closeVoting(sessionId, battle.id), "Couldn't close voting")}
                  disabled={busy !== null}
                  className="inline-flex h-10 w-full items-center justify-center rounded-xl border border-zinc-700 text-sm font-semibold text-zinc-200 hover:bg-zinc-800 disabled:opacity-50"
                >
                  Close voting now
                </button>
              )}
              {battle.status === "TIED" && <p className="text-xs text-zinc-400">It's a tie. Pick the winner above.</p>}
              {battle.status === "READY" && (
                <p className="text-xs text-zinc-400">Play both songs, then start voting. Viewers vote on your station page.</p>
              )}
              {battle.status !== "VOTING" && (
                <button
                  type="button"
                  onClick={() => run("cancel", () => api.battles.cancel(sessionId, battle.id), "Couldn't call off the battle")}
                  disabled={busy !== null}
                  className="text-xs font-semibold text-zinc-400 hover:text-zinc-300"
                >
                  Call off this battle
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2">
              {state.lastBattle?.winnerSide && (
                <p className="text-sm text-zinc-300">
                  Last winner:{" "}
                  <span className="font-semibold text-violet-200">
                    {(state.lastBattle.winnerSide === "A" ? state.lastBattle.sideA : state.lastBattle.sideB).songName}
                  </span>
                </p>
              )}
              <button
                type="button"
                onClick={() => setupNext(false)}
                disabled={busy !== null}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-violet-600 text-sm font-bold text-white hover:bg-violet-500 disabled:opacity-50"
              >
                {busy === "next" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Swords className="h-4 w-4" />}
                Set up the next battle
              </button>
              {needsVacate && (
                <button
                  type="button"
                  onClick={() => setupNext(true)}
                  disabled={busy !== null}
                  className="inline-flex h-10 w-full items-center justify-center rounded-xl border border-amber-500/50 text-sm font-semibold text-amber-200 hover:bg-amber-500/10 disabled:opacity-50"
                >
                  Let the crown go and start fresh
                </button>
              )}
              {state.upNext.length > 0 && (
                <p className="text-xs text-zinc-400">
                  Next up: {state.upNext.map((u) => u.songName).join(" vs ")}
                </p>
              )}
            </div>
          )}

          {game.settings.pointsEnabled && game.scoreboard.length > 0 && (
            <div className="space-y-1.5">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-zinc-400">Scoreboard</p>
              {game.scoreboard.slice(0, 5).map((s) => (
                <div key={s.userId} className="flex items-center justify-between text-sm">
                  <span className="truncate text-zinc-200">{s.name}</span>
                  <span className="font-mono text-xs text-violet-200">
                    {s.points}
                    {target ? ` / ${target}` : ""}
                  </span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

/**
 * The host's Song Wars sheet, opened from the console's bottom bar: the
 * on/off switch, running a game while live, and the rules.
 */
export function SongWarsPanel({
  open,
  onClose,
  sessionId,
  revision,
  onQueueChanged,
  notify,
}: {
  open: boolean;
  onClose: () => void;
  sessionId: string | null;
  revision: number | undefined;
  onQueueChanged: () => void;
  notify: Notify;
}) {
  const [tab, setTab] = React.useState<"play" | "rules">("play");
  const live = useHostBattle(open ? sessionId : null);
  const { songWarsImageUrl } = useTheme();
  // Off air there's no live to read, so the rules come straight from the settings
  const [offAir, setOffAir] = React.useState<BattleSettings | null>(null);
  const [toggling, setToggling] = React.useState(false);
  // Messages show inside the sheet too, since it covers the console's own notices
  const [message, setMessage] = React.useState<{ text: string; tone: "info" | "error" } | null>(null);
  const say: Notify = React.useCallback(
    (text: string, tone: "info" | "error" = "info") => {
      setMessage({ text, tone });
      notify(text, tone);
    },
    [notify],
  );
  React.useEffect(() => {
    if (!message) return;
    const t = setTimeout(() => setMessage(null), 5000);
    return () => clearTimeout(t);
  }, [message]);

  React.useEffect(() => {
    if (!open || sessionId) return;
    let cancelled = false;
    api.battles
      .getSettings()
      .then((settings) => !cancelled && setOffAir(settings))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [open, sessionId]);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const settings = live.data?.settings ?? offAir ?? null;
  const defaultImageUrl = live.data?.defaultImageUrl ?? songWarsImageUrl ?? null;

  const applySaved = (saved: BattleSettings) => {
    if (sessionId) live.refresh();
    else setOffAir(saved);
  };

  const toggle = async (on: boolean) => {
    setToggling(true);
    try {
      const saved = await api.battles.saveSettings({ enabled: on });
      applySaved(saved);
      say(on ? "Song Wars is on. Your station page shows it now." : "Song Wars is off.");
    } catch (err: any) {
      say(err?.message || "Couldn't switch Song Wars", "error");
    } finally {
      setToggling(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end" role="dialog" aria-modal="true" aria-label="Song Wars">
      <button type="button" aria-label="Close Song Wars" onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div className="relative flex h-full w-full max-w-xl flex-col border-l border-zinc-800 bg-zinc-950 shadow-2xl">
        <header className="flex items-center justify-between border-b border-zinc-800 px-5 py-4">
          <h2 className="flex items-center gap-2 font-display text-lg font-bold text-zinc-50">
            <Swords className="h-5 w-5 text-violet-400" /> Song Wars
          </h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100">
            <X className="h-5 w-5" />
          </button>
        </header>

        {message && (
          <p
            role={message.tone === "error" ? "alert" : "status"}
            className={`border-b px-5 py-2.5 text-sm ${
              message.tone === "error" ? "border-rose-500/30 bg-rose-500/10 text-rose-200" : "border-violet-500/30 bg-violet-500/10 text-violet-100"
            }`}
          >
            {message.text}
          </p>
        )}

        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-6">
          {!settings ? (
            <div className="flex justify-center py-10 text-zinc-400">
              <Loader2 className="h-5 w-5 animate-spin" />
            </div>
          ) : (
            <>
              <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-4">
                <Toggle
                  checked={settings.enabled}
                  onChange={(v) => !toggling && toggle(v)}
                  label="Song Wars"
                  hint="Songs in your line battle and viewers vote on your station page."
                />
              </div>

              <div role="tablist" aria-label="Song Wars" className="grid grid-cols-2 gap-1 rounded-xl border border-zinc-800 bg-zinc-900/60 p-1">
                {(["play", "rules"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={tab === t}
                    onClick={() => setTab(t)}
                    className={`h-9 rounded-lg text-sm font-semibold ${tab === t ? "bg-violet-600 text-white" : "text-zinc-400 hover:text-zinc-100"}`}
                  >
                    {t === "play" ? "Run the game" : "Rules"}
                  </button>
                ))}
              </div>

              {tab === "play" ? (
                sessionId && live.data ? (
                  <PlayControls
                    sessionId={sessionId}
                    revision={revision}
                    state={live.data}
                    refresh={live.refresh}
                    onQueueChanged={onQueueChanged}
                    notify={say}
                  />
                ) : (
                  <p className="text-sm text-zinc-400">Go live to run Song Wars. You can set the rules now.</p>
                )
              ) : (
                <RulesForm initial={settings} defaultImageUrl={defaultImageUrl} onSaved={applySaved} notify={say} />
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
