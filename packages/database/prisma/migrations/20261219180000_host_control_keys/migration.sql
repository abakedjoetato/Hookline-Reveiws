-- Control keys: let a host's Stream Deck (or another button box) press Next,
-- Played, Skip and open or close submissions. Only a hash of each key is kept.
-- Additive only: a new table; nothing existing changes.
CREATE TABLE "host_control_keys" (
    "id" UUID NOT NULL,
    "stationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "keyHash" VARCHAR(64) NOT NULL,
    "lastFour" VARCHAR(4) NOT NULL,
    "label" VARCHAR(40) NOT NULL DEFAULT 'Stream Deck',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "host_control_keys_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "host_control_keys_keyHash_key" ON "host_control_keys"("keyHash");
CREATE INDEX "host_control_keys_stationId_idx" ON "host_control_keys"("stationId");
