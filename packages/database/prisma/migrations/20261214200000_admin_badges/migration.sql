-- Admin artwork for built-in badges (default design shows without one)
CREATE TABLE "badge_artworks" (
  "badgeKey" TEXT NOT NULL,
  "imageKey" TEXT NOT NULL,
  "updatedById" UUID,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "badge_artworks_pkey" PRIMARY KEY ("badgeKey")
);

-- Custom badges made by admins and awarded by hand
CREATE TYPE "BadgeAudience" AS ENUM ('ARTIST', 'HOST', 'ANY');
CREATE TABLE "custom_badges" (
  "id" UUID NOT NULL,
  "name" VARCHAR(40) NOT NULL,
  "description" VARCHAR(160) NOT NULL,
  "imageKey" TEXT,
  "audience" "BadgeAudience" NOT NULL DEFAULT 'ANY',
  "createdById" UUID,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "archivedAt" TIMESTAMP(3),
  CONSTRAINT "custom_badges_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "custom_badge_awards" (
  "id" UUID NOT NULL,
  "badgeId" UUID NOT NULL,
  "userId" UUID NOT NULL,
  "note" VARCHAR(200),
  "awardedById" UUID,
  "awardedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "custom_badge_awards_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "custom_badge_awards_badgeId_userId_key" ON "custom_badge_awards"("badgeId", "userId");
CREATE INDEX "custom_badge_awards_userId_idx" ON "custom_badge_awards"("userId");
ALTER TABLE "custom_badge_awards" ADD CONSTRAINT "custom_badge_awards_badgeId_fkey"
  FOREIGN KEY ("badgeId") REFERENCES "custom_badges"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "custom_badge_awards" ADD CONSTRAINT "custom_badge_awards_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
