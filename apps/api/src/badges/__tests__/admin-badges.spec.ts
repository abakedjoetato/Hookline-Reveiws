import { describe, it, expect, vi, beforeEach } from "vitest";
import { AdminBadgesService } from "../admin-badges.controller";

describe("Admin badge management", () => {
  let prisma: any;
  let images: any;
  let badges: any;
  let svc: AdminBadgesService;

  beforeEach(() => {
    prisma = {
      badgeArtwork: { upsert: vi.fn(), deleteMany: vi.fn(), findMany: vi.fn().mockResolvedValue([]) },
      customBadge: {
        create: vi.fn().mockResolvedValue({ id: "cb1" }),
        findUnique: vi.fn().mockResolvedValue({ id: "cb1", name: "Beta", description: "Helped test", audience: "ANY", imageKey: null, archivedAt: null }),
        update: vi.fn(),
        findMany: vi.fn().mockResolvedValue([]),
      },
      customBadgeAward: { upsert: vi.fn(), deleteMany: vi.fn() },
      user: { findFirst: vi.fn().mockResolvedValue({ id: "u9" }) },
    };
    images = { assertOwnedImage: vi.fn(async (_u: string, _p: string, k: string) => k) };
    badges = { clearArtworkCache: vi.fn() };
    svc = new AdminBadgesService(prisma, images, badges);
  });

  it("uploads artwork for a built-in badge level, or resets it to the default", async () => {
    await svc.setArtwork("admin", "submissions-50", "public-images/badge/admin/x.png");
    expect(images.assertOwnedImage).toHaveBeenCalledWith("admin", "badge", "public-images/badge/admin/x.png");
    expect(prisma.badgeArtwork.upsert).toHaveBeenCalledWith(expect.objectContaining({ where: { badgeKey: "submissions-50" } }));
    expect(badges.clearArtworkCache).toHaveBeenCalled();
    await svc.setArtwork("admin", "submissions-50", null);
    expect(prisma.badgeArtwork.deleteMany).toHaveBeenCalledWith({ where: { badgeKey: "submissions-50" } });
    await expect(svc.setArtwork("admin", "made-up-badge", null)).rejects.toThrow("No such badge");
  });

  it("creates custom badges with checked names, descriptions and audience", async () => {
    await svc.create("admin", { name: "  Contest Winner ", description: "Won the December beat battle", audience: "ARTIST" });
    expect(prisma.customBadge.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ name: "Contest Winner", audience: "ARTIST", imageKey: null }),
    });
    await expect(svc.create("admin", { name: "x", description: "ok ok" })).rejects.toThrow("2 to 40");
    await expect(svc.create("admin", { name: "Good", description: "ok ok", audience: "EVERYONE" })).rejects.toThrow("artists, hosts or both");
  });

  it("awards by username (with or without @), and can revoke", async () => {
    await svc.award("admin", "cb1", { username: "@Havenwell", note: "Thanks for testing!" });
    expect(prisma.user.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { normalizedUsername: "havenwell", deletedAt: null } }));
    expect(prisma.customBadgeAward.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ create: expect.objectContaining({ badgeId: "cb1", userId: "u9", note: "Thanks for testing!" }) }),
    );
    prisma.user.findFirst.mockResolvedValue(null);
    await expect(svc.award("admin", "cb1", { username: "nobody" })).rejects.toThrow("No one is called @nobody");
    await svc.revoke("cb1", "u9");
    expect(prisma.customBadgeAward.deleteMany).toHaveBeenCalledWith({ where: { badgeId: "cb1", userId: "u9" } });
  });

  it("won't award an archived badge", async () => {
    prisma.customBadge.findUnique.mockResolvedValue({ id: "cb1", archivedAt: new Date() });
    await expect(svc.award("admin", "cb1", { username: "havenwell" })).rejects.toThrow("Badge not found");
  });
});
