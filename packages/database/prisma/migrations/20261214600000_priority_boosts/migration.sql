-- Multi-song priority slots used on a queued song or a random free-line song
CREATE TYPE "PriorityBoostKind" AS ENUM ('QUEUE_PICK', 'RANDOM_FREE_LINE');
CREATE TYPE "PriorityBoostStatus" AS ENUM ('PENDING', 'APPLIED', 'SKIPPED');

CREATE TABLE "priority_boosts" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "liveSessionId" UUID NOT NULL,
    "tierSnapshotId" UUID NOT NULL,
    "buyerUserId" UUID NOT NULL,
    "kind" "PriorityBoostKind" NOT NULL,
    "targetQueueEntryId" UUID,
    "appliedQueueEntryId" UUID,
    "status" "PriorityBoostStatus" NOT NULL DEFAULT 'PENDING',
    "skipReason" VARCHAR(120),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "appliedAt" TIMESTAMP(3),
    CONSTRAINT "priority_boosts_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "priority_boosts_paymentId_idx" ON "priority_boosts"("paymentId");
