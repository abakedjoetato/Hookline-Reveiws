-- Collab lives: hosts share one queue and split its money at percentages they agree to.
-- Additive only: three new tables; nothing existing changes.
CREATE TABLE "collab_lives" (
    "id" UUID NOT NULL,
    "leadStationId" UUID NOT NULL,
    "leadSessionId" UUID NOT NULL,
    "createdByUserId" UUID NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "collab_lives_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "collab_lives_leadSessionId_status_idx" ON "collab_lives"("leadSessionId", "status");
CREATE INDEX "collab_lives_leadStationId_status_idx" ON "collab_lives"("leadStationId", "status");

CREATE TABLE "collab_members" (
    "id" UUID NOT NULL,
    "collabId" UUID NOT NULL,
    "stationId" UUID NOT NULL,
    "hostId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "isLead" BOOLEAN NOT NULL DEFAULT false,
    "sharePercent" INTEGER NOT NULL,
    "status" VARCHAR(16) NOT NULL DEFAULT 'INVITED',
    "payoutAccountId" VARCHAR(64),
    "respondedAt" TIMESTAMP(3),

    CONSTRAINT "collab_members_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "collab_members_collabId_stationId_key" ON "collab_members"("collabId", "stationId");
CREATE INDEX "collab_members_stationId_status_idx" ON "collab_members"("stationId", "status");
ALTER TABLE "collab_members" ADD CONSTRAINT "collab_members_collabId_fkey" FOREIGN KEY ("collabId") REFERENCES "collab_lives"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "collab_transfers" (
    "id" UUID NOT NULL,
    "paymentId" UUID NOT NULL,
    "collabId" UUID NOT NULL,
    "memberId" UUID NOT NULL,
    "hostId" UUID NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "reversedCents" INTEGER NOT NULL DEFAULT 0,
    "destination" VARCHAR(64) NOT NULL,
    "providerTransferId" VARCHAR(64),
    "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    "error" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sentAt" TIMESTAMP(3),

    CONSTRAINT "collab_transfers_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "collab_transfers_paymentId_memberId_key" ON "collab_transfers"("paymentId", "memberId");
CREATE INDEX "collab_transfers_collabId_idx" ON "collab_transfers"("collabId");
