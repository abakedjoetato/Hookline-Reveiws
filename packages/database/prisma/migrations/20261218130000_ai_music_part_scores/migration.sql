-- AI score of the vocals and the instrumental, averaged over the windows where
-- each could be scored (0 to 100). The worker fills these for older checks.
ALTER TABLE "track_ai_music_checks" ADD COLUMN "vocalAiScore" DOUBLE PRECISION;
ALTER TABLE "track_ai_music_checks" ADD COLUMN "instrumentalAiScore" DOUBLE PRECISION;
