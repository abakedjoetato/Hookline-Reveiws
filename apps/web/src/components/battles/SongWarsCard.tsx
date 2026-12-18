"use client";

import * as React from "react";
import Link from "next/link";
import { Crown, Send, Swords, Timer, Trophy } from "lucide-react";
import type { BattleSideName, BattleSideView, BattleState, BattleView } from "@platform/types";
import { BATTLE_MODE_LABELS } from "@platform/validation";
import { api } from "@/lib/api";
import { useAuth } from "@/providers/AuthProvider";
import { formatSeconds, useBattle, useVoteCountdown } from "./useBattle";

/** The picture that stands for Song Wars: the host's own, the site default, or a built-in design */
export function SongWarsArt({ imageUrl, className = "" }: { imageUrl: string | null; className?: string }) {
  const [broken, setBroken] = React.useState(false);
  React.useEffect(() => setBroken(false), [imageUrl]);
  if (imageUrl && !broken) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img src={imageUrl} alt="Song Wars" className={`object-cover ${className}`} onError={() => setBroken(true)} />
    );
  }
  return (
    <div
      role="img"
      aria-label="Song Wars"
      className={`relative flex items-center justify-center overflow-hidden bg-[radial-gradient(80%_120%_at_0%_0%,var(--color-violet-500)_0%,transparent_60%),radial-gradient(80%_120%_at_100%_100%,var(--color-brand-live)_0%,transparent_60%)] bg-zinc-950 ${className}`}
    >
      <span className="flex items-center gap-2 font-display text-2xl sm:text-3xl font-black uppercase tracking-[0.12em] text-white drop-shadow">
        <Swords className="h-7 w-7" /> Song Wars
      </span>
    </div>
  );
}

/** Small "Song Wars" chip for the station's banner while it's on */
export function SongWarsChip() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-300/50 bg-violet-500/30 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-white backdrop-blur glow-sm">
      <Swords className="h-3.5 w-3.5" /> Song Wars on
    </span>
  );
}

function artworkFor(slug: string, side: BattleSideView): string | null {
  return side.artworkKey ? `/api/v1/overlay/${slug}/artwork/${side.entryId}` : null;
}

