-- AI music flags: Modulate's check of each uploaded song file, made once per file.
-- Additive only.
CREATE TYPE "AiMusicCheckStatus" AS ENUM ('CHECKED', 'FAILED');
CREATE TYPE "AiMusicFlag" AS ENUM ('HUMAN', 'AI_GENERATED', 'AI_VOCAL', 'AI_INSTRUMENTAL');

CREATE TABLE "track_ai_music_checks" (
    "id" UUID NOT NULL,
    "mediaVersionId" UUID NOT NULL,
    "trackId" UUID NOT NULL,
    "sha256Hash" TEXT,
    "status" "AiMusicCheckStatus" NOT NULL,
    "flag" "AiMusicFlag",
    "primaryVerdict" VARCHAR(40),
    "vocalPercentage" DOUBLE PRECISION,
    "vocalAiPercentage" DOUBLE PRECISION,
    "instrumentalPercentage" DOUBLE PRECISION,
    "instrumentalAiPercentage" DOUBLE PRECISION,
    "error" VARCHAR(300),
    "checkedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "track_ai_music_checks_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "track_ai_music_checks_mediaVersionId_key" ON "track_ai_music_checks"("mediaVersionId");
CREATE INDEX "track_ai_music_checks_trackId_idx" ON "track_ai_music_checks"("trackId");
CREATE INDEX "track_ai_music_checks_sha256Hash_idx" ON "track_ai_music_checks"("sha256Hash");
