-- A host can move a song to a priority tier for a payment made outside TheQueue
ALTER TABLE "submissions" ADD COLUMN "priorityGrantedByHostAt" TIMESTAMP(3);
ALTER TABLE "submissions" ADD COLUMN "priorityGrantNote" VARCHAR(200);
