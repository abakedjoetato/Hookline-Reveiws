import { describe, it, expect, vi } from "vitest";
import { BadgesService, builtInBadgeCatalogue, decideTrust, monthsBetween } from "../badges.service";
import { HostRatingsService } from "../host-ratings.controller";

const NOW = new Date("2026-12-14T12:00:00Z");
const monthsAgo = (m: number) => {
  const d = new Date(NOW);
  d.setUTCMonth(d.getUTCMonth() - m);
  return d;
};
const good = { average: 4.2, count: 40 };

describe("Trusted hosts (Top Host)", () => {
  it("needs 3+ months, 1000+ songs played and a 3.5+ average", () => {
    expect(decideTrust({ override: "AUTO", approvedAt: monthsAgo(3), songsPlayed: 1000, rating: good, now: NOW })).toMatchObject({ trusted: true, source: "earned" });
    expect(decideTrust({ override: "AUTO", approvedAt: monthsAgo(2), songsPlayed: 5000, rating: good, now: NOW }).trusted).toBe(false);
    expect(decideTrust({ override: "AUTO", approvedAt: monthsAgo(12), songsPlayed: 999, rating: good, now: NOW }).trusted).toBe(false);
    expect(decideTrust({ override: "AUTO", approvedAt: monthsAgo(12), songsPlayed: 2000, rating: { average: 3.4, count: 50 }, now: NOW }).trusted).toBe(false);
    expect(decideTrust({ override: "AUTO", approvedAt: monthsAgo(12), songsPlayed: 2000, rating: { average: 3.5, count: 50 }, now: NOW }).trusted).toBe(true);
  });

  it("an admin's permanent setting overrides every requirement", () => {
    expect(decideTrust({ override: "ALWAYS", approvedAt: NOW, songsPlayed: 0, rating: { average: 1, count: 9 }, now: NOW })).toMatchObject({ trusted: true, source: "admin" });
    expect(decideTrust({ override: "NEVER", approvedAt: monthsAgo(24), songsPlayed: 9000, rating: good, now: NOW }).trusted).toBe(false);
  });

  it("suspended hosts lose it unless an admin set it permanently", () => {
    expect(decideTrust({ override: "AUTO", approvedAt: monthsAgo(24), songsPlayed: 9000, rating: good, suspended: true, now: NOW }).trusted).toBe(false);
  });

  it("counts calendar months", () => {
    expect(monthsBetween(new Date("2026-09-15"), new Date("2026-12-14"))).toBe(2);
    expect(monthsBetween(new Date("2026-09-14"), new Date("2026-12-14"))).toBe(3);
  });

  it("gives hosts a Top Host badge plus their time and songs-played levels", () => {
    const svc = new BadgesService({} as any);
    const badges = svc.hostBadges({ trusted: true, source: "earned", override: "AUTO", monthsHosting: 7, songsPlayed: 1200, rating: good });
    expect(badges.map((b) => b.label)).toEqual(["Top Host", "Hosting 6 months", "1,000 Songs Played"]);
    expect(badges[0].tier).toBe(5);
  });
});

