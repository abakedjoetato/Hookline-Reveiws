-- Follows, in-app notifications, and weekly host schedules
CREATE TYPE "NotificationKind" AS ENUM ('WENT_LIVE', 'SCHEDULE_REMINDER');

CREATE TABLE "station_follows" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "stationId" UUID NOT NULL,
    "emailAlerts" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "station_follows_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "station_follows_userId_stationId_key" ON "station_follows"("userId", "stationId");
CREATE INDEX "station_follows_stationId_idx" ON "station_follows"("stationId");
ALTER TABLE "station_follows" ADD CONSTRAINT "station_follows_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "station_follows" ADD CONSTRAINT "station_follows_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "stations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "user_notifications" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "kind" "NotificationKind" NOT NULL,
    "stationId" UUID,
    "title" VARCHAR(120) NOT NULL,
    "body" VARCHAR(240) NOT NULL,
    "url" VARCHAR(240) NOT NULL,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "user_notifications_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "user_notifications_userId_createdAt_idx" ON "user_notifications"("userId", "createdAt");
ALTER TABLE "user_notifications" ADD CONSTRAINT "user_notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "station_schedule_slots" (
    "id" UUID NOT NULL,
    "stationId" UUID NOT NULL,
    "dayOfWeek" INTEGER NOT NULL,
    "startMinute" INTEGER NOT NULL,
    "durationMinutes" INTEGER NOT NULL,
    "timeZone" VARCHAR(64) NOT NULL,
    "title" VARCHAR(60),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastReminderFor" TIMESTAMP(3),
    CONSTRAINT "station_schedule_slots_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "station_schedule_slots_stationId_idx" ON "station_schedule_slots"("stationId");
ALTER TABLE "station_schedule_slots" ADD CONSTRAINT "station_schedule_slots_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "stations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
