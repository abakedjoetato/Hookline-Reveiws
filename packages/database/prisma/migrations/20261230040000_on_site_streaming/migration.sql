-- Streaming audio on TheQueue: on for every host unless an admin blocks them.
-- Hosts agree to short streaming terms the first time they stream.
-- Additive only: four new defaulted/nullable columns.
ALTER TABLE "host_profiles" ADD COLUMN "onSiteStreamingBlocked" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "host_profiles" ADD COLUMN "onSiteStreamingSetAt" TIMESTAMP(3);
ALTER TABLE "host_profiles" ADD COLUMN "onSiteStreamingSetById" UUID;
ALTER TABLE "host_profiles" ADD COLUMN "onSiteStreamingTermsAcceptedAt" TIMESTAMP(3);
