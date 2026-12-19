import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Test, TestingModule } from "@nestjs/testing";
import { SubmissionsService } from "../submissions.service";
import { SubmissionEligibilityService } from "../submission-eligibility.service";
import { QueueOrderingService } from "../../live-sessions/queue-ordering/queue-ordering.service";
import { PrismaClient } from "@platform/database";
import { ConflictException } from "@nestjs/common";
import { IdempotencyService } from "../../common/idempotency/idempotency.service";
import { StripeService } from "../../payments/stripe.service";

describe("SubmissionsService", () => {
  let service: SubmissionsService;

  const mockPrisma = {
    user: { findUnique: vi.fn().mockResolvedValue({ email: "fan@example.com" }) },
    $transaction: vi.fn(async (cb) => {
      return cb(mockPrisma);
    }),
    userLiveSubmissionUsage: { upsert: vi.fn() },
    track: {
      findUnique: vi.fn().mockResolvedValue({
        id: "tr_1",
        userId: "user_1",
        songName: "Test Song",
        albumName: "Test Album",
        genre: "Electronic",
        explicitContent: false,
        releaseDate: new Date(),
        artworkS3Key: "artwork.jpg",
        sourceType: "DIRECT_UPLOAD",
        playbackCapability: "STEREO",
        currentMediaVersionId: "mv_1",
        durationSeconds: 180,
        processingState: "READY",
        storageStatus: "AVAILABLE",
        deletedAt: null,
      }),
    },
    artistIdentity: {
      // No default artist set (each test can override)
      findFirst: vi.fn().mockResolvedValue(null),
      findUnique: vi.fn().mockResolvedValue({
        id: "art_1",
        userId: "user_1",
        artistName: "Test Artist",
        deletedAt: null,
      }),
    },
    submissionTrackSnapshot: { create: vi.fn() },
    priorityTierReservation: { create: vi.fn() },
    queueEvent: { create: vi.fn() },
    livePriorityTierSnapshot: {
      findUnique: vi.fn().mockResolvedValue({
        id: "ts_1",
        priorityTierId: "pt_1",
      }),
    },
    submission: {
      create: vi.fn().mockResolvedValue({
        id: "sub_1",
        liveSessionId: "ls_1",
        queueEntry: { id: "qe_1" },
      }),
      findUnique: vi.fn(),
    },
    queueEntry: {
      create: vi.fn().mockResolvedValue({ id: "qe_1" }),
      findMany: vi.fn().mockResolvedValue([]),
    },
    payment: { create: vi.fn(), findFirst: vi.fn().mockResolvedValue(null), findUnique: vi.fn().mockResolvedValue(null) },
    submissionUpgrade: { findFirst: vi.fn().mockResolvedValue(null) },
    stationBlockedUser: { findUnique: vi.fn().mockResolvedValue(null) },
    collabLive: { findFirst: vi.fn().mockResolvedValue(null) },
    liveSession: {
      findUnique: vi.fn().mockResolvedValue({
        id: "ls_1",
        stationId: "st_1",
        station: {
          stationName: "Emerald",
          host: {
            payoutAccounts: [{ providerAccountId: "acct_123" }],
          },
        },
      }),
      update: vi.fn().mockResolvedValue({ id: "ls_1" }),
    },
    stripePlatformConfiguration: {
      findFirst: vi.fn().mockResolvedValue({ isPaymentsEnabled: true }),
    },
    paymentEmergencyControl: {
      findFirst: vi.fn().mockResolvedValue(null),
    },
  };

  const mockEligibilityService = {
    getEligibility: vi.fn(),
    artistRoom: vi.fn().mockResolvedValue(null),
  };

  const mockQueueOrderingService = {
    calculateNewSortOrder: vi.fn().mockReturnValue({ midpoint: 0 }),
  };

  const mockIdempotencyService = {
    claimLock: vi
      .fn()
      .mockResolvedValue({ claimed: true, record: { id: "lock_1" } }),
    releaseLock: vi.fn().mockResolvedValue(undefined),
  };

  const mockStripeService = {
    createCheckoutSession: vi
      .fn()
      .mockResolvedValue({ id: "cs_123", url: "https://checkout.stripe.com/c/pay/cs_123" }),
    expireCheckoutSession: vi.fn().mockResolvedValue(undefined),
  };

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        SubmissionsService,
        { provide: PrismaClient, useValue: mockPrisma },
        {
          provide: SubmissionEligibilityService,
          useValue: mockEligibilityService,
        },
        { provide: QueueOrderingService, useValue: mockQueueOrderingService },
        { provide: IdempotencyService, useValue: mockIdempotencyService },
        { provide: StripeService, useValue: mockStripeService },
      ],
    }).compile();

    service = module.get<SubmissionsService>(SubmissionsService);
    vi.clearAllMocks();
  });

  it("should block free submission if eligibility fails", async () => {
    mockEligibilityService.getEligibility.mockResolvedValue({
      free: { available: false, reason: "SOME_REASON" },
      priorityTiers: [],
    });

    await expect(
      service.createSubmission(
        "user_1",
        "ls_1",
        {
          sourceTrackId: "tr_1",
          artistIdentityId: "art_1",
        },
        "key1",
      ),
    ).rejects.toThrow(ConflictException);
  });

  it("should create free submission if eligible", async () => {
    mockEligibilityService.getEligibility.mockResolvedValue({
      free: { available: true },
      priorityTiers: [],
    });

    const result = await service.createSubmission(
      "user_1",
      "ls_1",
      {
        sourceTrackId: "tr_1",
        artistIdentityId: "art_1",
      },
      "key2",
    );

    expect(mockPrisma.userLiveSubmissionUsage.upsert).toHaveBeenCalled();
    expect(mockPrisma.submission.create).toHaveBeenCalled();
    expect(mockPrisma.queueEntry.create).toHaveBeenCalled();
    expect(result.submission.id).toBe("sub_1");
  });

  it("should create unpaid priority submission if eligible", async () => {
    mockEligibilityService.getEligibility.mockResolvedValue({
      free: { available: true },
      priorityTiers: [
        {
          tierSnapshotId: "ts_1",
          available: true,
          priorityRank: 5,
          priceCents: 500,
        },
      ],
    });

    const result = await service.createSubmission(
      "user_1",
      "ls_1",
      {
        sourceTrackId: "tr_1",
        artistIdentityId: "art_1",
        tierSnapshotId: "ts_1",
      },
      "key3",
    );

    expect(mockPrisma.submission.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          isPriority: true,
          priorityTierSnapshotId: "ts_1",
          currentQueueStatus: "AWAITING_PAYMENT",
        }),
      }),
    );
    expect(mockPrisma.queueEntry.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: "AWAITING_PAYMENT",
          priorityRank: 5,
        }),
      }),
    );
    expect(mockPrisma.payment.create).toHaveBeenCalled();
    expect(result.checkoutUrl).toBe("https://checkout.stripe.com/c/pay/cs_123");
    expect(result.submission.id).toBe("sub_1");
  });

  it("should reject submission if user does not own track", async () => {
    mockPrisma.track.findUnique.mockResolvedValueOnce({
      id: "tr_other",
      userId: "different_user",
      processingState: "READY",
      storageStatus: "AVAILABLE",
      deletedAt: null,
    });

    await expect(
      service.createSubmission(
        "user_1",
        "ls_1",
        { sourceTrackId: "tr_other", artistIdentityId: "art_1" },
        "key4",
      ),
    ).rejects.toThrow("You can only send songs from your own library.");
  });

  it("should reject submission if track is not ready for playback", async () => {
    mockPrisma.track.findUnique.mockResolvedValueOnce({
      id: "tr_processing",
      userId: "user_1",
      processingState: "PROCESSING",
      storageStatus: "AVAILABLE",
      deletedAt: null,
    });

    await expect(
      service.createSubmission(
        "user_1",
        "ls_1",
        { sourceTrackId: "tr_processing", artistIdentityId: "art_1" },
        "key5",
      ),
    ).rejects.toThrow("This song is still being checked. Try again in a few seconds.");
  });

  it("should reject submission if user does not own artist identity", async () => {
    mockPrisma.artistIdentity.findUnique.mockResolvedValueOnce({
      id: "art_other",
      userId: "different_user",
      artistName: "Impostor",
      deletedAt: null,
    });

    await expect(
      service.createSubmission(
        "user_1",
        "ls_1",
        { sourceTrackId: "tr_1", artistIdentityId: "art_other" },
        "key6",
      ),
    ).rejects.toThrow("You can only send songs as an artist on your own account.");
  });

  it("should reject upgrade if submission is not QUEUED", async () => {
    mockPrisma.submission.findUnique = vi.fn().mockResolvedValueOnce({
      id: "sub_1",
      submittingUserId: "user_1",
      isPriority: false,
      currentQueueStatus: "PLAYING",
      queueEntry: { status: "PLAYING" },
      liveSession: {
        status: "LIVE",
        station: { host: { payoutAccounts: [{ providerAccountId: "acct_1" }] } },
      },
    });

    await expect(
      service.upgradeSubmission("user_1", "sub_1", { tierSnapshotId: "ts_1" }, "upg_1"),
    ).rejects.toThrow("Only songs waiting in the queue can be moved up");
  });

  describe("moving a waiting song up", () => {
    const queuedSong = (overrides: any = {}) => ({
      id: "sub_1",
      submittingUserId: "user_1",
      liveSessionId: "ls_1",
      sourceTrackId: "track_1",
      isPriority: true,
      queueEntry: { status: "QUEUED" },
      priorityTierSnapshot: { id: "ts_10", name: "$10 skip", priceCents: 1000, trackCount: 1 },
      liveSession: {
        status: "LIVE",
        stationId: "st_1",
        hostId: "host_1",
        station: { host: { payoutAccounts: [{ providerAccountId: "acct_1" }] } },
      },
      ...overrides,
    });
    const tiers = {
      free: { available: true, reason: "AVAILABLE", trackCount: 1 },
      priorityTiers: [
        { tierSnapshotId: "ts_10", name: "$10 skip", priceCents: 1000, priorityRank: 1, available: true, reason: "AVAILABLE", trackCount: 1 },
        { tierSnapshotId: "ts_15", name: "$15 skip", priceCents: 1500, priorityRank: 2, available: true, reason: "AVAILABLE", trackCount: 1 },
        { tierSnapshotId: "ts_2for15", name: "2 for $15", priceCents: 1500, priorityRank: 1, available: true, reason: "AVAILABLE", trackCount: 2 },
        { tierSnapshotId: "ts_1030", name: "$10.30", priceCents: 1030, priorityRank: 1, available: true, reason: "AVAILABLE", trackCount: 1 },
      ],
      artistLimits: { maxActive: null, maxTotal: null, activeCount: 0, totalCount: 0, remaining: null, appliesToPaid: false },
    };

    beforeEach(() => {
      (mockPrisma as any).priorityBoost = { createMany: vi.fn(), findFirst: vi.fn().mockResolvedValue(null) };
      (mockPrisma as any).submissionUpgrade = { findFirst: vi.fn().mockResolvedValue(null) };
      (mockPrisma as any).payment.findFirst = vi.fn().mockResolvedValue(null);
    });

    it("prices a move up to a tier on sale from its sale price", async () => {
      mockPrisma.submission.findUnique = vi.fn().mockResolvedValue(
        queuedSong({ isPriority: false, priorityTierSnapshot: null }),
      );
      mockEligibilityService.getEligibility.mockResolvedValue({
        ...tiers,
        priorityTiers: tiers.priorityTiers.map((t) =>
          t.tierSnapshotId === "ts_15" ? { ...t, priceCents: 750, regularPriceCents: 1500, saleEndsAt: "2026-12-18T13:00:00.000Z" } : t,
        ),
      });
      const res = await service.getUpgradeOptions("user_1", "sub_1");
      const option = res.options.find((o) => o.tierSnapshotId === "ts_15")!;
      expect(option.costCents).toBe(750);
      expect(option.regularPriceCents).toBe(1500);
    });

    it("counts a song bought in a skip sale at what was paid, not the full tier price", async () => {
      mockPrisma.submission.findUnique = vi.fn().mockResolvedValue(queuedSong({ bundleId: null, queueEntry: { id: "qe_1", status: "QUEUED" } }));
      (mockPrisma as any).payment.findFirst = vi.fn().mockResolvedValue({
        grossAmountCents: 500,
        submission: { priorityTierSnapshot: { trackCount: 1 } },
      });
      mockEligibilityService.getEligibility.mockResolvedValue(tiers);
      const res = await service.getUpgradeOptions("user_1", "sub_1");
      expect(res.currentTier?.valueCents).toBe(500);
      expect(res.options.find((o) => o.tierSnapshotId === "ts_15")?.costCents).toBe(1000);
    });

    it("counts a moved-up song at its running total", async () => {
      mockPrisma.submission.findUnique = vi.fn().mockResolvedValue(queuedSong({ queueEntry: { id: "qe_1", status: "QUEUED" } }));
      (mockPrisma as any).submissionUpgrade.findFirst = vi.fn().mockResolvedValue({ newTotalPaidCents: 600 });
      mockEligibilityService.getEligibility.mockResolvedValue(tiers);
      const res = await service.getUpgradeOptions("user_1", "sub_1");
      expect(res.currentTier?.valueCents).toBe(600);
    });

    it("offers only one-song tiers worth more, priced as the difference", async () => {
      mockPrisma.submission.findUnique = vi.fn().mockResolvedValue(queuedSong());
      mockEligibilityService.getEligibility.mockResolvedValue(tiers);
      const res = await service.getUpgradeOptions("user_1", "sub_1");
      expect(res.currentTier).toEqual({ tierSnapshotId: "ts_10", name: "$10 skip", valueCents: 1000 });
      expect(res.options.map((o) => [o.tierSnapshotId, o.costCents, o.available])).toEqual([
        ["ts_15", 500, true],
        ["ts_1030", 30, false],
      ]);
      expect(res.options[1].reason).toBe("DIFFERENCE_TOO_SMALL");
    });

    it("charges full price from the free line", async () => {
      mockPrisma.submission.findUnique = vi.fn().mockResolvedValue(
        queuedSong({ isPriority: false, priorityTierSnapshot: null }),
      );
      mockEligibilityService.getEligibility.mockResolvedValue(tiers);
      const res = await service.getUpgradeOptions("user_1", "sub_1");
      expect(res.options.find((o) => o.tierSnapshotId === "ts_15")?.costCents).toBe(1500);
    });

    it("values a song from a multi-song tier at its share", async () => {
      mockPrisma.submission.findUnique = vi.fn().mockResolvedValue(
        queuedSong({ priorityTierSnapshot: { id: "ts_2for15", name: "2 for $15", priceCents: 1500, trackCount: 2 } }),
      );
      mockEligibilityService.getEligibility.mockResolvedValue(tiers);
      const res = await service.getUpgradeOptions("user_1", "sub_1");
      expect(res.options.find((o) => o.tierSnapshotId === "ts_15")?.costCents).toBe(750);
    });

    it("charges only the difference when moving from $10 to $15", async () => {
      mockPrisma.submission.findUnique = vi.fn().mockResolvedValue(queuedSong());
      mockEligibilityService.getEligibility.mockResolvedValue(tiers);
      mockPrisma.livePriorityTierSnapshot.findUnique = vi.fn().mockResolvedValue({ id: "ts_15", priorityTierId: "pt_15" });
      mockPrisma.priorityTierReservation.create = vi.fn();

      const res = await service.upgradeSubmission("user_1", "sub_1", { tierSnapshotId: "ts_15" }, "upg_diff");

      expect(mockStripeService.createCheckoutSession).toHaveBeenCalledWith(
        expect.objectContaining({
          amountCents: 500,
          connectedAccountId: "acct_1",
          metadata: expect.objectContaining({ creditCents: "1000", previousTierSnapshotId: "ts_10", tierPriceCents: "1500" }),
        }),
      );
      expect(mockPrisma.payment.create.mock.calls.at(-1)[0].data.grossAmountCents).toBe(500);
      expect(res.amountCents).toBe(500);
    });

    it("refuses a tier that isn't above the current one", async () => {
      mockPrisma.submission.findUnique = vi.fn().mockResolvedValue(
        queuedSong({ priorityTierSnapshot: { id: "ts_15", name: "$15 skip", priceCents: 1500, trackCount: 1 } }),
      );
      mockEligibilityService.getEligibility.mockResolvedValue(tiers);
      await expect(
        service.upgradeSubmission("user_1", "sub_1", { tierSnapshotId: "ts_10" }, "upg_down"),
      ).rejects.toThrow("Pick a tier above");
    });
  });

  it("should reject submission if the host blocked this user", async () => {
    mockPrisma.stationBlockedUser.findUnique.mockResolvedValueOnce({ stationId: "st_1", blockedUserId: "user_1" });
    await expect(
      service.createSubmission("user_1", "ls_1", { sourceTrackId: "track_1" } as any, "idem_blocked"),
    ).rejects.toThrow("isn't accepting submissions");
    expect(mockPrisma.submission.create).not.toHaveBeenCalled();
  });

  describe("multi-song tiers and per-artist limits", () => {
    const tierEligibility = (overrides: any = {}) => ({
      free: { available: true, reason: "AVAILABLE", trackCount: 1 },
      priorityTiers: [
        { tierSnapshotId: "ts_1", available: true, reason: "AVAILABLE", name: "2 for $15", priceCents: 1500, priorityRank: 5, trackCount: 2 },
      ],
      artistLimits: { maxActive: null, maxTotal: null, activeCount: 0, totalCount: 0, remaining: null },
      ...overrides,
    });
    const trackById = () =>
      mockPrisma.track.findUnique.mockImplementation(async ({ where }: any) => ({
        id: where.id,
        userId: "user_1",
        songName: `Song ${where.id}`,
        albumName: null,
        explicitContent: false,
        releaseDate: null,
        sourceType: "DIRECT_UPLOAD",
        playbackCapability: "NATIVE_AUDIO",
        durationSeconds: 180,
        processingState: "READY",
        deletedAt: null,
      }));

    it("creates every song under one payment for a multi-song tier", async () => {
      trackById();
      mockEligibilityService.getEligibility.mockResolvedValue(tierEligibility());

      const res = await service.createSubmission(
        "user_1",
        "ls_1",
        { sourceTrackId: "track_a", additionalTrackIds: ["track_b"], tierSnapshotId: "ts_1" },
        "idem_bundle",
      );

      expect(mockStripeService.createCheckoutSession).toHaveBeenCalledTimes(1);
      const checkout = mockStripeService.createCheckoutSession.mock.calls[0][0];
      expect(checkout.amountCents).toBe(1500);
      expect(checkout.description).toContain("Song track_a");
      expect(checkout.description).toContain("Song track_b");
      expect(mockPrisma.payment.create).toHaveBeenCalledTimes(1);
      expect(mockPrisma.submission.create).toHaveBeenCalledTimes(2);
      expect(mockPrisma.queueEntry.create).toHaveBeenCalledTimes(2);
      const [first, second] = mockPrisma.submission.create.mock.calls.map((c: any) => c[0].data);
      expect(first.sourceTrackId).toBe("track_a");
      expect(second.sourceTrackId).toBe("track_b");
      // Both share the bundle id, which is the first song's id (the one the payment points at)
      expect(first.bundleId).toBe(first.id);
      expect(second.bundleId).toBe(first.id);
      expect(mockPrisma.payment.create.mock.calls[0][0].data.submissionId).toBe(first.id);
      expect(res.checkoutUrl).toBe("https://checkout.stripe.com/c/pay/cs_123");
      // Saved against the checkout page; its metadata carries our payment id
      const payment = mockPrisma.payment.create.mock.calls[0][0].data;
      expect(payment.providerPaymentId).toBe("cs_123");
      expect(checkout.metadata.paymentId).toBe(payment.id);
    });

    it("rejects more songs than the tier includes", async () => {
      trackById();
      mockEligibilityService.getEligibility.mockResolvedValue(tierEligibility());
      await expect(
        service.createSubmission(
          "user_1",
          "ls_1",
          { sourceTrackId: "track_a", additionalTrackIds: ["track_b", "track_c"], tierSnapshotId: "ts_1" },
          "idem_too_many",
        ),
      ).rejects.toThrow("includes 2 songs");
      expect(mockStripeService.createCheckoutSession).not.toHaveBeenCalled();
    });

    it("rejects the same song twice in one purchase", async () => {
      await expect(
        service.createSubmission(
          "user_1",
          "ls_1",
          { sourceTrackId: "track_a", additionalTrackIds: ["track_a"], tierSnapshotId: "ts_1" },
          "idem_dupe",
        ),
      ).rejects.toThrow("only once");
    });

    it("rejects several songs on the free line", async () => {
      await expect(
        service.createSubmission("user_1", "ls_1", { sourceTrackId: "track_a", additionalTrackIds: ["track_b"] }, "idem_free_many"),
      ).rejects.toThrow("one song at a time");
    });

    it("won't take more songs than the host's per-artist limit leaves", async () => {
      trackById();
      mockEligibilityService.getEligibility.mockResolvedValue(
        tierEligibility({
          artistLimits: { maxActive: 3, maxTotal: null, activeCount: 2, totalCount: 2, remaining: 1, appliesToPaid: true },
        }),
      );
      await expect(
        service.createSubmission(
          "user_1",
          "ls_1",
          { sourceTrackId: "track_a", additionalTrackIds: ["track_b"], tierSnapshotId: "ts_1" },
          "idem_limit",
        ),
      ).rejects.toThrow("1 more song right now");
      expect(mockStripeService.createCheckoutSession).not.toHaveBeenCalled();
    });

    it("lets paid songs past the limit when the host doesn't count them", async () => {
      trackById();
      mockEligibilityService.getEligibility.mockResolvedValue(
        tierEligibility({
          artistLimits: { maxActive: 3, maxTotal: null, activeCount: 3, totalCount: 3, remaining: 0, appliesToPaid: false },
        }),
      );
      await service.createSubmission(
        "user_1",
        "ls_1",
        { sourceTrackId: "track_a", additionalTrackIds: ["track_b"], tierSnapshotId: "ts_1" },
        "idem_paid_skips",
      );
      expect(mockPrisma.submission.create).toHaveBeenCalledTimes(2);
    });
  });

  describe("a song that's already waiting in the queue", () => {
    const waitingCopy = (overrides: any = {}) => ({
      id: "qe_old",
      status: "QUEUED",
      priorityRank: 0,
      submissionId: "sub_old",
      submission: { sourceTrackId: "track_a", trackSnapshot: { songName: "Old Song" } },
      ...overrides,
    });
    const tiers = {
      free: { available: false, reason: "ACTIVE_FREE_LIMIT_REACHED", trackCount: 1 },
      priorityTiers: [
        { tierSnapshotId: "ts_skip", name: "Skip", priceCents: 1000, priorityRank: 1, available: true, reason: "AVAILABLE", trackCount: 1 },
        { tierSnapshotId: "ts_two", name: "2 for $15", priceCents: 1500, priorityRank: 1, available: true, reason: "AVAILABLE", trackCount: 2 },
      ],
      artistLimits: { maxActive: null, maxTotal: null, activeCount: 0, totalCount: 0, remaining: null, appliesToPaid: false },
    };
    const tierRows: Record<string, any> = {
      ts_skip: { id: "ts_skip", name: "Skip", priorityRank: 1, trackCount: 1, priorityTierId: "pt_skip" },
      ts_two: { id: "ts_two", name: "2 for $15", priorityRank: 1, trackCount: 2, priorityTierId: "pt_two" },
    };

    beforeEach(() => {
      mockPrisma.track.findUnique.mockImplementation(async ({ where }: any) => ({
        id: where.id,
        userId: "user_1",
        songName: `Song ${where.id}`,
        albumName: null,
        explicitContent: false,
        releaseDate: null,
        sourceType: "DIRECT_UPLOAD",
        playbackCapability: "NATIVE_AUDIO",
        durationSeconds: 180,
        processingState: "READY",
        deletedAt: null,
      }));
      mockPrisma.livePriorityTierSnapshot.findUnique = vi.fn(async ({ where }: any) => tierRows[where.id] ?? null);
      mockEligibilityService.getEligibility.mockResolvedValue(tiers);
      (mockPrisma as any).priorityBoost = { createMany: vi.fn() };
      mockPrisma.priorityTierReservation.create = vi.fn();
    });

    afterEach(() => {
      mockPrisma.queueEntry.findMany = vi.fn().mockResolvedValue([]);
    });

    it("won't add it to the free line a second time", async () => {
      mockPrisma.queueEntry.findMany = vi.fn().mockResolvedValue([waitingCopy()]);
      await expect(
        service.createSubmission("user_1", "ls_1", { sourceTrackId: "track_a" }, "idem_dup_free"),
      ).rejects.toThrow("already waiting");
      expect(mockPrisma.submission.create).not.toHaveBeenCalled();
    });

    it("moves the free-line copy up when they pay for a skip, instead of adding a paid copy", async () => {
      mockPrisma.queueEntry.findMany = vi.fn().mockResolvedValue([waitingCopy()]);
      mockPrisma.submission.findUnique = vi.fn().mockResolvedValue({
        id: "sub_old",
        submittingUserId: "user_1",
        liveSessionId: "ls_1",
        sourceTrackId: "track_a",
        isPriority: false,
        priorityTierSnapshot: null,
        queueEntry: { id: "qe_old", status: "QUEUED" },
        liveSession: {
          status: "LIVE",
          stationId: "st_1",
          hostId: "host_1",
          station: { stationName: "Emerald", host: { payoutAccounts: [{ providerAccountId: "acct_1" }] } },
        },
      });

      const res = await service.createSubmission(
        "user_1",
        "ls_1",
        { sourceTrackId: "track_a", tierSnapshotId: "ts_skip" },
        "idem_dup_paid",
      );

      expect(mockPrisma.submission.create).not.toHaveBeenCalled();
      expect(mockPrisma.queueEntry.create).not.toHaveBeenCalled();
      const checkout = mockStripeService.createCheckoutSession.mock.calls[0][0];
      expect(checkout.amountCents).toBe(1000);
      expect(checkout.metadata.upgradeSubmissionId).toBe("sub_old");
      expect(mockPrisma.payment.create.mock.calls[0][0].data.submissionId).toBe("sub_old");
      expect(res.movedQueueEntryId).toBe("qe_old");
      expect(res.checkoutUrl).toBe("https://checkout.stripe.com/c/pay/cs_123");
    });

    it("refuses a tier the song is already in", async () => {
      mockPrisma.queueEntry.findMany = vi.fn().mockResolvedValue([waitingCopy({ priorityRank: 1 })]);
      await expect(
        service.createSubmission("user_1", "ls_1", { sourceTrackId: "track_a", tierSnapshotId: "ts_skip" }, "idem_dup_same"),
      ).rejects.toThrow("already waiting in Skip");
      expect(mockStripeService.createCheckoutSession).not.toHaveBeenCalled();
    });

    it("refuses a song that's playing now", async () => {
      mockPrisma.queueEntry.findMany = vi.fn().mockResolvedValue([waitingCopy({ status: "PLAYING" })]);
      await expect(
        service.createSubmission("user_1", "ls_1", { sourceTrackId: "track_a", tierSnapshotId: "ts_skip" }, "idem_dup_playing"),
      ).rejects.toThrow("in the host's player");
    });

    it("in a multi-song purchase, moves the waiting song as a slot and adds only the new one", async () => {
      mockPrisma.queueEntry.findMany = vi.fn().mockResolvedValue([waitingCopy()]);
      await service.createSubmission(
        "user_1",
        "ls_1",
        { sourceTrackId: "track_a", additionalTrackIds: ["track_b"], tierSnapshotId: "ts_two" },
        "idem_dup_bundle",
      );
      expect(mockPrisma.submission.create).toHaveBeenCalledTimes(1);
      expect(mockPrisma.submission.create.mock.calls[0][0].data.sourceTrackId).toBe("track_b");
      const boosts = (mockPrisma as any).priorityBoost.createMany.mock.calls[0][0].data;
      expect(boosts).toHaveLength(1);
      expect(boosts[0]).toMatchObject({ kind: "QUEUE_PICK", targetQueueEntryId: "qe_old" });
    });
  });

  describe("backing out of Stripe's checkout page", () => {
    it("closes an unpaid checkout so the songs leave the queue", async () => {
      (mockPrisma.payment as any).findUnique = vi.fn().mockResolvedValue({
        id: "pay_1",
        payingUserId: "user_1",
        status: "CREATED",
        providerPaymentId: "cs_abc",
      });
      expect(await service.cancelCheckout("user_1", "pay_1")).toEqual({ cancelled: true });
      expect(mockStripeService.expireCheckoutSession).toHaveBeenCalledWith("cs_abc");
    });

    it("leaves paid payments alone and hides other people's", async () => {
      (mockPrisma.payment as any).findUnique = vi.fn().mockResolvedValue({
        id: "pay_1",
        payingUserId: "user_1",
        status: "SETTLED",
        providerPaymentId: "pi_abc",
      });
      expect(await service.cancelCheckout("user_1", "pay_1")).toEqual({ cancelled: false });
      await expect(service.cancelCheckout("someone_else", "pay_1")).rejects.toThrow("Payment not found");
      expect(mockStripeService.expireCheckoutSession).not.toHaveBeenCalled();
    });
  });
});
