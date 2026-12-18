import { describe, it, expect, vi } from "vitest";
import { nextOccurrence, soonestStart, upcomingStart, zonedTimeToUtc } from "../schedule-time";
import { FollowsService, REMINDER_LEAD_MS, cleanSchedule, toSlot } from "../follows.service";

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
      { dayOfWeek: 5, startMinute: 1200, durationMinutes: 120, title: "Friday reviews", timeZone: "America/Halifax", oneOffDate: null, description: null, posterImageKey: null },
    ]);
    expect(() => cleanSchedule([{ dayOfWeek: 7, startMinute: 0, durationMinutes: 60 }], "UTC")).toThrow("day of the week");
    expect(() => cleanSchedule([{ dayOfWeek: 1, startMinute: 0, durationMinutes: 5 }], "UTC")).toThrow("15 minutes");
    expect(() => cleanSchedule([], "Mars/Base")).toThrow("time zone");
    expect(() => cleanSchedule(Array(15).fill({ dayOfWeek: 1, startMinute: 0, durationMinutes: 60 }), "UTC")).toThrow("Up to 14");
  });

  it("saves a one-off show on its date, and turns down past or made-up dates", () => {
    const now = new Date("2026-12-17T12:00:00Z");
    expect(cleanSchedule([{ dayOfWeek: 0, startMinute: 1200, durationMinutes: 90, date: "2026-12-20" }], "America/Halifax", now)).toEqual([
      {
        dayOfWeek: 0,
        startMinute: 1200,
        durationMinutes: 90,
        title: null,
        timeZone: "America/Halifax",
        oneOffDate: "2026-12-20",
        description: null,
        posterImageKey: null,
      },
    ]);
    // The date decides the weekday, whatever the form sent
    expect(cleanSchedule([{ dayOfWeek: 3, startMinute: 0, durationMinutes: 60, date: "2026-12-19" }], "UTC", now)[0].dayOfWeek).toBe(6);
    expect(() => cleanSchedule([{ dayOfWeek: 0, startMinute: 0, durationMinutes: 60, date: "2026-12-10" }], "UTC", now)).toThrow("past");
    expect(() => cleanSchedule([{ dayOfWeek: 0, startMinute: 0, durationMinutes: 60, date: "2026-02-30" }], "UTC", now)).toThrow("real date");
  });

  it("keeps a description and poster for events only", () => {
    const now = new Date("2026-12-17T12:00:00Z");
    const [event, weekly] = cleanSchedule(
      [
        { dayOfWeek: 0, startMinute: 0, durationMinutes: 60, date: "2026-12-20", description: "  Holiday special  ", posterImageKey: "k1" },
        { dayOfWeek: 1, startMinute: 0, durationMinutes: 60, description: "ignored", posterImageKey: "k2" },
      ],
      "UTC",
      now,
    );
    expect(event).toMatchObject({ description: "Holiday special", posterImageKey: "k1" });
    expect(weekly).toMatchObject({ description: null, posterImageKey: null });
    const slot = toSlot({ id: "e", ...event, posterImageKey: "public-images/event-poster/u1/p.png" } as any, now);
    expect(slot?.posterUrl).toBe("/api/v1/media/image/public-images/event-poster/u1/p.png");
  });

  it("only saves an event poster the host uploaded", async () => {
    const prisma = makePrisma({ $transaction: vi.fn().mockResolvedValue([]) });
    prisma.stationScheduleSlot.deleteMany = vi.fn();
    prisma.stationScheduleSlot.createMany = vi.fn();
    const images = { assertOwnedImage: vi.fn().mockRejectedValue(new Error("Upload the picture again and save")) };
    const svc = new FollowsService(prisma as any, undefined, images as any);
    const slots = [{ dayOfWeek: 0, startMinute: 0, durationMinutes: 60, date: "2099-01-04", posterImageKey: "someone-elses" }];
    await expect(svc.setSchedule("st1", slots, "UTC", "hostUser")).rejects.toThrow("Upload the picture again");
    expect(images.assertOwnedImage).toHaveBeenCalledWith("hostUser", "event-poster", "someone-elses");
    expect(prisma.$transaction).not.toHaveBeenCalled();
  });

  it("shows a one-off show until it ends, then drops it", () => {
    const show = { id: "s1", dayOfWeek: 0, startMinute: 20 * 60, durationMinutes: 120, timeZone: "America/Halifax", title: null, oneOffDate: "2026-12-20" };
    // Sun 20 Dec 2026, 8 PM Halifax = Mon 00:00 UTC
    expect(upcomingStart(show, new Date("2026-12-17T12:00:00Z"))?.toISOString()).toBe("2026-12-21T00:00:00.000Z");
    expect(toSlot(show, new Date("2026-12-21T01:00:00Z"))?.date).toBe("2026-12-20"); // still on
    expect(toSlot(show, new Date("2026-12-21T03:00:00Z"))).toBeNull(); // over
  });

  it("picks the soonest coming show among weekly and one-off times", () => {
    const now = new Date("2026-12-17T12:00:00Z"); // Thu
    const weekly = { dayOfWeek: 5, startMinute: 20 * 60, durationMinutes: 60, timeZone: "UTC" }; // Fri 8 PM UTC
    const oneOff = { dayOfWeek: 4, startMinute: 18 * 60, durationMinutes: 60, timeZone: "UTC", oneOffDate: "2026-12-17" }; // today 6 PM
    expect(soonestStart([weekly, oneOff], now)?.toISOString()).toBe("2026-12-17T18:00:00.000Z");
    expect(soonestStart([weekly], now)?.toISOString()).toBe("2026-12-18T20:00:00.000Z");
    expect(soonestStart([], now)).toBeNull();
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
  it("notifies every follower in the app, and emails the followers who asked (verified or not)", async () => {
    const prisma: any = makePrisma();
    const mail = { sendNotice: vi.fn().mockResolvedValue(undefined) };
    const n = await new FollowsService(prisma, mail as any).notifyWentLive("st1", "Friday reviews");
    expect(n).toBe(3);
    const rows = prisma.userNotification.createMany.mock.calls[0][0].data;
    expect(rows.map((r: any) => r.userId)).toEqual(["f1", "f2", "f3"]);
    expect(rows[0]).toMatchObject({ kind: "WENT_LIVE", title: "Emerald is live", url: "/emerald" });
    expect(mail.sendNotice).toHaveBeenCalledTimes(2);
    expect(mail.sendNotice.mock.calls.map((c: any[]) => c[0])).toEqual(["a@x.com", "c@x.com"]);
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
