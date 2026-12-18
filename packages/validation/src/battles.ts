import { z } from "zod";

/**
 * Song Wars (song battles): two songs from a live's queue go head to head and viewers
 * vote. The host turns battles on, picks a game mode and the rules below,
 * starts voting with a time limit, and the rules decide what happens to the
 * winner and the loser.
 *
 * Everything here is plain logic shared by the API and the site, so it can
 * be tested without a database.
 */

export const BATTLE_MODES = ["KING_OF_THE_HILL", "HEAD_TO_HEAD", "TOURNAMENT"] as const;
export type BattleModeName = (typeof BATTLE_MODES)[number];

export const BATTLE_TIE_RULES = ["HOST_PICKS", "REVOTE", "CHAMPION_KEEPS"] as const;
export const BATTLE_LOSER_OUTCOMES = ["OUT", "BACK_OF_LINE"] as const;
export const BATTLE_CHAMPION_SONGS = ["SAME_SONG", "NEW_SONG"] as const;
export const BATTLE_BRACKET_SIZES = [4, 8, 16] as const;

export const BATTLE_VOTE_SECONDS_MIN = 10;
export const BATTLE_VOTE_SECONDS_MAX = 600;

export const battleSettingsSchema = z.object({
  /** Battles are switched on for this station (shows the battle tools and the viewers' battle card) */
  enabled: z.boolean(),
  mode: z.enum(BATTLE_MODES),
  /** How long voting stays open once the host starts it */
  voteSeconds: z.number().int().min(BATTLE_VOTE_SECONDS_MIN).max(BATTLE_VOTE_SECONDS_MAX),
  /** Viewers see the vote count while voting is open (otherwise only when it closes) */
  showLiveCounts: z.boolean(),
  /** What happens when the votes are level */
  tieRule: z.enum(BATTLE_TIE_RULES),
  /** What happens to the losing song */
  loserOutcome: z.enum(BATTLE_LOSER_OUTCOMES),
  /** Wins earn points toward an overall game winner */
  pointsEnabled: z.boolean(),
  pointsPerWin: z.number().int().min(1).max(100),
  /** Points that win the whole game (0 = no target, play until the host ends it) */
  pointsToWin: z.number().int().min(0).max(1000),
  /** King of the hill: the champion defends with the same song, or with a new song they send */
  championSong: z.enum(BATTLE_CHAMPION_SONGS),
  /** King of the hill: the champion retires undefeated after this many wins (0 = no limit) */
  maxReign: z.number().int().min(0).max(100),
  /** Tournament: how many songs from the front of the line fill the bracket */
  bracketSize: z.union([z.literal(4), z.literal(8), z.literal(16)]),
  /** Artists may vote for their own song */
  allowSelfVote: z.boolean(),
  /** The host's own Song Wars picture (an uploaded "song-wars" image key); null uses the site's default */
  imageKey: z.string().max(500).nullable(),
});

export type BattleSettingsInput = z.infer<typeof battleSettingsSchema>;

export const DEFAULT_BATTLE_SETTINGS: BattleSettingsInput = {
  enabled: false,
  mode: "KING_OF_THE_HILL",
  voteSeconds: 60,
  showLiveCounts: false,
  tieRule: "HOST_PICKS",
  loserOutcome: "OUT",
  pointsEnabled: true,
  pointsPerWin: 1,
  pointsToWin: 3,
  championSong: "SAME_SONG",
  maxReign: 0,
  bracketSize: 4,
  allowSelfVote: false,
  imageKey: null,
};

/** Partial update from the host's settings form */
export const battleSettingsUpdateSchema = battleSettingsSchema.partial();

/**
 * Reads saved settings, keeping every valid value and falling back to the
 * default for anything missing or broken (so a bad saved value never stops
 * a host's battles).
 */
export function parseBattleSettings(raw: unknown): BattleSettingsInput {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      value = null;
    }
  }
  const out: Record<string, unknown> = { ...DEFAULT_BATTLE_SETTINGS };
  if (value && typeof value === "object") {
    const shape = battleSettingsSchema.shape as Record<string, z.ZodTypeAny>;
    for (const [key, field] of Object.entries(shape)) {
      const candidate = (value as Record<string, unknown>)[key];
      if (candidate === undefined) continue;
      const parsed = field.safeParse(candidate);
      if (parsed.success) out[key] = parsed.data;
    }
  }
  return out as BattleSettingsInput;
}

