-- Admin-chosen artwork for the stream overlay when a track has none
ALTER TABLE "site_customizations" ADD COLUMN "defaultArtworkUrl" TEXT;
