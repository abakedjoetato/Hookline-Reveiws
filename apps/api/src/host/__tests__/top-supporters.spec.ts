import { describe, it, expect, vi } from "vitest";
import { topSupportersForHost, supportersShownPublicly } from "../top-supporters";

const earning = (userId: string, gross: number, opts: { refunded?: number; artist?: any; name?: string } = {}) => ({
  grossAmountCents: gross,
  payment: {
    refundedAmountCents: opts.refunded ?? 0,
    payingUserId: userId,
    payingUser: { displayName: opts.name ?? userId, username: userId, deletedAt: null },
    submission: { artistIdentity: opts.artist ?? null },
  },
});
const artist = (id: string, name: string, extra: any = {}) => ({ id, artistName: name, spotifyUrl: null, isPublic: true, deletedAt: null, ...extra });

describe("Top supporters", () => {
  it("ranks artists by what they paid this host, after refunds, and drops opted-out users", async () => {
    const prisma: any = {
      hostEarning: {
        findMany: vi.fn().mockResolvedValue([
          earning("u1", 500, { artist: artist("a1", "Nova Lights") }),
          earning("u1", 500, { artist: artist("a1", "Nova Lights") }), // 2 songs, $10
          earning("u2", 2000, { refunded: 1500, artist: artist("a2", "Havenwell") }), // $5 after refund
          earning("u3", 1500, { name: "DJ Quiet" }), // no artist identity: user's name
          earning("u4", 9900, { artist: artist("a4", "Private Person") }), // opted out
        ]),
      },
      userPreference: { findMany: vi.fn().mockResolvedValue([{ userId: "u4" }]) },
    };
    const top = await topSupportersForHost(prisma, "host_1");
    expect(top.map((t) => [t.rank, t.artistName, t.totalPaidCents, t.prioritySongs])).toEqual([
      [1, "DJ Quiet", 1500, 1],
      [2, "Nova Lights", 1000, 2],
      [3, "Havenwell", 500, 1],
    ]);
    expect(prisma.userPreference.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ key: "showInSupporterLists", value: "false" }) }),
    );
  });

  it("is on by default and off when the host turns it off", async () => {
    const prisma: any = { stationSetting: { findUnique: vi.fn().mockResolvedValue(null) } };
    expect(await supportersShownPublicly(prisma, "st_1")).toBe(true);
    prisma.stationSetting.findUnique.mockResolvedValue({ value: "false" });
    expect(await supportersShownPublicly(prisma, "st_1")).toBe(false);
  });
});
