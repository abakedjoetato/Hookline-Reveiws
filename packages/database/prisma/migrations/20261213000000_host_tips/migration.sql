-- Tips: viewers paying a host directly, kept apart from submission payments
CREATE TYPE "TipStatus" AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED', 'REFUNDED');

CREATE TABLE "tips" (
    "id" UUID NOT NULL,
    "stationId" UUID NOT NULL,
    "hostUserId" UUID NOT NULL,
    "tipperUserId" UUID,
    "tipperName" VARCHAR(80) NOT NULL,
    "message" VARCHAR(200),
    "amountCents" INTEGER NOT NULL,
    "hostAllocationCents" INTEGER NOT NULL,
    "platformAllocationCents" INTEGER NOT NULL,
    "refundedCents" INTEGER NOT NULL DEFAULT 0,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "status" "TipStatus" NOT NULL DEFAULT 'PENDING',
    "providerCheckoutId" TEXT,
    "providerPaymentId" TEXT,
    "liveSessionId" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "succeededAt" TIMESTAMP(3),

    CONSTRAINT "tips_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "tips_providerCheckoutId_key" ON "tips"("providerCheckoutId");
CREATE UNIQUE INDEX "tips_providerPaymentId_key" ON "tips"("providerPaymentId");
CREATE INDEX "tips_hostUserId_status_createdAt_idx" ON "tips"("hostUserId", "status", "createdAt");

ALTER TABLE "tips" ADD CONSTRAINT "tips_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "stations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tips" ADD CONSTRAINT "tips_hostUserId_fkey" FOREIGN KEY ("hostUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "tips" ADD CONSTRAINT "tips_tipperUserId_fkey" FOREIGN KEY ("tipperUserId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
