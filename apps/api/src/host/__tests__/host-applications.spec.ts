import { describe, it, expect, vi, beforeEach } from "vitest";
import { ConflictException } from "@nestjs/common";
import { HostApplicationStatus, Role } from "@platform/types";
import { HostService, APPLICANT_EDIT_NOTE } from "../host.service";

function makePrisma() {
  const prisma: any = {
    hostApplication: {
      findFirst: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
      delete: vi.fn(),
    },
    hostApplicationReview: { deleteMany: vi.fn() },
    hostProfile: { findUnique: vi.fn(), update: vi.fn() },
    station: { findFirst: vi.fn(), findUnique: vi.fn(), updateMany: vi.fn() },
    liveSession: { findFirst: vi.fn(), updateMany: vi.fn() },
    userRoleAssignment: { deleteMany: vi.fn() },
    user: { update: vi.fn() },
    adminAuditLog: { create: vi.fn() },
  };
  prisma.$transaction = vi.fn((cb: any) => cb(prisma));
  return prisma;
}

const input = {
  publicHostName: "  New Name ",
  primaryStreamingPlatform: "TWITCH" as const,
  primaryStreamingProfileUrl: "https://twitch.tv/newname",
  country: "Canada",
  biography: "bio",
};

describe("HostService host applications", () => {
  let prisma: any;
  let service: HostService;
  const settings = { get: vi.fn().mockResolvedValue({ requireManualHostApproval: true }) };

  beforeEach(() => {
    prisma = makePrisma();
    service = new HostService(prisma, {} as any, {} as any, settings as any, {} as any, {} as any, {} as any);
    vi.spyOn(service, "onboardingStatus").mockResolvedValue({ ok: true } as any);
  });

  describe("updateApplication", () => {
    it("saves edits to a pending application and records the edit", async () => {
      prisma.hostApplication.findFirst.mockResolvedValue({ id: "app_1", status: HostApplicationStatus.SUBMITTED });
      prisma.hostProfile.findUnique.mockResolvedValue(null);

      await service.updateApplication("u_1", input);

      const call = prisma.hostApplication.update.mock.calls[0][0];
      expect(call.where).toEqual({ id: "app_1" });
      expect(call.data.publicHostName).toBe("New Name");
      expect(call.data.normalizedHostName).toBe("new name");
      expect(call.data.status).toBe(HostApplicationStatus.SUBMITTED);
      expect(call.data.statusHistory.create.notes).toBe(APPLICANT_EDIT_NOTE);
      expect(call.data.statusHistory.create.changedByUserId).toBe("u_1");
    });

    it("sends an application that needed more information back to review", async () => {
      prisma.hostApplication.findFirst.mockResolvedValue({
        id: "app_1",
        status: HostApplicationStatus.MORE_INFORMATION_REQUIRED,
      });
      prisma.hostProfile.findUnique.mockResolvedValue(null);

      await service.updateApplication("u_1", input);

      const data = prisma.hostApplication.update.mock.calls[0][0].data;
      expect(data.status).toBe(HostApplicationStatus.SUBMITTED);
      expect(data.statusHistory.create.previousStatus).toBe(HostApplicationStatus.MORE_INFORMATION_REQUIRED);
    });

    it("keeps an unapproved host profile in step with the edit", async () => {
      prisma.hostApplication.findFirst.mockResolvedValue({ id: "app_1", status: HostApplicationStatus.SUBMITTED });
      prisma.hostProfile.findUnique.mockResolvedValue({ id: "hp_1", isApproved: false, hostSlug: "new-name" });
      prisma.station.findFirst.mockResolvedValue(null);

      await service.updateApplication("u_1", input);

      const data = prisma.hostProfile.update.mock.calls[0][0].data;
      expect(data.publicHostName).toBe("New Name");
      expect(data.country).toBe("Canada");
      expect(data.hostSlug).toBe("new-name");
    });

    it.each([
      HostApplicationStatus.APPROVED,
      HostApplicationStatus.REJECTED,
      HostApplicationStatus.SUSPENDED,
    ])("refuses edits when the application is %s", async (status) => {
      prisma.hostApplication.findFirst.mockResolvedValue({ id: "app_1", status });
      await expect(service.updateApplication("u_1", input)).rejects.toBeInstanceOf(ConflictException);
      expect(prisma.hostApplication.update).not.toHaveBeenCalled();
    });
  });

  describe("removeApplication", () => {
    it("deletes a pending application without touching hosting", async () => {
      prisma.hostApplication.findUnique.mockResolvedValue({
        id: "app_1",
        applicantUserId: "u_1",
        status: HostApplicationStatus.SUBMITTED,
        publicHostName: "Pending",
      });

      const res = await service.removeApplication("app_1", "admin_1", "spam");

      expect(res.hostingEnded).toBe(false);
      expect(prisma.hostApplicationReview.deleteMany).toHaveBeenCalledWith({ where: { applicationId: "app_1" } });
      expect(prisma.hostApplication.delete).toHaveBeenCalledWith({ where: { id: "app_1" } });
      expect(prisma.userRoleAssignment.deleteMany).not.toHaveBeenCalled();
      const log = prisma.adminAuditLog.create.mock.calls[0][0].data;
      expect(log.actionType).toBe("HOST_APPLICATION_REMOVED");
      expect(log.reason).toBe("spam");
      expect(JSON.parse(log.beforeState).status).toBe(HostApplicationStatus.SUBMITTED);
    });

    it("ends hosting before deleting an approved application", async () => {
      prisma.hostApplication.findUnique.mockResolvedValue({
        id: "app_1",
        applicantUserId: "u_1",
        status: HostApplicationStatus.APPROVED,
        publicHostName: "Live Host",
      });
      vi.spyOn(service, "loadHostContext").mockResolvedValue({
        hostProfile: { id: "hp_1" },
        payout: null,
        station: { id: "st_1" },
      } as any);

      const res = await service.removeApplication("app_1", "admin_1");

      expect(res.hostingEnded).toBe(true);
      expect(prisma.hostProfile.update).toHaveBeenCalledWith({
        where: { id: "hp_1" },
        data: { isApproved: false, isPublicVisible: false },
      });
      expect(prisma.station.updateMany).toHaveBeenCalled();
      expect(prisma.liveSession.updateMany).toHaveBeenCalled();
      expect(prisma.userRoleAssignment.deleteMany).toHaveBeenCalledWith({
        where: { userId: "u_1", role: Role.HOST },
      });
      expect(prisma.user.update).toHaveBeenCalledWith({ where: { id: "u_1" }, data: { isHost: false } });
      expect(prisma.hostApplication.delete).toHaveBeenCalled();
    });
  });
});