export const battleVoteSchema = z.object({ side: z.enum(["A", "B"]) });
export const battlePickWinnerSchema = z.object({ side: z.enum(["A", "B"]) });
export const battleSetupSchema = z.object({
  /** King of the hill with "new song": the champion has no song waiting, so the crown goes vacant */
  vacateChampion: z.boolean().optional(),
});
export const battleSwapSchema = z.object({
  side: z.enum(["A", "B"]),
  /** A specific song (queue entry); leave out to bring in the next song in line */
  entryId: z.string().uuid().optional(),
});

export type BattleSide = "A" | "B";

export interface VoteOutcome {
  /** Winning side, or null when the host has to pick */
  winnerSide: BattleSide | null;
  /** VOTES, TIE_RULE (champion kept the crown) or null when undecided */
  decidedBy: "VOTES" | "TIE_RULE" | null;
  /** Level votes and the tie rule asks for one more round of voting */
  revote: boolean;
}

/**
 * Who won a closed vote. Level votes (no votes at all counts as level) follow
 * the tie rule. A revote happens once; level again after it, the host picks.
 */
export function decideVotes(input: {
  votesA: number;
  votesB: number;
  tieRule: BattleSettingsInput["tieRule"];
  /** Side holding the king of the hill champion, if any */
  championSide?: BattleSide | null;
  revotesSoFar?: number;
}): VoteOutcome {
  const { votesA, votesB } = input;
  if (votesA > votesB) return { winnerSide: "A", decidedBy: "VOTES", revote: false };
  if (votesB > votesA) return { winnerSide: "B", decidedBy: "VOTES", revote: false };
  if (input.tieRule === "CHAMPION_KEEPS" && input.championSide) {
    return { winnerSide: input.championSide, decidedBy: "TIE_RULE", revote: false };
  }
  if (input.tieRule === "REVOTE" && (input.revotesSoFar ?? 0) < 1) {
    return { winnerSide: null, decidedBy: null, revote: true };
  }
  return { winnerSide: null, decidedBy: null, revote: false };
}

/** Voting time for a revote: half the usual time, at least 15 seconds */
export function revoteSeconds(voteSeconds: number): number {
  return Math.max(15, Math.round(voteSeconds / 2));
}

/** Share of the vote for each side, as whole percents that add up to 100 (or both 0) */
export function votePercents(votesA: number, votesB: number): { a: number; b: number } {
  const total = votesA + votesB;
  if (total <= 0) return { a: 0, b: 0 };
  const a = Math.round((votesA / total) * 100);
  return { a, b: 100 - a };
}

export interface ReignOutcome {
  championKey: string | null;
  reign: number;
  /** The champion hit the reign limit and retires undefeated */
  retired: boolean;
}

/**
 * King of the hill: the winner holds (or takes) the crown. `key` identifies a
 * champion (the person who sent the song), so a champion defending with a new
 * song keeps counting up.
 */
export function nextReign(input: {
  currentChampionKey: string | null;
  currentReign: number;
  winnerKey: string;
  maxReign: number;
}): ReignOutcome {
  const reign = input.currentChampionKey === input.winnerKey ? input.currentReign + 1 : 1;
  if (input.maxReign > 0 && reign >= input.maxReign) {
    return { championKey: null, reign, retired: true };
  }
  return { championKey: input.winnerKey, reign, retired: false };
}

/** A points target was reached: the first person at or over it wins the game */
export function pointsWinner(
  totals: { key: string; points: number }[],
  pointsToWin: number,
): string | null {
  if (pointsToWin <= 0) return null;
  const top = [...totals].sort((x, y) => y.points - x.points)[0];
  return top && top.points >= pointsToWin ? top.key : null;
}

export interface BracketMatchResult {
  round: number;
  slot: number;
  /** Seed index (into the bracket's songs) of each side */
  a: number;
  b: number;
  winner: BattleSide | null;
}

