-- Trusted hosts ("Top Host"): earned, or set permanently by an admin
CREATE TYPE "HostTrustOverride" AS ENUM ('AUTO', 'ALWAYS', 'NEVER');
ALTER TABLE "host_profiles"
  ADD COLUMN "trustOverride" "HostTrustOverride" NOT NULL DEFAULT 'AUTO',
  ADD COLUMN "trustOverrideSetAt" TIMESTAMP(3),
  ADD COLUMN "trustOverrideSetById" UUID;

-- Listener ratings of hosts, in half stars (1..10)
CREATE TABLE "host_ratings" (
  "id" UUID NOT NULL,
  "hostProfileId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "halfStars" INTEGER NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "host_ratings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "host_ratings_halfStars_check" CHECK ("halfStars" BETWEEN 1 AND 10)
);
CREATE UNIQUE INDEX "host_ratings_hostProfileId_userId_key" ON "host_ratings"("hostProfileId", "userId");
CREATE INDEX "host_ratings_hostProfileId_idx" ON "host_ratings"("hostProfileId");
ALTER TABLE "host_ratings" ADD CONSTRAINT "host_ratings_hostProfileId_fkey"
  FOREIGN KEY ("hostProfileId") REFERENCES "host_profiles"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "host_ratings" ADD CONSTRAINT "host_ratings_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Site-wide Weekly Top 3, saved when each week ends
CREATE TABLE "weekly_chart_entries" (
  "id" UUID NOT NULL,
  "periodKey" TEXT NOT NULL,
  "periodStart" TIMESTAMP(3) NOT NULL,
  "rank" INTEGER NOT NULL,
  "trackId" UUID NOT NULL,
  "ownerUserId" UUID,
  "artistIdentityId" UUID,
  "songName" TEXT NOT NULL,
  "artistName" TEXT NOT NULL,
  "qualifyingPlayCount" INTEGER NOT NULL,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "weekly_chart_entries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "weekly_chart_entries_periodKey_rank_key" ON "weekly_chart_entries"("periodKey", "rank");
CREATE INDEX "weekly_chart_entries_ownerUserId_idx" ON "weekly_chart_entries"("ownerUserId");

-- Optional Discord invite shown as a button on the station page
ALTER TABLE "stations" ADD COLUMN "discordUrl" TEXT;
