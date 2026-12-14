-- Set when the artist swaps the song or artwork of a waiting submission
ALTER TABLE "submissions" ADD COLUMN "songChangedAt" TIMESTAMP(3);
