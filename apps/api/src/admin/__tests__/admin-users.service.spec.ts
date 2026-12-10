import { describe, it, expect, vi, beforeEach } from "vitest";
import { AdminUsersService } from "../admin-users.service";
import { AccountStatus } from "@platform/types";

describe("AdminUsersService", () => {
  let service: AdminUsersService;

  const mockPrisma = {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    ban: {
      create: vi.fn(),
    },
    userSession: {
      updateMany: vi.fn(),
    },
    $transaction: vi.fn((cb) => cb(mockPrisma)),
  };

  const mockQueueService = {
    enqueueDeleteUserMedia: vi.fn(),
  };

  const mockAuditLogsService = {
    logAction: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    service = new AdminUsersService(
      mockPrisma as any,
      mockQueueService as any,
      mockAuditLogsService as any,
    );
  });

  describe("banUser", () => {
    it("should create ban, update user status, and enqueue cleanup", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: "user1", roleAssignments: [] });

      const res = await service.banUser(
        "user1",
        "admin1",
        "VIOLATION",
        "Internal",
        "Public",
      );

      expect(res.success).toBe(true);
      expect(mockPrisma.user.update).toHaveBeenCalledWith({
        where: { id: "user1" },
        data: { accountStatus: AccountStatus.BANNED },
      });
      expect(mockPrisma.ban.create).toHaveBeenCalled();
      expect(mockQueueService.enqueueDeleteUserMedia).toHaveBeenCalledWith({
        ownerUserId: "user1",
      });
      expect(mockAuditLogsService.logAction).toHaveBeenCalled();
    });
  });

  describe("deleteUser", () => {
    it("should soft delete user and enqueue media cleanup", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: "user1" });

      const res = await service.deleteUser("user1");

      expect(res.success).toBe(true);
      expect(mockPrisma.user.update).toHaveBeenCalled();
      expect(mockQueueService.enqueueDeleteUserMedia).toHaveBeenCalledWith({
        ownerUserId: "user1",
      });
    });
  });

  describe("moderation guards", () => {
    it("refuses to ban your own account", async () => {
      await expect(service.banUser("admin1", "admin1", "R", "i", "u")).rejects.toThrow("own account");
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });

    it("stops a moderator from banning an owner", async () => {
      mockPrisma.user.findUnique.mockResolvedValue({ id: "owner1", roleAssignments: [{ role: "OWNER_ADMIN" }] });
      await expect(
        service.banUser("owner1", "mod1", "R", "i", "u", ["MODERATOR"] as any),
      ).rejects.toThrow("Only an owner");
      expect(mockPrisma.user.update).not.toHaveBeenCalled();
    });
  });
});
