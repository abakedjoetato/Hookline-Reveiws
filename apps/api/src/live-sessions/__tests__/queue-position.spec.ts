import { describe, it, expect } from "vitest";
import { GAP_SECONDS, positionsFor } from "../queue-position";

const NOW = new Date("2026-12-14T20:00:00Z");
const row = (id: string, status: string, durationSeconds = 200, playingAt: Date | null = null) => ({ id, status, durationSeconds, playingAt });

describe("Queue position and wait", () => {
  it("counts the rest of the playing song plus each song ahead, with a gap between", () => {
    const rows = [
      row("p", "PLAYING", 240, new Date(NOW.getTime() - 60_000)), // 180s left
      row("a", "QUEUED", 200),
      row("b", "QUEUED", 100),
      row("c", "QUEUED", 300),
    ];
    const pos = positionsFor(rows, "p", NOW);
    expect(pos.get("p")).toEqual({ position: 0, songsAhead: 0, etaSeconds: 0 });
    expect(pos.get("a")).toEqual({ position: 1, songsAhead: 1, etaSeconds: 180 + GAP_SECONDS });
    expect(pos.get("b")).toEqual({ position: 2, songsAhead: 2, etaSeconds: 180 + 200 + 2 * GAP_SECONDS });
    expect(pos.get("c")?.etaSeconds).toBe(180 + 200 + 100 + 3 * GAP_SECONDS);
  });

  it("with nothing in the player, the first song is up next with no wait", () => {
    const pos = positionsFor([row("a", "QUEUED"), row("b", "NEXT")], null, NOW);
    expect(pos.get("a")).toEqual({ position: 1, songsAhead: 0, etaSeconds: 0 });
    expect(pos.get("b")).toEqual({ position: 2, songsAhead: 1, etaSeconds: 200 + GAP_SECONDS });
  });

  it("a song loaded but not started counts in full, and unknown lengths count as 3 minutes", () => {
    const pos = positionsFor([row("x", "QUEUED", 0), row("l", "NEXT", 150), row("y", "QUEUED")], "l", NOW);
    expect(pos.get("l")?.position).toBe(0);
    expect(pos.get("x")).toEqual({ position: 1, songsAhead: 1, etaSeconds: 150 + GAP_SECONDS });
    expect(pos.get("y")?.etaSeconds).toBe(150 + GAP_SECONDS + 180 + GAP_SECONDS);
  });

  it("never goes negative when the playing song has run long", () => {
    const pos = positionsFor([row("p", "PLAYING", 100, new Date(NOW.getTime() - 500_000)), row("a", "QUEUED")], "p", NOW);
    expect(pos.get("a")?.etaSeconds).toBe(GAP_SECONDS);
  });
});