function SideArt({ url }: { url: string | null }) {
  const [broken, setBroken] = React.useState(false);
  if (!url || broken) {
    return (
      <div className="aspect-square w-full rounded-xl bg-gradient-to-br from-violet-500/40 to-zinc-900 flex items-center justify-center text-violet-200">
        <Swords className="h-8 w-8 opacity-60" />
      </div>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt="" className="aspect-square w-full rounded-xl object-cover" onError={() => setBroken(true)} />
  );
}

function Side({
  slug,
  side,
  label,
  winner,
  loser,
  mine,
  canVote,
  busy,
  onVote,
}: {
  slug: string;
  side: BattleSideView;
  label: BattleSideName;
  winner: boolean;
  loser: boolean;
  mine: boolean;
  canVote: boolean;
  busy: boolean;
  onVote: () => void;
}) {
  return (
    <div
      className={`relative flex min-w-0 flex-col gap-2 rounded-2xl border p-3 transition-colors ${
        winner
          ? "border-violet-300/70 bg-violet-500/15 glow-sm"
          : loser
            ? "border-zinc-800 bg-zinc-950/40 opacity-60"
            : mine
              ? "border-violet-400/60 bg-violet-500/10"
              : "border-zinc-800 bg-zinc-950/50"
      }`}
    >
      {side.isChampion && (
        <span className="absolute -top-2.5 left-3 inline-flex items-center gap-1 rounded-full bg-amber-400 px-2 py-0.5 text-[10px] font-black uppercase tracking-wider text-zinc-950">
          <Crown className="h-3 w-3" /> Champion{side.reign > 0 ? ` · ${side.reign} win${side.reign === 1 ? "" : "s"}` : ""}
        </span>
      )}
      <SideArt url={artworkFor(slug, side)} />
      <div className="min-w-0">
        <p className="truncate text-sm font-bold text-zinc-50" title={side.songName}>{side.songName}</p>
        <p className="truncate text-xs text-zinc-400" title={side.artistName}>{side.artistName}</p>
      </div>
      {side.percent !== null && (
        <div className="space-y-1">
          <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
            <div className="h-full rounded-full bg-violet-500 transition-[width] duration-500" style={{ width: `${side.percent}%` }} />
          </div>
          <p className="text-[11px] font-mono text-zinc-400">
            {side.percent}% · {side.votes} vote{side.votes === 1 ? "" : "s"}
          </p>
        </div>
      )}
      {winner && (
        <p className="inline-flex items-center gap-1 text-xs font-bold text-violet-200">
          <Trophy className="h-3.5 w-3.5" /> Winner
        </p>
      )}
      {canVote && (
        <button
          type="button"
          onClick={onVote}
          disabled={busy}
          className={`mt-auto h-11 rounded-xl text-sm font-bold transition-colors disabled:opacity-60 ${
            mine ? "bg-violet-500 text-white" : "border border-violet-400/50 bg-violet-500/10 text-violet-100 hover:bg-violet-500/25"
          }`}
          aria-pressed={mine}
        >
          {mine ? "Your vote" : `Vote ${label}`}
        </button>
      )}
    </div>
  );
}

function BattleBoard({
  sessionId,
  slug,
  battle,
  live,
  viewerId,
  allowSelfVote,
  onVoted,
}: {
  sessionId: string;
  slug: string;
  battle: BattleView;
  live: boolean;
  viewerId: string | null;
  allowSelfVote: boolean;
  onVoted: (b: BattleView) => void;
}) {
  const seconds = useVoteCountdown(battle);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const voting = live && battle.status === "VOTING" && (seconds === null || seconds > 0);
  const decided = battle.status === "DECIDED";

  const vote = async (side: BattleSideName) => {
    setBusy(true);
    setError(null);
    // Show the pick straight away; the next refresh brings the real counts
    onVoted({ ...battle, myVote: side });
    try {
      await api.battles.vote(sessionId, battle.id, side);
    } catch (err: any) {
      setError(err?.message || "Your vote didn't go through. Try again.");
      onVoted(battle);
    } finally {
      setBusy(false);
    }
  };

  const ownSide = (s: BattleSideView) => !allowSelfVote && viewerId !== null && s.submitterUserId === viewerId;
  const status =
    battle.status === "READY"
      ? "Voting opens when the host starts it"
      : battle.status === "TIED"
        ? "It's a tie. The host is picking the winner."
        : battle.status === "CANCELLED"
          ? "This battle was called off"
          : voting
            ? battle.revotes > 0
              ? "Tie! Vote again"
              : "Vote for your favorite"
            : battle.status === "VOTING"
              ? "Counting the votes"
              : null;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-sm font-semibold text-zinc-200">{status ?? (decided ? "Result" : "")}</p>
        {voting && seconds !== null && (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-live/90 px-2.5 py-1 font-mono text-xs font-bold text-white">
            <Timer className="h-3.5 w-3.5" /> {formatSeconds(seconds)}
          </span>
        )}
      </div>
      <div className="relative grid grid-cols-2 gap-3">
        {(["A", "B"] as const).map((label) => {
          const side = label === "A" ? battle.sideA : battle.sideB;
          return (
            <Side
              key={label}
              slug={slug}
              side={side}
              label={label}
              winner={decided && battle.winnerSide === label}
              loser={decided && battle.winnerSide !== null && battle.winnerSide !== label}
              mine={battle.myVote === label}
              canVote={voting && Boolean(viewerId) && !ownSide(side)}
              busy={busy}
              onVote={() => vote(label)}
            />
          );
        })}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-[30%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-violet-300/60 bg-zinc-950 px-2.5 py-1 font-display text-xs font-black text-violet-100 glow-sm"
        >
          VS
        </span>
      </div>
      {voting && !viewerId && (
        <p className="text-xs text-zinc-400">
          <Link href={`/login?redirect=/${slug}`} className="text-violet-400 hover:underline">
            Sign in
          </Link>{" "}
          to vote. It&apos;s one vote per account, and you can change it until time runs out.
        </p>
      )}
      {voting && viewerId && (ownSide(battle.sideA) || ownSide(battle.sideB)) && (
        <p className="text-xs text-zinc-500">You can&apos;t vote in a battle with your own song in it.</p>
      )}
      {decided && battle.pointsAwarded > 0 && battle.winnerSide && (
        <p className="text-xs text-zinc-400">
          +{battle.pointsAwarded} point{battle.pointsAwarded === 1 ? "" : "s"} to{" "}
          {(battle.winnerSide === "A" ? battle.sideA : battle.sideB).artistName}
        </p>
      )}
      {error && <p role="alert" className="text-xs text-rose-300">{error}</p>}
    </div>
  );
}

/**
 * Song Wars on a station page: the picture, the battle in play with voting,
 * the scoreboard or bracket, and a nudge to get a song into the next battle.
 */
export function SongWarsCard({
  sessionId,
  slug,
  submissionsOpen,
  onSubmit,
  onState,
}: {
  sessionId: string;
  slug: string;
  submissionsOpen: boolean;
  onSubmit: () => void;
  /** Tells the page whether Song Wars is on (for the banner chip) */
  onState?: (state: BattleState | null) => void;
}) {
  const { user } = useAuth();
  const { data, setData } = useBattle(sessionId);

  React.useEffect(() => {
    onState?.(data);
  }, [data, onState]);

  if (!data || (!data.enabled && data.game?.status !== "ACTIVE")) return null;

  const game = data.game;
  const settings = game?.settings;
  const mode = settings ? BATTLE_MODE_LABELS[settings.mode] : null;
  const showing = data.battle ?? data.lastBattle;
  const activeGame = game?.status === "ACTIVE";
  const finished = game?.status === "FINISHED";
  const target = settings?.pointsEnabled && settings.pointsToWin > 0 ? settings.pointsToWin : null;

  const updateBattle = (b: BattleView) =>
    setData((prev) => {
      if (!prev) return prev;
      if (prev.battle?.id === b.id) return { ...prev, battle: b };
      if (prev.lastBattle?.id === b.id) return { ...prev, lastBattle: b };
      return prev;
    });

  return (
    <section aria-label="Song Wars" className="overflow-hidden rounded-3xl border border-violet-400/30 glass glow-sm">
      <div className="relative">
        <SongWarsArt imageUrl={data.imageUrl} className="h-28 sm:h-36 w-full" />
        <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-zinc-950/90 via-zinc-950/20 to-transparent" />
        <div className="absolute bottom-3 left-4 right-4 flex items-end justify-between gap-2 flex-wrap">
          <div>
            <p className="text-[11px] font-black uppercase tracking-[0.2em] text-violet-200">Song Wars is on</p>
            {mode && (
              <p className="text-sm font-semibold text-white">
                {mode.name}
                {target ? ` · first to ${target} point${target === 1 ? "" : "s"}` : ""}
              </p>
            )}
          </div>
          {activeGame && game.mode === "KING_OF_THE_HILL" && game.championName && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/90 px-2.5 py-1 text-[11px] font-black text-zinc-950">
              <Crown className="h-3.5 w-3.5" /> {game.championName}
            </span>
          )}
        </div>
      </div>

      <div className="space-y-5 p-4 sm:p-5">
        {finished && game.winnerName && (
          <div className="flex items-center gap-3 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-3">
            <Trophy className="h-6 w-6 shrink-0 text-amber-300" />
            <div>
              <p className="text-sm font-bold text-amber-100">{game.winnerName} wins Song Wars!</p>
              <p className="text-xs text-amber-200/80">
                {game.battlesPlayed} battle{game.battlesPlayed === 1 ? "" : "s"} played
              </p>
            </div>
          </div>
        )}

        {showing ? (
          <BattleBoard
            sessionId={sessionId}
            slug={slug}
            battle={showing}
            live={showing === data.battle}
            viewerId={user?.id ?? null}
            allowSelfVote={Boolean(settings?.allowSelfVote)}
            onVoted={updateBattle}
          />
        ) : (
          <p className="text-sm text-zinc-300">
            {activeGame ? "The host is setting up the first battle." : "The host will start a game soon. Songs at the front of the line battle first."}
          </p>
        )}

        {game && game.scoreboard.length > 0 && settings?.pointsEnabled && (
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-zinc-400">Scoreboard</p>
            <ol className="space-y-1.5">
              {game.scoreboard.slice(0, 5).map((s, i) => (
                <li key={s.userId} className="flex items-center gap-3 text-sm">
                  <span className="w-5 text-right font-mono text-xs text-zinc-500">{i + 1}</span>
                  <span className="min-w-0 flex-1 truncate text-zinc-100">{s.name}</span>
                  <span className="font-mono text-xs text-violet-200">
                    {s.points}
                    {target ? ` / ${target}` : ""} pts
                  </span>
                </li>
              ))}
            </ol>
          </div>
        )}

        {game?.bracket && (
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-zinc-400">Bracket</p>
            <div className="flex gap-3 overflow-x-auto pb-1">
              {game.bracket.map((round, r) => (
                <div key={r} className="min-w-[9.5rem] space-y-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-zinc-500">
                    {r === game.bracket!.length - 1 ? "Final" : r === game.bracket!.length - 2 ? "Semifinal" : `Round ${r + 1}`}
                  </p>
                  {round.map((m) => (
                    <div key={`${m.round}-${m.slot}`} className="rounded-lg border border-zinc-800 bg-zinc-950/60 text-xs">
                      {(["A", "B"] as const).map((label) => {
                        const s = label === "A" ? m.sideA : m.sideB;
                        const won = m.winnerSide === label;
                        return (
                          <p
                            key={label}
                            className={`truncate px-2 py-1 ${won ? "font-bold text-violet-100" : m.winnerSide ? "text-zinc-600" : "text-zinc-300"}`}
                            title={s ? `${s.name} · ${s.songName}` : undefined}
                          >
                            {s ? s.name : "To be decided"}
                          </p>
                        );
                      })}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}

        {data.upNext.length > 0 && (
          <div className="space-y-1.5">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-zinc-400">Up next to battle</p>
            <ul className="space-y-1">
              {data.upNext.map((u, i) => (
                <li key={i} className="truncate text-sm text-zinc-300">
                  <span className="text-zinc-100">{u.songName}</span> <span className="text-zinc-500">by {u.artistName}</span>
                </li>
              ))}
            </ul>
          </div>
        )}

        {activeGame && game.mode === "KING_OF_THE_HILL" && settings?.championSong === "NEW_SONG" && user && game.championUserId === user.id && (
          <p className="rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-xs text-amber-100">
            You hold the crown. Send a new song to defend it in the next battle.
          </p>
        )}

        {(activeGame || data.enabled) && submissionsOpen && game?.mode !== "TOURNAMENT" && (
          <div className="flex items-center justify-between gap-3 flex-wrap rounded-2xl border border-zinc-800 bg-zinc-950/40 p-3">
            <p className="text-xs text-zinc-400 max-w-xs">
              Songs at the front of the line battle next. Skip the line to get into the next battle sooner.
            </p>
            <button
              type="button"
              onClick={onSubmit}
              className="inline-flex h-10 items-center gap-2 rounded-xl bg-violet-500 px-4 text-sm font-bold text-white hover:bg-violet-400"
            >
              <Send className="h-4 w-4" /> Send a song
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
