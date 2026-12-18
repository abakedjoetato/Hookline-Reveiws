-- Song battles: host-run games where two songs go head to head and viewers vote.
-- Additive only.
CREATE TYPE "BattleMode" AS ENUM ('KING_OF_THE_HILL', 'HEAD_TO_HEAD', 'TOURNAMENT');
CREATE TYPE "BattleGameStatus" AS ENUM ('ACTIVE', 'FINISHED');
CREATE TYPE "BattleStatus" AS ENUM ('READY', 'VOTING', 'TIED', 'DECIDED', 'CANCELLED');

CREATE TABLE "battle_games" (
    "id" UUID NOT NULL,
    "liveSessionId" UUID NOT NULL,
    "stationId" UUID NOT NULL,
    "mode" "BattleMode" NOT NULL,
    "status" "BattleGameStatus" NOT NULL DEFAULT 'ACTIVE',
    "settings" JSONB NOT NULL,
    "bracketEntryIds" JSONB,
    "championEntryId" UUID,
    "championUserId" UUID,
    "championReign" INTEGER NOT NULL DEFAULT 0,
    "winnerUserId" UUID,
    "winnerName" VARCHAR(120),
    "finishReason" VARCHAR(40),
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "endedAt" TIMESTAMP(3),
    CONSTRAINT "battle_games_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "battle_games_liveSessionId_status_idx" ON "battle_games"("liveSessionId", "status");

CREATE TABLE "battles" (
    "id" UUID NOT NULL,
    "gameId" UUID NOT NULL,
    "liveSessionId" UUID NOT NULL,
    "round" INTEGER NOT NULL,
    "bracketRound" INTEGER,
    "bracketSlot" INTEGER,
    "status" "BattleStatus" NOT NULL DEFAULT 'READY',
    "sideAEntryId" UUID NOT NULL,
    "sideBEntryId" UUID NOT NULL,
    "sideA" JSONB NOT NULL,
    "sideB" JSONB NOT NULL,
    "votingStartedAt" TIMESTAMP(3),
    "votingEndsAt" TIMESTAMP(3),
    "revotes" INTEGER NOT NULL DEFAULT 0,
    "votesA" INTEGER NOT NULL DEFAULT 0,
    "votesB" INTEGER NOT NULL DEFAULT 0,
    "winnerSide" VARCHAR(1),
    "winnerUserId" UUID,
    "decidedBy" VARCHAR(20),
    "pointsAwarded" INTEGER NOT NULL DEFAULT 0,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "battles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "battles_gameId_round_key" ON "battles"("gameId", "round");
CREATE INDEX "battles_liveSessionId_status_idx" ON "battles"("liveSessionId", "status");
CREATE INDEX "battles_status_votingEndsAt_idx" ON "battles"("status", "votingEndsAt");
ALTER TABLE "battles" ADD CONSTRAINT "battles_gameId_fkey" FOREIGN KEY ("gameId") REFERENCES "battle_games"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "battle_votes" (
    "id" UUID NOT NULL,
    "battleId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "side" VARCHAR(1) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "battle_votes_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "battle_votes_battleId_userId_key" ON "battle_votes"("battleId", "userId");
ALTER TABLE "battle_votes" ADD CONSTRAINT "battle_votes_battleId_fkey" FOREIGN KEY ("battleId") REFERENCES "battles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Site default Song Wars picture (admin sets it; hosts can use their own)
ALTER TABLE "site_customizations" ADD COLUMN "songWarsImageUrl" TEXT;