describe("Artist badges", () => {
  it("shows the highest level reached in each category", async () => {
    const prisma: any = {
      user: { findUnique: vi.fn().mockResolvedValue({ createdAt: new Date("2025-11-01") }) },
      submission: { count: vi.fn().mockResolvedValue(57) },
      playbackEvent: { count: vi.fn().mockResolvedValue(30) },
      payment: { count: vi.fn().mockResolvedValue(1) },
      weeklyChartEntry: { findMany: vi.fn().mockResolvedValue([{ rank: 2 }, { rank: 1 }]) },
      tip: { count: vi.fn().mockResolvedValue(0) },
      queueEntry: { count: vi.fn().mockResolvedValue(0) },
      badgeArtwork: { findMany: vi.fn().mockResolvedValue([{ badgeKey: "plays-25", imageKey: "public-images/badge/a/x.png" }]) },
      customBadgeAward: {
        findMany: vi.fn().mockResolvedValue([
          { note: null, badge: { id: "cb1", name: "Beta Tester", description: "Helped test TheQueue", imageKey: null } },
        ]),
      },
    };
    const badges = await new BadgesService(prisma).artistBadges("u1", NOW);
    const by = Object.fromEntries(badges.map((b) => [b.category, b]));
    expect(by.submissions).toMatchObject({ label: "50 Submissions", tier: 3 });
    expect(by.plays).toMatchObject({ label: "25 Plays", tier: 2 });
    expect(prisma.playbackEvent.count).toHaveBeenCalledWith({
      where: { eventType: "QUALIFIED_PLAY", queueEntry: { submission: { submittingUserId: "u1" } } },
    });
    expect(by.member).toMatchObject({ label: "1 year on TheQueue", tier: 3 });
    expect(by.priority).toMatchObject({ label: "Priority Pass", tier: 1 });
    expect(by.chart).toMatchObject({ label: "Weekly Top 3", tier: 1 });
    expect(by["chart-first"]).toMatchObject({ label: "#1 of the Week" });
    expect(by.tips).toBeUndefined();
    // Admin artwork replaces the default design for that level only
    expect(by.plays.imageUrl).toBe("/api/v1/media/image/public-images/badge/a/x.png");
    expect(by.submissions.imageUrl).toBeUndefined();
    // Hand-awarded custom badge
    expect(by.custom).toMatchObject({ id: "custom-cb1", label: "Beta Tester", description: "Helped test TheQueue" });
    expect(prisma.customBadgeAward.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "u1", badge: { archivedAt: null, audience: { in: ["ARTIST", "ANY"] } } } }),
    );
  });
});

describe("Rating hosts", () => {
  const station = { id: "st_1", hostId: "hp_1", host: { userId: "host_user" } };
  const make = (played: any) => {
    const prisma: any = {
      station: { findFirst: vi.fn().mockResolvedValue(station) },
      queueEntry: { findFirst: vi.fn().mockResolvedValue(played) },
      hostRating: {
        upsert: vi.fn(),
        findUnique: vi.fn().mockResolvedValue(null),
        aggregate: vi.fn().mockResolvedValue({ _sum: { halfStars: 17 }, _count: { _all: 2 } }),
        deleteMany: vi.fn(),
      },
    };
    return { prisma, svc: new HostRatingsService(prisma) };
  };

  it("lets you rate in half stars once the host has played one of your songs", async () => {
    const { prisma, svc } = make({ id: "qe" });
    const res = await svc.rate("fan", "emerald", 7);
    expect(prisma.hostRating.upsert).toHaveBeenCalledWith(expect.objectContaining({ update: { halfStars: 7 } }));
    expect(res.summary).toEqual({ average: 4.3, count: 2 }); // (17/2)/2 = 4.25 → 4.3
  });

  it("refuses before a song is played, for the host themselves, and out-of-range values", async () => {
    await expect(make(null).svc.rate("fan", "emerald", 8)).rejects.toThrow("once they've played");
    await expect(make({ id: "qe" }).svc.rate("host_user", "emerald", 10)).rejects.toThrow("your own station");
    await expect(make({ id: "qe" }).svc.rate("fan", "emerald", 11)).rejects.toThrow("half a star to 5 stars");
    await expect(make({ id: "qe" }).svc.rate("fan", "emerald", 0)).rejects.toThrow("half a star to 5 stars");
  });
});

describe("Built-in badge catalogue", () => {
  it("lists every level of every badge once", () => {
    const all = builtInBadgeCatalogue();
    const ids = all.map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(expect.arrayContaining(["top-host", "submissions-1", "submissions-1000", "host-plays-10000", "chart-first-1"]));
    expect(all.find((b) => b.id === "host-time-12")).toMatchObject({ label: "Hosting 1 year", tier: 4, audience: "HOST" });
  });
});
