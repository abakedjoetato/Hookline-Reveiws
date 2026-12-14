import { describe, it, expect } from "vitest";
import { ownsSong } from "../song-ownership";

describe("Who owns a queued song", () => {
  it("counts the sender, the track's owner and the artist's owner", () => {
    expect(ownsSong("u1", { submittingUserId: "u1" })).toBe(true);
    expect(ownsSong("u1", { submittingUserId: "u2", sourceTrack: { userId: "u1" } })).toBe(true);
    expect(ownsSong("u1", { submittingUserId: "u2", sourceTrack: { userId: "u2", artistIdentity: { userId: "u1" } } })).toBe(true);
    expect(ownsSong("u1", { submittingUserId: "u2", artistIdentity: { userId: "u1" } })).toBe(true);
    expect(ownsSong("u1", { submittingUserId: "u2", sourceTrack: { userId: "u2", artistIdentity: { userId: "u2" } } })).toBe(false);
  });
});
