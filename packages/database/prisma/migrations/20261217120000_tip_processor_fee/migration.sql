-- Stripe's processing fee on each tip, so the owner's income panel can show
-- what the site keeps after fees. Additive only.
ALTER TABLE "tips" ADD COLUMN "processorFeeCents" INTEGER;
