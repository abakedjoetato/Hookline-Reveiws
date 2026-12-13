-- Host history carries across broadcasts; clearing it sets this cutoff
ALTER TABLE "stations" ADD COLUMN "historyClearedAt" TIMESTAMP(3);
