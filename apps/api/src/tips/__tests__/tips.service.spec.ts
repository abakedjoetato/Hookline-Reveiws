import { describe, it, expect, vi, beforeEach } from "vitest";
import { TipsService, GUEST_TIPPER_NAME } from "../tips.service";

const station = {
  id: "st_1",
  slug: "emerald",
  stationName: "Emerald",
  host: { userId: "host_user", payoutAccounts: [{ chargesEnabled: true, providerAccountId: "acct_1" }] },
};

describe("Tipping a host", () => {
  let prisma: any;
  let stripe: any;
  let service: TipsService;

  beforeEach(() => {
    prisma = {
      station: { findFirst: vi.fn().mockResolvedValue(station) },
      stripePlatformConfiguration: { findFirst: vi.fn().mockResolvedValue({ isPaymentsEnabled: true }) },
      paymentEmergencyControl: { findFirst: vi.fn().mockResolvedValue(null) },
      user: { findUnique: vi.fn().mockResolvedValue({ email: "fan@x.com", displayName: "Jamie", username: "jamie" }) },
      liveSession: { findFirst: vi.fn().mockResolvedValue(null) },
      tip: { create: vi.fn(), update: vi.fn(), findUnique: vi.fn() },
    };
    stripe = {
      createCheckoutSession: vi.fn().mockResolvedValue({ id: "cs_1", url: "https://checkout.stripe.com/x" }),
      expireCheckoutSession: vi.fn(),
    };
    service = new TipsService(prisma, stripe);
  });

  it("shows a signed-in tipper by name, with their note, even when the host is offline", async () => {
    const res = await service.createTip("fan_user", "Emerald", { amountCents: 500, message: "  Great show!  " });
    expect(res.checkoutUrl).toContain("checkout.stripe.com");
    expect(prisma.tip.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        tipperUserId: "fan_user",
        tipperName: "Jamie",
        message: "Great show!",
        liveSessionId: null,
        hostAllocationCents: 425,
        platformAllocationCents: 75,
      }),
    });
    expect(stripe.createCheckoutSession).toHaveBeenCalledWith(
      expect.objectContaining({ connectedAccountId: "acct_1", metadata: expect.objectContaining({ kind: "tip", userId: "fan_user" }) }),
    );
  });

  it("lets guests tip; the host sees 'A Fan'", async () => {
    await service.createTip(null, "emerald", { amountCents: 1000 });
    expect(prisma.user.findUnique).not.toHaveBeenCalled();
    expect(prisma.tip.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ tipperUserId: null, tipperName: GUEST_TIPPER_NAME, message: null }),
    });
    expect(GUEST_TIPPER_NAME).toBe("A Fan");
    const meta = stripe.createCheckoutSession.mock.calls[0][0].metadata;
    expect(meta.userId).toBeUndefined();
  });

  it("records the broadcast when the host is live", async () => {
    prisma.liveSession.findFirst.mockResolvedValue({ id: "ls_9" });
    await service.createTip(null, "emerald", { amountCents: 300 });
    expect(prisma.tip.create).toHaveBeenCalledWith({ data: expect.objectContaining({ liveSessionId: "ls_9" }) });
  });

  it("refuses self-tips and hosts who can't take payments", async () => {
    await expect(service.createTip("host_user", "emerald", { amountCents: 500 })).rejects.toThrow("own station");
    prisma.station.findFirst.mockResolvedValue({ ...station, host: { ...station.host, payoutAccounts: [] } });
    await expect(service.createTip(null, "emerald", { amountCents: 500 })).rejects.toThrow("can't receive tips");
  });

  it("closes an unpaid checkout for guests and the tipper, not for other people", async () => {
    prisma.tip.findUnique.mockResolvedValue({ id: "t1", tipperUserId: null, status: "PENDING", providerCheckoutId: "cs_1" });
    expect(await service.cancelTip(null, "t1")).toEqual({ cancelled: true });

    prisma.tip.findUnique.mockResolvedValue({ id: "t2", tipperUserId: "fan_user", status: "PENDING", providerCheckoutId: "cs_2" });
    await expect(service.cancelTip("someone_else", "t2")).rejects.toThrow("not found");
    expect(await service.cancelTip("fan_user", "t2")).toEqual({ cancelled: true });
  });
});

describe("When Stripe's checkout page can't be opened", () => {
  it("marks the tip failed and says nobody was charged", async () => {
    const prisma: any = {
      station: { findFirst: vi.fn().mockResolvedValue(station) },
      stripePlatformConfiguration: { findFirst: vi.fn().mockResolvedValue({ isPaymentsEnabled: true }) },
      paymentEmergencyControl: { findFirst: vi.fn().mockResolvedValue(null) },
      user: { findUnique: vi.fn() },
      liveSession: { findFirst: vi.fn().mockResolvedValue(null) },
      tip: { create: vi.fn(), update: vi.fn().mockResolvedValue({}) },
    };
    const stripe: any = { createCheckoutSession: vi.fn().mockRejectedValue(new Error("connection")) };
    const service = new TipsService(prisma, stripe);
    await expect(service.createTip(null, "emerald", { amountCents: 500 })).rejects.toThrow("weren't charged");
    expect(prisma.tip.update).toHaveBeenCalledWith({ where: { id: expect.any(String) }, data: { status: "FAILED" } });
  });
});
