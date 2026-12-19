-- Song alerts in the bell: up next, playing, played, skipped.
-- Additive only: new enum values and a nullable column; no existing rows change.
ALTER TYPE "NotificationKind" ADD VALUE IF NOT EXISTS 'SONG_UP_NEXT';
ALTER TYPE "NotificationKind" ADD VALUE IF NOT EXISTS 'SONG_PLAYING';
ALTER TYPE "NotificationKind" ADD VALUE IF NOT EXISTS 'SONG_PLAYED';
ALTER TYPE "NotificationKind" ADD VALUE IF NOT EXISTS 'SONG_SKIPPED';

-- The queue entry a song alert is about, so each alert is sent once
ALTER TABLE "user_notifications" ADD COLUMN "refId" UUID;
CREATE UNIQUE INDEX "user_notifications_userId_kind_refId_key" ON "user_notifications"("userId", "kind", "refId");
