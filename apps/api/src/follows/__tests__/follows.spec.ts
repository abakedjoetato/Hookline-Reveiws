import { describe, it, expect, vi } from "vitest";
import { nextOccurrence, zonedTimeToUtc } from "../schedule-time";
import { FollowsService, REMINDER_LEAD_MS, cleanSchedule } from "../follows.service";

describe("Schedule times", () => {
  it("turns a host's local time into the right moment, across daylight saving", () => {
    // Halifax: UTC-3 in summer, UTC-4 in winter
    expect(zonedTimeToUtc(2026, 7, 14, 20 * 60, "America/Halifax").toISOString()).toBe("2026-07-14T23:00:00.000Z");
    expect(zonedTimeToUtc(2026, 12, 15, 20 * 60, "America/Halifax").toISOString()).toBe("2026-12-16T00:00:00.000Z");
    expect(zonedTimeToUtc(2026, 12, 15, 9 * 60 + 30, "Asia/Kolkata").toISOString()).toBe("2026-12-15T04:00:00.000Z");
  });

  it("finds the next weekly start, including later today and next week", () => {
    const slot = { dayOfWeek: 2, startMinute: 20 * 60, timeZone: "America/Halifax" }; // Tuesdays 8 PM
    // Mon 14 Dec 2026, 3 AM Halifax → Tue 15 Dec 8 PM Halifax
    expect(nextOccurrence(slot, new Date("2026-12-14T07:00:00Z")).toISOString()).toBe("2026-12-16T00:00:00.000Z");
    // Tue 7 PM Halifax: still today
    expect(nextOccurrence(slot, new Date("2026-12-15T23:00:00Z")).toISOString()).toBe("2026-12-16T00:00:00.000Z");
    // Tue 9 PM Halifax: next Tuesday
    expect(nextOccurrence(slot, new Date("2026-12-16T01:00:00Z")).toISOString()).toBe("2026-12-23T00:00:00.000Z");
  });

  it("checks schedules before saving", () => {
    expect(cleanSchedule([{ dayOfWeek: 5, startMinute: 1200, durationMinutes: 120, title: "  Friday reviews " }], "America/Halifax")).toEqual([
      { dayOfWeek: 5, startMinute: 1200, durationMinutes: 120, title: "Friday reviews", timeZone: "America/Halifax" },
    ]);
    expect(() => cleanSchedule([{ dayOfWeek: 7, startMinute: 0, durationMinutes: 60 }], "UTC")).toThrow("day of the week");
    expect(() => cleanSchedule([{ dayOfWeek: 1, startMinute: 0, durationMinutes: 5 }], "UTC")).toThrow("15 minutes");
    expect(() => cleanSchedule([], "Mars/Base")).toThrow("time zone");
    expect(() => cleanSchedule(Array(15).fill({ dayOfWeek: 1, startMinute: 0, durationMinutes: 60 }), "UTC")).toThrow("Up to 14");
  });
});

const followers = [
  { userId: "f1", emailAlerts: true, user: { email: "a@x.com", emailVerified: true } },
  { userId: "f2", emailAlerts: false, user: { email: "b@x.com", emailVerified: true } },
  { userId: "f3", emailAlerts: true, user: { email: "c@x.com", emailVerified: false } },
];

const makePrisma = (over: any = {}) => ({
  station: {
    findUnique: vi.fn().mockResolvedValue({ id: "st1", slug: "emerald", hostId: "hp1", stationName: "Emerald", host: { publicHostName: "Emerald" } }),
  },
  hostProfile: { findUnique: vi.fn().mockResolvedValue({ userId: "hostUser" }) },
  liveSession: { findFirst: vi.fn().mockResolvedValue(null) },
  stationFollow: { findMany: vi.fn().mockResolvedValue(followers) },
  userNotification: { createMany: vi.fn(), deleteMany: vi.fn() },
  stationScheduleSlot: { findMany: vi.fn().mockResolvedValue([]), updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
  ...over,
});

describe("Went-live alerts", () => {
  it("notifies every follower in the app, and emails only verified followers who asked", async () => {
    const prisma: any = makePrisma();
    const mail = { sendNotice: vi.fn().mockResolvedValue(undefined) };
    const n = await new FollowsService(prisma, mail as any).notifyWentLive("st1", "Friday reviews");
    expect(n).toBe(3);
    const rows = prisma.userNotification.createMany.mock.calls[0][0].data;
    expect(rows.map((r: any) => r.userId)).toEqual(["f1", "f2", "f3"]);
    expect(rows[0]).toMatchObject({ kind: "WENT_LIVE", title: "Emerald is live", url: "/emerald" });
    expect(mail.sendNotice).toHaveBeenCalledTimes(1);
    expect(mail.sendNotice.mock.calls[0][0]).toBe("a@x.com");
    // The host never gets their own alert
    expect(prisma.stationFollow.findMany.mock.calls[0][0].where.userId).toEqual({ not: "hostUser" });
  });

  it("stays quiet when the host restarts a live they just ended", async () => {
    const prisma: any = makePrisma({ liveSession: { findFirst: vi.fn().mockResolvedValue({ id: "old" }) } });
    expect(await new FollowsService(prisma).notifyWentLive("st1", "Again")).toBe(0);
    expect(prisma.userNotification.createMany).not.toHaveBeenCalled();
  });
});

describe("Schedule reminders", () => {
  const now = new Date("2026-12-15T23:50:00Z"); // Tue 7:50 PM Halifax
  const slot = (over: any = {}) => ({
    id: "s1",
    dayOfWeek: 2,
    startMinute: 20 * 60,
    timeZone: "America/Halifax",
    title: "Tuesday reviews",
    lastReminderFor: null,
    station: { id: "st1", slug: "emerald", hostId: "hp1", stationName: "Emerald", host: { publicHostName: "Emerald" }, liveSessions: [] },
    ...over,
  });

  it("reminds followers once, inside the 15 minutes before a scheduled live", async () => {
    const prisma: any = makePrisma({
      stationScheduleSlot: { findMany: vi.fn().mockResolvedValue([slot()]), updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
    });
    await new FollowsService(prisma).sendScheduleReminders(now);
    expect(prisma.userNotification.createMany.mock.calls[0][0].data[0]).toMatchObject({
      kind: "SCHEDULE_REMINDER",
      title: "Emerald goes live in 10 min",
    });
    expect(prisma.stationScheduleSlot.updateMany.mock.calls[0][0].data.lastReminderFor.toISOString()).toBe("2026-12-16T00:00:00.000Z");
  });

  it("skips slots already reminded, too far off, or when the host is already live", async () => {
    const start = new Date("2026-12-16T00:00:00Z");
    const prisma: any = makePrisma({
      stationScheduleSlot: {
        findMany: vi.fn().mockResolvedValue([
          slot({ id: "done", lastReminderFor: start }),
          slot({ id: "far", startMinute: 22 * 60 }),
          slot({ id: "live", station: { ...slot().station, liveSessions: [{ id: "l1" }] } }),
        ]),
        updateMany: vi.fn().mockResolvedValue({ count: 1 }),
      },
    });
    await new FollowsService(prisma).sendScheduleReminders(now);
    expect(prisma.userNotification.createMany).not.toHaveBeenCalled();
    expect(REMINDER_LEAD_MS).toBe(15 * 60 * 1000);
  });
});
