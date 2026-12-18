import { describe, it, expect } from "vitest";
import {
  DEFAULT_BATTLE_SETTINGS,
  bracketView,
  decideVotes,
  nextBracketMatch,
  nextReign,
  parseBattleSettings,
  pickPair,
  pointsWinner,
  revoteSeconds,
  votePercents,
  type BracketMatchResult,
} from "../battles";

describe("parseBattleSettings", () => {
  it("fills in defaults for anything missing", () => {
    expect(parseBattleSettings(null)).toEqual(DEFAULT_BATTLE_SETTINGS);
    expect(parseBattleSettings("not json")).toEqual(DEFAULT_BATTLE_SETTINGS);
  });

  it("keeps valid saved values and drops broken ones", () => {
    const parsed = parseBattleSettings(
      JSON.stringify({ enabled: true, mode: "TOURNAMENT", voteSeconds: 5, bracketSize: 8, pointsToWin: 5 }),
    );
    expect(parsed.enabled).toBe(true);
    expect(parsed.mode).toBe("TOURNAMENT");
    expect(parsed.bracketSize).toBe(8);
    expect(parsed.pointsToWin).toBe(5);
    // Below the 10 second minimum: back to the default
    expect(parsed.voteSeconds).toBe(DEFAULT_BATTLE_SETTINGS.voteSeconds);
  });
});

describe("decideVotes", () => {
  it("gives the win to the side with more votes", () => {
    expect(decideVotes({ votesA: 5, votesB: 3, tieRule: "HOST_PICKS" })).toMatchObject({ winnerSide: "A", decidedBy: "VOTES" });
    expect(decideVotes({ votesA: 0, votesB: 1, tieRule: "HOST_PICKS" })).toMatchObject({ winnerSide: "B" });
  });

  it("leaves a tie to the host by default", () => {
    expect(decideVotes({ votesA: 2, votesB: 2, tieRule: "HOST_PICKS" })).toEqual({ winnerSide: null, decidedBy: null, revote: false });
    expect(decideVotes({ votesA: 0, votesB: 0, tieRule: "HOST_PICKS" }).winnerSide).toBeNull();
  });

  it("lets the champion keep the crown on a tie when that's the rule", () => {
    expect(decideVotes({ votesA: 1, votesB: 1, tieRule: "CHAMPION_KEEPS", championSide: "A" })).toMatchObject({
      winnerSide: "A",
      decidedBy: "TIE_RULE",
    });
    // No champion in this battle: the host picks
    expect(decideVotes({ votesA: 1, votesB: 1, tieRule: "CHAMPION_KEEPS" }).winnerSide).toBeNull();
  });

  it("revotes once, then hands a second tie to the host", () => {
    expect(decideVotes({ votesA: 3, votesB: 3, tieRule: "REVOTE", revotesSoFar: 0 }).revote).toBe(true);
    expect(decideVotes({ votesA: 3, votesB: 3, tieRule: "REVOTE", revotesSoFar: 1 })).toEqual({
      winnerSide: null,
      decidedBy: null,
      revote: false,
    });
    expect(revoteSeconds(60)).toBe(30);
    expect(revoteSeconds(20)).toBe(15);
  });
});

describe("votePercents", () => {
  it("adds up to 100", () => {
    expect(votePercents(1, 2)).toEqual({ a: 33, b: 67 });
    expect(votePercents(0, 0)).toEqual({ a: 0, b: 0 });
  });
});

describe("nextReign (king of the hill)", () => {
  it("counts a champion's wins and starts over for a new champion", () => {
    expect(nextReign({ currentChampionKey: null, currentReign: 0, winnerKey: "u1", maxReign: 0 })).toEqual({
      championKey: "u1",
      reign: 1,
      retired: false,
    });
    expect(nextReign({ currentChampionKey: "u1", currentReign: 2, winnerKey: "u1", maxReign: 0 }).reign).toBe(3);
    expect(nextReign({ currentChampionKey: "u1", currentReign: 2, winnerKey: "u2", maxReign: 0 })).toMatchObject({
      championKey: "u2",
      reign: 1,
    });
  });

  it("retires the champion undefeated at the reign limit", () => {
    expect(nextReign({ currentChampionKey: "u1", currentReign: 2, winnerKey: "u1", maxReign: 3 })).toEqual({
      championKey: null,
      reign: 3,
      retired: true,
    });
  });
});

describe("pointsWinner", () => {
  it("finds who reached the target", () => {
    expect(pointsWinner([{ key: "a", points: 2 }, { key: "b", points: 3 }], 3)).toBe("b");
    expect(pointsWinner([{ key: "a", points: 2 }], 3)).toBeNull();
    expect(pointsWinner([{ key: "a", points: 99 }], 0)).toBeNull();
  });
});

describe("pickPair", () => {
  const w = (entryId: string, submitterKey: string) => ({ entryId, submitterKey });

  it("takes the front of the line, from two different people", () => {
    const pair = pickPair([w("e1", "u1"), w("e2", "u1"), w("e3", "u2")], new Set());
    expect(pair?.a.entryId).toBe("e1");
    expect(pair?.b.entryId).toBe("e3");
  });

  it("skips songs that already battled and falls back to the same person", () => {
    const pair = pickPair([w("e1", "u1"), w("e2", "u1"), w("e3", "u1")], new Set(["e1"]));
    expect(pair).toEqual({ a: w("e2", "u1"), b: w("e3", "u1") });
  });

  it("finds a challenger for a champion from someone else", () => {
    const pair = pickPair([w("e2", "champ"), w("e3", "u2")], new Set(), w("e1", "champ"));
    expect(pair?.b.entryId).toBe("e3");
    expect(pickPair([w("e2", "champ")], new Set(), w("e1", "champ"))).toBeNull();
  });

  it("needs two songs", () => {
    expect(pickPair([w("e1", "u1")], new Set())).toBeNull();
  });
});

describe("tournament bracket", () => {
  it("pairs round one in order, then the winners", () => {
    const results: BracketMatchResult[] = [];
    expect(nextBracketMatch(4, results)).toEqual({ round: 1, slot: 0, a: 0, b: 1 });

    results.push({ round: 1, slot: 0, a: 0, b: 1, winner: "B" });
    expect(nextBracketMatch(4, results)).toEqual({ round: 1, slot: 1, a: 2, b: 3 });

    results.push({ round: 1, slot: 1, a: 2, b: 3, winner: "A" });
    expect(nextBracketMatch(4, results)).toEqual({ round: 2, slot: 0, a: 1, b: 2 });

    results.push({ round: 2, slot: 0, a: 1, b: 2, winner: "A" });
    expect(nextBracketMatch(4, results)).toEqual({ done: 1 });
  });

  it("waits while a match is undecided", () => {
    expect(nextBracketMatch(4, [{ round: 1, slot: 0, a: 0, b: 1, winner: null }])).toBeNull();
  });

  it("shows every match with the seeds known so far", () => {
    const view = bracketView(8, [{ round: 1, slot: 0, a: 0, b: 1, winner: "A" }]);
    expect(view).toHaveLength(3);
    expect(view[0]).toHaveLength(4);
    expect(view[1]![0]).toMatchObject({ a: 0, b: null });
    expect(view[2]).toHaveLength(1);
  });
});
