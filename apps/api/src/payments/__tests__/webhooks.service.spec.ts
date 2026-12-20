import { describe, it, expect, vi, beforeEach } from "vitest";
import { Test, TestingModule } from "@nestjs/testing";
import { ModuleRef } from "@nestjs/core";
import { WebhooksService } from "../webhooks.service";
import { PrismaClient, PaymentStatus, QueueStatus } from "@platform/database";
import { QueueOrderingService } from "../../live-sessions/queue-ordering/queue-ordering.service";

describe("WebhooksService", () => {
  let service: WebhooksService;

  const mockPrisma = {
    tip: { findUnique: vi.fn().mockResolvedValue(null), update: vi.fn() },
    priorityBoost: { findMany: vi.fn().mockResolvedValue([]), update: vi.fn() },
    $transaction: vi.fn(async (cb) => cb(mockPrisma)),
    paymentProviderEvent: {
      findUnique: vi.fn(),
      upsert: vi.fn(),
      update: vi.fn(),
    },
    payment: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    paymentAllocation: {
      create: vi.fn(),
    },
    ledgerTransaction: {
      create: vi.fn(),
      findUnique: vi.fn().mockResolvedValue(null),
      update: vi.fn(),
    },
    ledgerAccount: {
      findMany: vi.fn().mockResolvedValue([
        { id: "acc1", code: "PAYMENT_CLEARING" },
        { id: "acc2", code: "HOST_PAYABLE" },
        { id: "acc3", code: "PLATFORM_COMMISSION" },
      ]),
    },
    ledgerEntry: {
      createMany: vi.fn(),
    },
    hostEarning: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn(),
    },
    queueEntry: {
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn(),
    },
    submission: {
      update: vi.fn(),
      findMany: vi.fn().mockResolvedValue([]),
    },
    liveSession: {
      update: vi.fn().mockResolvedValue({ lastEventSequence: 1 }),
      // The live is still on (no restart while paying)
      findUnique: vi.fn().mockResolvedValue({ status: "LIVE", stationId: "st_1" }),
      findFirst: vi.fn().mockResolvedValue(null),
    },
    queueEvent: {
      create: vi.fn(),
    },
    priorityTierReservation: {
      updateMany: vi.fn(),
    },
    livePriorityTierSnapshot: {
      findUnique: vi.fn(),
    },
    submissionUpgrade: {
      create: vi.fn(),
    },
    userLiveSubmissionUsage: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  };

  const mockQueueOrderingService = {
    calculateNewSortOrder: vi
      .fn()
      .mockReturnValue({ midpoint: 1000, needsRebalance: false }),
    generateRebalanceUpdates: vi.fn(),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WebhooksService,
        { provide: PrismaClient, useValue: mockPrisma },
        { provide: QueueOrderingService, useValue: mockQueueOrderingService },
        { provide: ModuleRef, useValue: { get: vi.fn() } },
      ],
    }).compile();

    service = module.get<WebhooksService>(WebhooksService);
    vi.clearAllMocks();
  });

  it("should skip already completed events", async () => {
    mockPrisma.paymentProviderEvent.findUnique.mockResolvedValue({
      processingState: "COMPLETED",
    });

    await service.processEvent({ id: "evt_123" } as any, "{}");

    expect(mockPrisma.paymentProviderEvent.upsert).not.toHaveBeenCalled();
  });

  it("should process payment_intent.succeeded for new submission", async () => {
    mockPrisma.paymentProviderEvent.findUnique.mockResolvedValue(null);
    mockPrisma.paymentProviderEvent.upsert.mockResolvedValue({ id: "event_1" });

    mockPrisma.payment.findUnique.mockResolvedValue({
      id: "pay_1",
      status: "CREATED",
      grossAmountCents: 1000,
      hostAllocationCents: 850,
      platformAllocationCents: 150,
      currency: "USD",
      submissionId: "sub_1",
      submission: {
        id: "sub_1",
        liveSessionId: "ls_1",
        queueEntry: { id: "qe_1", priorityRank: 5, status: "AWAITING_PAYMENT" },
        liveSession: { id: "ls_1", station: { hostId: "host_profile_1" } },
      },
    });

    const event = {
      id: "evt_123",
      type: "payment_intent.succeeded",
      data: {
        object: {
          id: "pi_123",
          transfer_data: { destination: "acct_123" },
        },
      },
    } as any;

    await service.processEvent(event, "{}");

    expect(mockPrisma.payment.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ status: PaymentStatus.SETTLED }),
      }),
    );
    expect(mockPrisma.submission.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          currentQueueStatus: QueueStatus.QUEUED,
        }),
      }),
    );
    expect(mockPrisma.queueEntry.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: QueueStatus.QUEUED,
          sortOrder: 1000,
        }),
      }),
    );
    expect(mockPrisma.liveSession.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ queueRevision: { increment: 1 } }),
      }),
    );
  });

  it("should handle needsRebalance logic when calculating placement", async () => {
    mockPrisma.paymentProviderEvent.findUnique.mockResolvedValue(null);
    mockPrisma.paymentProviderEvent.upsert.mockResolvedValue({ id: "event_1" });

    mockPrisma.payment.findUnique.mockResolvedValue({
      id: "pay_1",
      status: "CREATED",
      grossAmountCents: 1000,
      hostAllocationCents: 850,
      platformAllocationCents: 150,
      currency: "USD",
      submissionId: "sub_1",
      submission: {
        id: "sub_1",
        liveSessionId: "ls_1",
        queueEntry: { id: "qe_1", priorityRank: 5, status: "AWAITING_PAYMENT" },
        liveSession: { id: "ls_1", station: { hostId: "host_profile_1" } },
      },
    });

    mockQueueOrderingService.calculateNewSortOrder.mockReturnValueOnce({
      midpoint: 1000,
      needsRebalance: true,
    });
    mockQueueOrderingService.generateRebalanceUpdates.mockReturnValueOnce([
      { id: "qe_1", sortOrder: 1000 },
    ]);

    const event = {
      id: "evt_123",
      type: "payment_intent.succeeded",
      data: {
        object: {
          id: "pi_123",
          transfer_data: { destination: "acct_123" },
        },
      },
    } as any;

    await service.processEvent(event, "{}");

    expect(
      mockQueueOrderingService.generateRebalanceUpdates,
    ).toHaveBeenCalled();
    expect(mockPrisma.queueEntry.update).toHaveBeenCalled();
  });

  describe("multi-song tiers", () => {
    const bundlePayment = (status = "CREATED") => ({
      id: "pay_b",
      status,
      payingUserId: "user_1",
      grossAmountCents: 1500,
      hostAllocationCents: 1275,
      platformAllocationCents: 225,
      currency: "USD",
      submissionId: "sub_a",
      submission: {
        id: "sub_a",
        bundleId: "sub_a",
        liveSessionId: "ls_1",
        sourceTrackId: "track_a",
        currentQueueStatus: "AWAITING_PAYMENT",
        queueEntry: { id: "qe_a", priorityRank: 5, status: "AWAITING_PAYMENT" },
        liveSession: { id: "ls_1", station: { hostId: "host_profile_1" } },
      },
    });
    const bundleSongs = [
      { id: "sub_a", bundleId: "sub_a", currentQueueStatus: "AWAITING_PAYMENT", queueEntry: { id: "qe_a", priorityRank: 5, status: "AWAITING_PAYMENT" } },
      { id: "sub_b", bundleId: "sub_a", currentQueueStatus: "AWAITING_PAYMENT", queueEntry: { id: "qe_b", priorityRank: 5, status: "AWAITING_PAYMENT" } },
    ];

    it("queues every song when the single payment succeeds", async () => {
      mockPrisma.paymentProviderEvent.findUnique.mockResolvedValue(null);
      mockPrisma.paymentProviderEvent.upsert.mockResolvedValue({ id: "event_b" });
      mockPrisma.payment.findUnique.mockResolvedValue(bundlePayment());
      mockPrisma.submission.findMany.mockResolvedValue(bundleSongs);

      await service.processEvent(
        { id: "evt_b", type: "payment_intent.succeeded", data: { object: { id: "pi_b", metadata: {} } } } as any,
        "{}",
      );

      for (const qe of ["qe_a", "qe_b"]) {
        expect(mockPrisma.queueEntry.update).toHaveBeenCalledWith(
          expect.objectContaining({ where: { id: qe }, data: expect.objectContaining({ status: QueueStatus.QUEUED }) }),
        );
      }
      // One payment, one earning
      expect(mockPrisma.hostEarning.create).toHaveBeenCalledTimes(1);
    });

    it("removes every song when the payment fails", async () => {
      mockPrisma.paymentProviderEvent.findUnique.mockResolvedValue(null);
      mockPrisma.paymentProviderEvent.upsert.mockResolvedValue({ id: "event_f" });
      mockPrisma.payment.findUnique.mockResolvedValue(bundlePayment());
      mockPrisma.submission.findMany.mockResolvedValue(bundleSongs);

      await service.processEvent(
        { id: "evt_f", type: "payment_intent.payment_failed", data: { object: { id: "pi_b", metadata: {} } } } as any,
        "{}",
      );

      for (const qe of ["qe_a", "qe_b"]) {
        expect(mockPrisma.queueEntry.update).toHaveBeenCalledWith({ where: { id: qe }, data: { status: QueueStatus.REMOVED } });
      }
    });
  });

  describe("moving a paid song up a tier", () => {
    it("records the credit, clears any outside-payment note, and doesn't count a new paid submission", async () => {
      mockPrisma.paymentProviderEvent.findUnique.mockResolvedValue(null);
      mockPrisma.paymentProviderEvent.upsert.mockResolvedValue({ id: "event_u" });
      mockPrisma.payment.findUnique.mockResolvedValue({
        id: "pay_u",
        status: "CREATED",
        payingUserId: "user_1",
        grossAmountCents: 500,
        hostAllocationCents: 425,
        platformAllocationCents: 75,
        currency: "USD",
        submissionId: "sub_1",
        submission: {
          id: "sub_1",
          isPriority: true,
          priorityTierSnapshotId: "ts_10",
          submittingUserId: "user_1",
          liveSessionId: "ls_1",
          sourceTrackId: "track_1",
          currentQueueStatus: "QUEUED",
          queueEntry: { id: "qe_1", priorityRank: 1, status: "QUEUED" },
          liveSession: { id: "ls_1", station: { hostId: "host_profile_1" } },
        },
      });
      mockPrisma.livePriorityTierSnapshot.findUnique.mockResolvedValue({ id: "ts_15", priorityRank: 2, liveSessionId: "ls_1", priorityTierId: "tier_vip" });
      mockPrisma.userLiveSubmissionUsage.findUnique.mockResolvedValue({ id: "usage_1" });

      await service.processEvent(
        {
          id: "evt_u",
          type: "payment_intent.succeeded",
          data: {
            object: {
              id: "pi_u",
              metadata: { upgradeSubmissionId: "sub_1", tierSnapshotId: "ts_15", creditCents: "1000" },
            },
          },
        } as any,
        "{}",
      );

      expect(mockPrisma.submission.update).toHaveBeenCalledWith({
        where: { id: "sub_1" },
        data: expect.objectContaining({
          priorityTierSnapshotId: "ts_15",
          priorityGrantedByHostAt: null,
          priorityGrantNote: null,
        }),
      });
      expect(mockPrisma.submissionUpgrade.create).toHaveBeenCalledWith({
        data: expect.objectContaining({
          previousTierSnapshotId: "ts_10",
          previousTotalPaidCents: 1000,
          upgradeAmountCents: 500,
          newTotalPaidCents: 1500,
        }),
      });
      expect(mockPrisma.userLiveSubmissionUsage.update).not.toHaveBeenCalled();
      // A boost with a multi-song tier: its other slots are applied too
      expect(mockPrisma.priorityBoost.findMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { paymentId: "pay_u", status: "PENDING" } }),
      );
    });
  });

  describe("Stripe checkout page", () => {
    const unpaid = {
      id: "pay_c",
      status: "CREATED",
      providerPaymentId: "cs_1",
      payingUserId: "user_1",
      grossAmountCents: 700,
      hostAllocationCents: 595,
      platformAllocationCents: 105,
      currency: "USD",
      submissionId: "sub_c",
      submission: {
        id: "sub_c",
        bundleId: null,
        liveSessionId: "ls_1",
        sourceTrackId: "track_c",
        currentQueueStatus: "AWAITING_PAYMENT",
        queueEntry: { id: "qe_c", priorityRank: 5, status: "AWAITING_PAYMENT" },
        liveSession: { id: "ls_1", station: { hostId: "host_profile_1" } },
      },
    };

    it("links the payment to Stripe's payment id when it's paid, then queues the song", async () => {
      mockPrisma.paymentProviderEvent.findUnique.mockResolvedValue(null);
      mockPrisma.paymentProviderEvent.upsert.mockResolvedValue({ id: "event_c" });
      let linked = false;
      mockPrisma.payment.update.mockImplementation(async ({ data }: any) => {
        if (data.providerPaymentId === "pi_c") linked = true;
      });
      mockPrisma.payment.findUnique.mockImplementation(async ({ where }: any) => {
        if (where.id === "pay_c") return unpaid;
        if (where.providerPaymentId === "pi_c") return linked ? { ...unpaid, providerPaymentId: "pi_c" } : null;
        return null;
      });

      await service.processEvent(
        {
          id: "evt_c",
          type: "payment_intent.succeeded",
          data: { object: { id: "pi_c", metadata: { paymentId: "pay_c", checkout: "1" } } },
        } as any,
        "{}",
      );

      expect(mockPrisma.payment.update).toHaveBeenCalledWith({ where: { id: "pay_c" }, data: { providerPaymentId: "pi_c" } });
      expect(mockPrisma.queueEntry.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: "qe_c" }, data: expect.objectContaining({ status: QueueStatus.QUEUED }) }),
      );
    });

    it("a declined card doesn't end the purchase (they can retry on Stripe's page)", async () => {
      mockPrisma.paymentProviderEvent.findUnique.mockResolvedValue(null);
      mockPrisma.paymentProviderEvent.upsert.mockResolvedValue({ id: "event_d" });
      mockPrisma.payment.findUnique.mockResolvedValue({ ...unpaid, providerPaymentId: "pi_c" });

      await service.processEvent(
        {
          id: "evt_d",
          type: "payment_intent.payment_failed",
          data: { object: { id: "pi_c", metadata: { paymentId: "pay_c", checkout: "1" } } },
        } as any,
        "{}",
      );
      expect(mockPrisma.queueEntry.update).not.toHaveBeenCalled();
    });

    it("removes the songs when the checkout page expires unpaid", async () => {
      mockPrisma.paymentProviderEvent.findUnique.mockResolvedValue(null);
      mockPrisma.paymentProviderEvent.upsert.mockResolvedValue({ id: "event_e" });
      mockPrisma.payment.findUnique.mockImplementation(async ({ where }: any) =>
        where.providerPaymentId === "cs_1" ? unpaid : null,
      );

      await service.processEvent(
        {
          id: "evt_e",
          type: "checkout.session.expired",
          data: { object: { id: "cs_1", metadata: { paymentId: "pay_c" } } },
        } as any,
        "{}",
      );
      expect(mockPrisma.payment.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: "pay_c" }, data: expect.objectContaining({ status: "FAILED" }) }),
      );
      expect(mockPrisma.queueEntry.update).toHaveBeenCalledWith({ where: { id: "qe_c" }, data: { status: QueueStatus.REMOVED } });
    });
  });

  describe("tips", () => {
    const tip = { id: "tip_1", status: "PENDING", amountCents: 1000 };
    const fire = (type: string, object: any) =>
      service.processEvent({ id: `evt_${type}`, type, data: { object } } as any, "{}");

    beforeEach(() => {
      mockPrisma.paymentProviderEvent.findUnique.mockResolvedValue(null);
      mockPrisma.paymentProviderEvent.upsert.mockResolvedValue({ id: "event_t" });
    });

    it("marks a paid tip succeeded without touching submission payments", async () => {
      mockPrisma.tip.findUnique.mockResolvedValue(tip);
      await fire("payment_intent.succeeded", { id: "pi_t", metadata: { kind: "tip", tipId: "tip_1", checkout: "1" } });
      expect(mockPrisma.tip.update).toHaveBeenCalledWith({
        where: { id: "tip_1" },
        data: expect.objectContaining({ status: "SUCCEEDED", providerPaymentId: "pi_t" }),
      });
      expect(mockPrisma.payment.findUnique).not.toHaveBeenCalled();
    });

    it("marks a tip failed when its checkout page expires", async () => {
      mockPrisma.tip.findUnique.mockResolvedValue(tip);
      await fire("checkout.session.expired", { id: "cs_t", metadata: { kind: "tip", tipId: "tip_1" } });
      expect(mockPrisma.tip.update).toHaveBeenCalledWith({ where: { id: "tip_1" }, data: { status: "FAILED" } });
    });

    it("records a full refund of a tip", async () => {
      mockPrisma.tip.findUnique.mockResolvedValue({ ...tip, status: "SUCCEEDED" });
      await fire("charge.refunded", { id: "ch_t", payment_intent: "pi_t", amount_refunded: 1000, refunds: { data: [] } });
      expect(mockPrisma.tip.update).toHaveBeenCalledWith({
        where: { id: "tip_1" },
        data: { refundedCents: 1000, status: "REFUNDED" },
      });
    });
  });

  describe("paid after the host restarted their live", () => {
    it("moves the paid songs and the purchase's picks into the live that's on now", async () => {
      const tx: any = {
        payment: {
          findUnique: vi.fn().mockResolvedValue({
            id: "pay_1",
            status: "CREATED",
            submission: { id: "sub_1", liveSessionId: "old", bundleId: null, queueEntry: { id: "qe_1", liveSessionId: "old", carryoverFromSessionId: null } },
          }),
        },
        liveSession: {
          findUnique: vi.fn().mockResolvedValue({ status: "ENDED", stationId: "st_1" }),
          findFirst: vi.fn().mockResolvedValue({ id: "new" }),
        },
        submission: { findUnique: vi.fn().mockResolvedValue({ priorityTierSnapshot: { priorityTierId: "tier_pj" } }), update: vi.fn() },
        queueEntry: { update: vi.fn() },
        livePriorityTierSnapshot: {
          findMany: vi.fn().mockResolvedValue([{ id: "pj_new", priorityTierId: "tier_pj", priorityRank: 1 }]),
          findUnique: vi.fn().mockResolvedValue({ liveSessionId: "old", priorityTierId: "tier_pj" }),
          findFirst: vi.fn().mockResolvedValue({ id: "pj_new" }),
        },
        priorityBoost: { findMany: vi.fn().mockResolvedValue([{ id: "b1", tierSnapshotId: "pj_old" }]), update: vi.fn() },
      };
      await (service as any).followRestartedLive(tx, "pi_1");
      expect(tx.queueEntry.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: "qe_1" }, data: expect.objectContaining({ liveSessionId: "new", carryoverFromSessionId: "old", priorityRank: 1 }) }),
      );
      expect(tx.submission.update).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ liveSessionId: "new", priorityTierSnapshotId: "pj_new" }) }),
      );
      expect(tx.priorityBoost.update).toHaveBeenCalledWith({ where: { id: "b1" }, data: { liveSessionId: "new", tierSnapshotId: "pj_new" } });
    });

    it("leaves things alone while the host is offline (carry-over brings them along later)", async () => {
      const tx: any = {
        payment: { findUnique: vi.fn().mockResolvedValue({ id: "pay_1", status: "CREATED", submission: { liveSessionId: "old", queueEntry: { id: "qe_1" } } }) },
        liveSession: { findUnique: vi.fn().mockResolvedValue({ status: "ENDED", stationId: "st_1" }), findFirst: vi.fn().mockResolvedValue(null) },
        queueEntry: { update: vi.fn() },
      };
      await (service as any).followRestartedLive(tx, "pi_1");
      expect(tx.queueEntry.update).not.toHaveBeenCalled();
    });
  });
});
