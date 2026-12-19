-- Pass the queue: a host offers their waiting free-line songs to another live host.
-- Additive only: a new table; nothing existing changes.
CREATE TABLE "queue_passes" (
    "id" UUID NOT NULL,
    "fromSessionId" UUID NOT NULL,
    "fromStationId" UUID NOT NULL,
    "toStationId" UUID NOT NULL,
    "toSessionId" UUID,
    "status" VARCHAR(16) NOT NULL DEFAULT 'PENDING',
    "songCount" INTEGER NOT NULL DEFAULT 0,
    "movedCount" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "respondedAt" TIMESTAMP(3),

    CONSTRAINT "queue_passes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "queue_passes_toStationId_status_idx" ON "queue_passes"("toStationId", "status");
CREATE INDEX "queue_passes_fromStationId_status_idx" ON "queue_passes"("fromStationId", "status");
