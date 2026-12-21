-- Sound check (beta): admin-granted per host; one check per uploaded file.
-- Additive only: three new nullable/defaulted columns and one new table.
ALTER TABLE "host_profiles" ADD COLUMN "soundCheckEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "host_profiles" ADD COLUMN "soundCheckSetAt" TIMESTAMP(3);
ALTER TABLE "host_profiles" ADD COLUMN "soundCheckSetById" UUID;

CREATE TABLE "track_sound_checks" (
    "id" UUID NOT NULL,
    "mediaVersionId" UUID NOT NULL,
    "trackId" UUID NOT NULL,
    "status" VARCHAR(12) NOT NULL,
    "detectorVersion" INTEGER NOT NULL,
    "durationSeconds" DOUBLE PRECISION,
    "summary" JSONB,
    "defects" JSONB,
    "error" VARCHAR(300),
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "track_sound_checks_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "track_sound_checks_mediaVersionId_key" ON "track_sound_checks"("mediaVersionId");
CREATE INDEX "track_sound_checks_trackId_idx" ON "track_sound_checks"("trackId");
