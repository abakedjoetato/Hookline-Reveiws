import { describe, it, expect, vi, beforeEach } from "vitest";
import { ReportsService } from "../reports.service";

describe("Reports", () => {
  let prisma: any;
  let audit: any;
  let svc: ReportsService;

  beforeEach(() => {
    prisma = {
      queueEntry: { findUnique: vi.fn().mockResolvedValue({ submissionId: "sub_1" }), update: vi.fn() },
      submission: {
        findUnique: vi.fn().mockResolvedValue({
          id: "sub_1",
          submittingUserId: "artist",
          sourceTrackId: "trk_1",
          liveSessionId: "ls_1",
          queueEntry: { id: "qe_1", status: "QUEUED" },
        }),
        update: vi.fn(),
      },
      station: {
        findFirst: vi.fn().mockResolvedValue({ id: "st_1", host: { userId: "host_user" } }),
        findUnique: vi.fn().mockResolvedValue({ hostId: "hp_1" }),
      },
      report: {
        findFirst: vi.fn().mockResolvedValue(null),
        create: vi.fn().mockResolvedValue({ id: "rep_1" }),
        update: vi.fn(),
        updateMany: vi.fn(),
        findUnique: vi.fn(),
      },
      track: { update: vi.fn() },
      hostProfile: { update: vi.fn() },
      liveSession: { update: vi.fn() },
      $transaction: vi.fn(async (cb: any) => cb(prisma)),
    };
    audit = { logAction: vi.fn() };
    svc = new ReportsService(prisma, audit);
  });

  it("reports a song from its queue entry, stored against the submission", async () => {
    const res = await svc.create("fan", { targetType: "SONG", targetId: "01a26e13-9466-7ff4-81ab-b0d458f3ba8a", reason: "COPYRIGHT", details: "  this is someone else's song " });
    expect(res).toMatchObject({ success: true, updated: false });
    expect(prisma.report.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ targetType: "SUBMISSION", targetEntityId: "sub_1", reasonCode: "COPYRIGHT", description: "this is someone else's song" }),
    });
  });

  it("updates your open report instead of filing a duplicate", async () => {
    prisma.report.findFirst.mockResolvedValue({ id: "rep_old" });
    const res = await svc.create("fan", { targetType: "HOST", targetId: "emerald", reason: "PAID_NOT_PLAYED" });
    expect(res).toMatchObject({ reportId: "rep_old", updated: true });
    expect(prisma.report.create).not.toHaveBeenCalled();
  });

  it("refuses your own song or station, wrong reasons, and empty 'something else'", async () => {
    await expect(svc.create("artist", { targetType: "SONG", targetId: "01a26e13-9466-7ff4-81ab-b0d458f3ba8a", reason: "SPAM_OR_SCAM" })).rejects.toThrow("your own song");
    await expect(svc.create("host_user", { targetType: "HOST", targetId: "emerald", reason: "SPAM_OR_SCAM" })).rejects.toThrow("your own station");
    await expect(svc.create("fan", { targetType: "SONG", targetId: "01a26e13-9466-7ff4-81ab-b0d458f3ba8a", reason: "PAID_NOT_PLAYED" })).rejects.toThrow("Pick a reason");
    await expect(svc.create("fan", { targetType: "HOST", targetId: "emerald", reason: "OTHER", details: "" })).rejects.toThrow("Tell us");
  });

  it("removing a reported song takes it out of the queue and closes every open report on it", async () => {
    prisma.report.findUnique.mockResolvedValue({ id: "rep_1", targetType: "SUBMISSION", targetEntityId: "sub_1" });
    await svc.resolve("admin", "rep_1", { action: "HIDE_TRACK", notes: "confirmed copyright" });
    expect(prisma.queueEntry.update).toHaveBeenCalledWith({ where: { id: "qe_1" }, data: { status: "REMOVED" } });
    expect(prisma.track.update).toHaveBeenCalledWith({ where: { id: "trk_1" }, data: { isPublic: false, isArchived: true } });
    expect(prisma.report.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ targetEntityId: "sub_1" }),
        data: expect.objectContaining({ status: "ACTIONED", moderatorUserId: "admin" }),
      }),
    );
    expect(audit.logAction).toHaveBeenCalledWith(expect.objectContaining({ actionType: "REPORT_HIDE_TRACK" }));
  });

  it("suspends a reported host; dismissing only closes that one report", async () => {
    prisma.report.findUnique.mockResolvedValue({ id: "rep_2", targetType: "STATION", targetEntityId: "st_1" });
    await svc.resolve("admin", "rep_2", { action: "SUSPEND_HOST" });
    expect(prisma.hostProfile.update).toHaveBeenCalledWith({ where: { id: "hp_1" }, data: { suspendedAt: expect.any(Date) } });
    await svc.resolve("admin", "rep_2", { action: "DISMISS" });
    expect(prisma.report.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({ where: { id: "rep_2" }, data: expect.objectContaining({ status: "DISMISSED" }) }),
    );
  });
});

describe("Report lookups", () => {
  it("finds a station by slug without comparing the slug to ids", async () => {
    const prisma: any = {
      station: { findFirst: vi.fn().mockResolvedValue({ id: "st_1", host: { userId: "h" } }) },
      report: { findFirst: vi.fn().mockResolvedValue(null), create: vi.fn().mockResolvedValue({ id: "r" }) },
    };
    await new ReportsService(prisma, {} as any).create("fan", { targetType: "HOST", targetId: "Emerald", reason: "SPAM_OR_SCAM" });
    expect(prisma.station.findFirst).toHaveBeenCalledWith(expect.objectContaining({ where: { slug: "emerald", deletedAt: null } }));
  });
});
