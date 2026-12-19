-- Even volume: each uploaded song's measured loudness (EBU R128 integrated
-- loudness, LUFS) and true peak (dBTP), filled by the worker. Nullable: older
-- songs are measured in the background, and a song that can't be measured
-- simply plays as it is.
ALTER TABLE "track_media_versions" ADD COLUMN "loudnessLufs" DOUBLE PRECISION;
ALTER TABLE "track_media_versions" ADD COLUMN "truePeakDb" DOUBLE PRECISION;
