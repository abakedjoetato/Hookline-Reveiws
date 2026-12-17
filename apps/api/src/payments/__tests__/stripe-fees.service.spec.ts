import { describe, it, expect, vi, beforeEach } from "vitest";
import { StripeFeesService } from "../stripe-fees.service";

describe("StripeFeesService", () => {
  const prisma = {
    payment: { findUnique: vi.fn(), update: vi.fn(), findMany: vi.fn() },
    paymentAllocation: { updateMany: vi.fn() },
    tip: { findUnique: vi.fn(), update: vi.fn(), findMany: vi.fn() },
  };
  const stripe = { getProcessingFeeCents: vi.fn() };
  let service: StripeFeesService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new StripeFeesService(prisma as any, stripe as any);
  });

  it("saves the fee on a song payment and the site's net on its allocation", async () => {
    stripe.getProcessingFeeCents.mockResolvedValue(59);
    prisma.payment.findUnique.mockResolvedValue({ id: "pay_1", platformAllocationCents: 150 });
    expect(await service.recordFee("pi_1")).toBe(true);
    expect(prisma.payment.update).toHaveBeenCalledWith({ where: { id: "pay_1" }, data: { processorFeeCents: 59 } });
    expect(prisma.paymentAllocation.updateMany).toHaveBeenCalledWith({
      where: { paymentId: "pay_1" },
      data: { stripeFeeAmountCents: 59, platformNetAmountCents: 91 },
    });
  });

  it("saves the fee on a tip", async () => {
    stripe.getProcessingFeeCents.mockResolvedValue(45);
    prisma.payment.findUnique.mockResolvedValue(null);
    prisma.tip.findUnique.mockResolvedValue({ id: "tip_1" });
    expect(await service.recordFee("pi_2")).toBe(true);
    expect(prisma.tip.update).toHaveBeenCalledWith({ where: { id: "tip_1" }, data: { processorFeeCents: 45 } });
  });

  it("leaves the fee empty while Stripe hasn't settled it, and skips intents Stripe can't find", async () => {
    stripe.getProcessingFeeCents.mockResolvedValueOnce(null);
    expect(await service.recordFee("pi_3")).toBe(false);
    stripe.getProcessingFeeCents.mockRejectedValueOnce(new Error("No such payment_intent"));
    expect(await service.recordFee("pi_4")).toBe(false);
    expect(await service.recordFee("pi_4")).toBe(false);
    expect(stripe.getProcessingFeeCents).toHaveBeenCalledTimes(2);
    expect(prisma.payment.update).not.toHaveBeenCalled();
  });

  it("fills in missing fees for past payments and tips", async () => {
    prisma.payment.findMany.mockResolvedValue([{ providerPaymentId: "pi_a" }]);
    prisma.tip.findMany.mockResolvedValue([{ providerPaymentId: "pi_b" }]);
    stripe.getProcessingFeeCents.mockResolvedValue(30);
    prisma.payment.findUnique.mockImplementation(({ where }: any) =>
      where.providerPaymentId === "pi_a" ? { id: "pay_a", platformAllocationCents: 150 } : null,
    );
    prisma.tip.findUnique.mockResolvedValue({ id: "tip_b" });
    expect(await service.fillMissingFees()).toBe(2);
  });
});
