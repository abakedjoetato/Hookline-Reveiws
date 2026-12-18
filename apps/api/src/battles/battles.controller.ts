import { Body, Controller, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Put, Req, UseGuards } from "@nestjs/common";
import {
  battlePickWinnerSchema,
  battleSettingsUpdateSchema,
  battleSetupSchema,
  battleSwapSchema,
  battleVoteSchema,
} from "@platform/validation";
import type { BattleSettings } from "@platform/types";
import { SessionGuard } from "../auth/guards/session.guard";
import { RequestWithUser } from "../auth/interfaces/request-with-user.interface";
import { OptionalSession } from "../auth/decorators/auth.decorators";
import { ZodBody } from "../common/zod-validation.pipe";
import { HostModule } from "../host/host.module";
import { HostService } from "../host/host.service";
import { LiveSessionsModule } from "../live-sessions/live-sessions.module";
import { BattlesService } from "./battles.service";

/** The host's battle rules: /api/v1/host/station/battle-settings */
@Controller("host/station/battle-settings")
@UseGuards(SessionGuard)
export class HostBattleSettingsController {
  constructor(
    private readonly battles: BattlesService,
    private readonly host: HostService,
  ) {}

  @Get()
  async get(@Req() req: RequestWithUser) {
    const { station } = await this.host.requireApprovedHost(req.user.id);
    return this.battles.getSettings(station.id);
  }

  @Put()
  async save(@Req() req: RequestWithUser, @Body(new ZodBody(battleSettingsUpdateSchema)) body: Partial<BattleSettings>) {
    const { station } = await this.host.requireApprovedHost(req.user.id);
    return this.battles.saveSettings(station.id, body, req.user.id);
  }
}

/** Song battles in a live: /api/v1/live-sessions/:id/battle/... */
@Controller("live-sessions/:id/battle")
@UseGuards(SessionGuard)
export class BattlesController {
  constructor(private readonly battles: BattlesService) {}

  /** Viewers: the game, the current battle and the scoreboard (signed in: your vote too) */
  @OptionalSession()
  @Get()
  state(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.battles.getState(id, req.user?.id ?? null);
  }

  /** Host: the full picture, with the rules and the songs to swap in */
  @Get("host")
  hostState(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.battles.getHostState(req.user.id, id);
  }

  @Post("game/start")
  @HttpCode(200)
  startGame(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.battles.startGame(req.user.id, id);
  }

  @Post("game/end")
  @HttpCode(200)
  endGame(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.battles.endGame(req.user.id, id);
  }

  @Post("next")
  @HttpCode(200)
  setupNext(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodBody(battleSetupSchema)) body: { vacateChampion?: boolean },
  ) {
    return this.battles.setupNext(req.user.id, id, body);
  }

  @Post(":battleId/swap")
  @HttpCode(200)
  swap(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("battleId", ParseUUIDPipe) battleId: string,
    @Body(new ZodBody(battleSwapSchema)) body: { side: "A" | "B"; entryId?: string },
  ) {
    return this.battles.swapSide(req.user.id, id, battleId, body.side, body.entryId);
  }

  @Post(":battleId/voting/start")
  @HttpCode(200)
  startVoting(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string, @Param("battleId", ParseUUIDPipe) battleId: string) {
    return this.battles.startVoting(req.user.id, id, battleId);
  }

  @Post(":battleId/voting/close")
  @HttpCode(200)
  closeVoting(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string, @Param("battleId", ParseUUIDPipe) battleId: string) {
    return this.battles.closeVotingNow(req.user.id, id, battleId);
  }

  @Post(":battleId/winner")
  @HttpCode(200)
  pickWinner(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("battleId", ParseUUIDPipe) battleId: string,
    @Body(new ZodBody(battlePickWinnerSchema)) body: { side: "A" | "B" },
  ) {
    return this.battles.pickWinner(req.user.id, id, battleId, body.side);
  }

  @Post(":battleId/cancel")
  @HttpCode(200)
  cancel(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string, @Param("battleId", ParseUUIDPipe) battleId: string) {
    return this.battles.cancelBattle(req.user.id, id, battleId);
  }

  /** Viewers vote (signed in, one vote each, changeable while voting is open) */
  @Post(":battleId/vote")
  @HttpCode(200)
  vote(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("battleId", ParseUUIDPipe) battleId: string,
    @Body(new ZodBody(battleVoteSchema)) body: { side: "A" | "B" },
  ) {
    return this.battles.vote(req.user.id, id, battleId, body.side);
  }
}

@Module({
  imports: [HostModule, LiveSessionsModule],
  controllers: [HostBattleSettingsController, BattlesController],
  providers: [BattlesService],
  exports: [BattlesService],
})
export class BattlesModule {}