/** Rounds in a bracket of this size (4 → 2, 8 → 3, 16 → 4) */
export function bracketRounds(size: number): number {
  return Math.round(Math.log2(size));
}

/**
 * The next match a tournament needs, from the bracket size and the results so
 * far. Round 1 pairs seeds 1v2, 3v4…; each later round pairs the winners of
 * neighbouring matches. Returns null when a match still needs deciding before
 * the next can be set, or `{ done: winnerSeed }` when the final is decided.
 */
export function nextBracketMatch(
  size: number,
  results: BracketMatchResult[],
): { round: number; slot: number; a: number; b: number } | { done: number } | null {
  const rounds = bracketRounds(size);
  let entrants = Array.from({ length: size }, (_, i) => i);
  for (let round = 1; round <= rounds; round++) {
    const winners: number[] = [];
    for (let slot = 0; slot < entrants.length / 2; slot++) {
      const a = entrants[slot * 2]!;
      const b = entrants[slot * 2 + 1]!;
      const played = results.find((r) => r.round === round && r.slot === slot);
      if (!played) return { round, slot, a, b };
      if (!played.winner) return null;
      winners.push(played.winner === "A" ? a : b);
    }
    entrants = winners;
  }
  return entrants.length === 1 ? { done: entrants[0]! } : null;
}

export interface BracketSlotView {
  round: number;
  slot: number;
  a: number | null;
  b: number | null;
  winner: BattleSide | null;
}

/** Every match of a bracket for display: seeds known so far, and winners */
export function bracketView(size: number, results: BracketMatchResult[]): BracketSlotView[][] {
  const rounds = bracketRounds(size);
  const out: BracketSlotView[][] = [];
  let entrants: (number | null)[] = Array.from({ length: size }, (_, i) => i);
  for (let round = 1; round <= rounds; round++) {
    const matches: BracketSlotView[] = [];
    const winners: (number | null)[] = [];
    for (let slot = 0; slot < entrants.length / 2; slot++) {
      const a = entrants[slot * 2] ?? null;
      const b = entrants[slot * 2 + 1] ?? null;
      const played = results.find((r) => r.round === round && r.slot === slot);
      const winner = played?.winner ?? null;
      matches.push({ round, slot, a, b, winner });
      winners.push(winner === "A" ? a : winner === "B" ? b : null);
    }
    out.push(matches);
    entrants = winners;
  }
  return out;
}

export interface WaitingSong {
  entryId: string;
  submitterKey: string;
}

/**
 * Picks the two songs for the next battle from the front of the line (already
 * in line order). Songs that already battled in this game are skipped. Tries
 * to pair songs from two different people; falls back to the same person when
 * no one else is waiting.
 */
export function pickPair(
  waiting: WaitingSong[],
  usedEntryIds: Set<string>,
  fixedA?: WaitingSong | null,
): { a: WaitingSong; b: WaitingSong } | null {
  const fresh = waiting.filter((w) => !usedEntryIds.has(w.entryId) && w.entryId !== fixedA?.entryId);
  if (fixedA) {
    const b = fresh.find((w) => w.submitterKey !== fixedA.submitterKey);
    return b ? { a: fixedA, b } : null;
  }
  const a = fresh[0];
  if (!a) return null;
  const b = fresh.find((w) => w.entryId !== a.entryId && w.submitterKey !== a.submitterKey) ??
    fresh.find((w) => w.entryId !== a.entryId);
  return b ? { a, b } : null;
}

/** Plain-words names for the host's settings form and the viewers' card */
export const BATTLE_MODE_LABELS: Record<BattleModeName, { name: string; description: string }> = {
  KING_OF_THE_HILL: {
    name: "King of the hill",
    description: "The winner stays on as champion and the next song in line challenges them.",
  },
  HEAD_TO_HEAD: {
    name: "Head to head",
    description: "Two new songs from the front of the line battle every round.",
  },
  TOURNAMENT: {
    name: "Tournament",
    description: "The front of the line fills a bracket. Winners move on until one song is left.",
  },
};
