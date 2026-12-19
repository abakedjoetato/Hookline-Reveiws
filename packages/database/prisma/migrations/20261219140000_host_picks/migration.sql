-- Host's pick of the night: a host can star up to 3 songs per live. The time
-- they did is kept on the queue entry (null: not a pick). Picks count toward
-- the artist's pick milestone badges across every station.
ALTER TABLE "queue_entries" ADD COLUMN "hostPickedAt" TIMESTAMP(3);
