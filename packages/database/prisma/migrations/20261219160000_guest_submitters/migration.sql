-- Guests who send a song without an account (the host turns this on).
-- Additive only: two new columns with safe defaults; existing users are unchanged.
ALTER TABLE "users" ADD COLUMN "isGuest" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "users" ADD COLUMN "guestEmail" VARCHAR(254);
CREATE INDEX "users_guestEmail_idx" ON "users"("guestEmail");
