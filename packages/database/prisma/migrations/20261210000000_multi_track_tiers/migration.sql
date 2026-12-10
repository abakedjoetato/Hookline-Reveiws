-- Priority tiers can include several songs for one payment
ALTER TABLE "priority_tiers" ADD COLUMN "trackCount" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "live_priority_tier_snapshots" ADD COLUMN "trackCount" INTEGER NOT NULL DEFAULT 1;

-- Songs bought together with one payment share a bundle id
ALTER TABLE "submissions" ADD COLUMN "bundleId" UUID;
CREATE INDEX "submissions_bundleId_idx" ON "submissions"("bundleId");
