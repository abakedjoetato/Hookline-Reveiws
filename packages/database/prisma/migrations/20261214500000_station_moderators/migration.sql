-- People a host trusts to help run their queue
CREATE TABLE "station_moderators" (
    "id" UUID NOT NULL,
    "stationId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "station_moderators_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "station_moderators_stationId_userId_key" ON "station_moderators"("stationId", "userId");
CREATE INDEX "station_moderators_userId_idx" ON "station_moderators"("userId");
ALTER TABLE "station_moderators" ADD CONSTRAINT "station_moderators_stationId_fkey" FOREIGN KEY ("stationId") REFERENCES "stations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "station_moderators" ADD CONSTRAINT "station_moderators_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
