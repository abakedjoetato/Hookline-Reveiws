import { Body, Controller, Delete, Get, HttpCode, Module, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from "@nestjs/common";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { SessionGuard } from "../auth/guards/session.guard";
import { RequestWithUser } from "../auth/interfaces/request-with-user.interface";
import { HostModule } from "../host/host.module";
import { HostService } from "../host/host.service";
import { LiveSessionsModule } from "../live-sessions/live-sessions.module";
import { ModeratorsService } from "./moderators.service";

/** Hosts manage their moderators: /api/v1/host/station/moderators */
@Controller("host/station/moderators")
@UseGuards(SessionGuard)
export class HostModeratorsController {
  constructor(
    private readonly mods: ModeratorsService,
    private readonly host: HostService,
  ) {}

  @Get()
  async list(@Req() req: RequestWithUser) {
    const { station } = await this.host.requireApprovedHost(req.user.id);
    return this.mods.list(station.id);
  }

  @Post()
  async add(@Req() req: RequestWithUser, @Body() body: { username?: string }) {
    const { station } = await this.host.requireApprovedHost(req.user.id);
    return this.mods.add(station, req.user.id, body?.username ?? "");
  }

  @Delete(":userId")
  async remove(@Req() req: RequestWithUser, @Param("userId", ParseUUIDPipe) userId: string) {
    const { station } = await this.host.requireApprovedHost(req.user.id);
    return this.mods.remove(station.id, userId);
  }
}

/** Moderators help run a host's queue: /api/v1/mod/... */
@Controller("mod")
@UseGuards(SessionGuard, ThrottlerGuard)
export class ModController {
  constructor(private readonly mods: ModeratorsService) {}

  @Get("stations")
  mine(@Req() req: RequestWithUser) {
    return this.mods.mine(req.user.id);
  }

  @Get("stations/:slug/check")
  check(@Req() req: RequestWithUser, @Param("slug") slug: string) {
    return this.mods.isModerator(slug, req.user.id);
  }

  @Get("stations/:slug/queue")
  queue(@Req() req: RequestWithUser, @Param("slug") slug: string) {
    return this.mods.queue(slug, req.user.id);
  }

  /** What happened in the live; ?mods=1 shows only moderators' actions */
  @Get("stations/:slug/activity")
  activity(
    @Req() req: RequestWithUser,
    @Param("slug") slug: string,
    @Query("mods") mods?: string,
    @Query("before") before?: string,
  ) {
    return this.mods.activity(slug, req.user.id, mods === "1", before === undefined ? undefined : Number(before));
  }

  @Post("stations/:slug/queue/:entryId/remove")
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  remove(@Req() req: RequestWithUser, @Param("slug") slug: string, @Param("entryId", ParseUUIDPipe) entryId: string) {
    return this.mods.removeSong(slug, req.user.id, entryId);
  }

  @Post("stations/:slug/queue/:entryId/play-next")
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  playNext(@Req() req: RequestWithUser, @Param("slug") slug: string, @Param("entryId", ParseUUIDPipe) entryId: string) {
    return this.mods.playNext(slug, req.user.id, entryId);
  }
}

@Module({
  imports: [HostModule, LiveSessionsModule],
  providers: [ModeratorsService],
  controllers: [HostModeratorsController, ModController],
})
export class ModeratorsModule {}
