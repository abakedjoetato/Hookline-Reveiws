-- One-off shows ("events"): a set date, plus an optional description and poster
ALTER TABLE "station_schedule_slots" ADD COLUMN "oneOffDate" VARCHAR(10);
ALTER TABLE "station_schedule_slots" ADD COLUMN "description" VARCHAR(500);
ALTER TABLE "station_schedule_slots" ADD COLUMN "posterImageKey" TEXT;
