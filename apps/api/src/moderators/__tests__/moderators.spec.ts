import { describe, it, expect, vi } from "vitest";
import { ModeratorsService } from "../moderators.service";

const station = { id: "st1", slug: "emerald", stationName: "Emerald", hostId: "hp1", host: { userId: "hostUser", publicHostName: "Emerald" } };

const makePrisma = (isMod = true, live: any = { id: "live1", liveTitle: "Friday", queueRevision: 7 }) => ({
  station: { findFirst: vi.fn().mockResolvedValue(station) },
  stationModerator: {
    findUnique: vi.fn().mockResolvedValue(isMod ? { id: "m1" } : null),
    findMany: vi.fn().mockResolvedValue([]),
    count: vi.fn().mockResolvedValue(0),
    upsert: vi.fn(),
    deleteMany: vi.fn(),
  },
  liveSession: { findFirst: vi.fn().mockResolvedValue(live) },
  collabMember: { findMany: vi.fn().mockResolvedValue([]) },
  user: { findFirst: vi.fn().mockResolvedValue({ id: "u9" }) },
});

describe("Station moderators", () => {
  it("lets a moderator remove a song or move it up next, acting on the host's live", async () => {
    const live = { removeQueueEntry: vi.fn().mockResolvedValue({ ok: true }), moveToNext: vi.fn().mockResolvedValue({ ok: true }) };
    const svc = new ModeratorsService(makePrisma() as any, live as any);
    await svc.removeSong("emerald", "modUser", "e1");
    expect(live.removeQueueEntry).toHaveBeenCalledWith("hostUser", "live1", "e1", undefined, "modUser");
    await svc.playNext("emerald", "modUser", "e2");
    expect(live.moveToNext).toHaveBeenCalledWith("hostUser", "live1", "e2", 7, "modUser");
  });

  it("refuses people who aren't moderators of that station", async () => {
    const live = { removeQueueEntry: vi.fn() };
    const svc = new ModeratorsService(makePrisma(false) as any, live as any);
    await expect(svc.removeSong("emerald", "stranger", "e1")).rejects.toThrow("not a moderator");
    expect(live.removeQueueEntry).not.toHaveBeenCalled();
  });

  it("does nothing when the host isn't live", async () => {
    const svc = new ModeratorsService(makePrisma(true, null) as any, {} as any);
    await expect(svc.playNext("emerald", "modUser", "e1")).rejects.toThrow("isn't live");
    expect(await svc.queue("emerald", "modUser")).toMatchObject({ isLive: false, waiting: [] });
  });

  it("hosts add moderators by username, but not themselves", async () => {
    const prisma = makePrisma();
    const svc = new ModeratorsService(prisma as any, {} as any);
    await svc.add({ id: "st1", hostId: "hp1" }, "hostUser", "@Havenwell");
    expect(prisma.user.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { normalizedUsername: "havenwell", deletedAt: null } }));
    expect(prisma.stationModerator.upsert).toHaveBeenCalled();
    prisma.user.findFirst.mockResolvedValue({ id: "hostUser" });
    await expect(svc.add({ id: "st1", hostId: "hp1" }, "hostUser", "emerald")).rejects.toThrow("already run");
  });
});
