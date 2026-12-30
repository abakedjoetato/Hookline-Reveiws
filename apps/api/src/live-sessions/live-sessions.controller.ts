import { hostTierChangeSchema } from "@platform/validation";
import type { HostTierChangeInput } from "@platform/types";
import { ZodBody } from "../common/zod-validation.pipe";
import { UpdateLiveSessionConfigDto } from "./dto/update-live-session-config.dto";
import {
  Patch,
  Controller,
  Post,
  Get,
  Delete,
  Query,
  Body,
  Param,
  UseGuards,
  Req,
  ParseUUIDPipe,
  Optional,
  Res,
} from "@nestjs/common";
import type { Response } from "express";
import { SkipThrottle } from "@nestjs/throttler";
import { LiveAudioService } from "./live-audio.service";
import { LiveChatService } from "./live-chat.service";
import { SongAlertsService } from "./song-alerts.service";
import { LiveSessionsService } from "./live-sessions.service";
import {
  CreateLiveSessionDto,
  ExpectedQueueRevisionDto,
  AddQueueEntryDto,
  PlayNextDto,
  MoveToNextDto,
  LoadQueueEntryDto,
  ClearPlayerDto,
  QueueEntryActionDto,
  ReorderQueueEntryDto,
} from "./dto/live-session.dto";
import { SessionGuard } from "../auth/guards/session.guard";
import { RequestWithUser } from "../auth/interfaces/request-with-user.interface";
import { OptionalSession, PublicRoute } from "../auth/decorators/auth.decorators";

@Controller("live-sessions")
@UseGuards(SessionGuard)
export class LiveSessionsController {
  constructor(
    private readonly liveSessionsService: LiveSessionsService,
    private readonly liveAudio: LiveAudioService,
    private readonly chat: LiveChatService,
    @Optional() private readonly songAlerts?: SongAlertsService,
  ) {}

  /** Artists' bell alerts after a host action; runs after the reply, never blocks it */
  private alert(sessionId: string, leftEntryId?: string | null) {
    if (this.songAlerts) void this.songAlerts.afterChange(sessionId, leftEntryId);
  }

  /** The song in the player before an action that replaces it */
  private async playing(sessionId: string) {
    return this.liveSessionsService.currentEntryId(sessionId).catch(() => null);
  }

  @PublicRoute()
  @Get("public")
  async getPublicLiveSessions() {
    return this.liveSessionsService.getPublicLiveSessions();
  }

  @OptionalSession()
  @Get(":id/public")
  async getPublicLiveSession(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.liveSessionsService.getPublicLiveSession(id, req.user?.id);
  }

  /** Live chat: whether it's on, recent messages, and whether this person moderates */
  @OptionalSession()
  @Get(":id/chat")
  getChat(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.chat.state(id, req.user?.id);
  }

  @Post(":id/chat")
  sendChat(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string, @Body() body: { text?: string }) {
    return this.chat.send(id, req.user.id, String(body?.text ?? ""));
  }

  @Delete(":id/chat/:messageId")
  deleteChat(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string, @Param("messageId") messageId: string) {
    return this.chat.deleteMessage(id, req.user.id, messageId);
  }

  @Post(":id/chat/timeout")
  timeoutChat(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: { userId?: string; minutes?: number },
  ) {
    return this.chat.timeout(id, req.user.id, String(body?.userId ?? ""), Number(body?.minutes ?? 10));
  }

  @Post(":id/chat/clear")
  clearChat(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.chat.clear(id, req.user.id);
  }

  /** The live's audio when the host streams on TheQueue: an endless MP3 for an audio element */
  @PublicRoute()
  @SkipThrottle()
  @Get(":id/live-audio")
  async listenLive(@Param("id", ParseUUIDPipe) id: string, @Res() res: Response) {
    try {
      await this.liveAudio.listen(id, res);
    } catch (e: any) {
      if (!res.headersSent) res.status(e?.status ?? 404).json({ message: e?.message ?? "Not streaming" });
    }
  }

  /** The signed-in person's songs waiting in this live, with place in line and rough wait */
  @Get(":id/my-positions")
  async myPositions(@Param("id", ParseUUIDPipe) id: string, @Req() req: RequestWithUser) {
    return this.liveSessionsService.getMyPositions(id, req.user.id);
  }

  @PublicRoute()
  @Get(":id/queue/public")
  async getPublicQueue(@Param("id") id: string) {
    return this.liveSessionsService.getPublicQueue(id);
  }

  @Post()
  async create(@Req() req: RequestWithUser, @Body() dto: CreateLiveSessionDto) {

    return this.liveSessionsService.createLiveSession(req.user.id, dto);
  }

  @Get(":id")
  async get(@Req() req: RequestWithUser, @Param("id") id: string) {
    return this.liveSessionsService.getLiveSession(req.user.id, id);
  }

  @Post(":id/start")
  async start(
    @Req() req: RequestWithUser,
    @Param("id") id: string,
    @Body() dto: ExpectedQueueRevisionDto,
  ) {
    return this.liveSessionsService.startLiveSession(
      req.user.id,
      id,
      dto.expectedQueueRevision,
    );
  }

  @Post(":id/pause")
  async pause(
    @Req() req: RequestWithUser,
    @Param("id") id: string,
    @Body() dto: ExpectedQueueRevisionDto,
  ) {
    return this.liveSessionsService.pauseLiveSession(
      req.user.id,
      id,
      dto.expectedQueueRevision,
    );
  }

  @Post(":id/resume")
  async resume(
    @Req() req: RequestWithUser,
    @Param("id") id: string,
    @Body() dto: ExpectedQueueRevisionDto,
  ) {
    return this.liveSessionsService.resumeLiveSession(
      req.user.id,
      id,
      dto.expectedQueueRevision,
    );
  }

  @Post(":id/end")
  async end(
    @Req() req: RequestWithUser,
    @Param("id") id: string,
    @Body() dto: ExpectedQueueRevisionDto,
  ) {
    return this.liveSessionsService.endLiveSession(
      req.user.id,
      id,
      dto.expectedQueueRevision,
    );
  }

  @Post(":id/queue/entries")
  async addQueueEntry(
    @Req() req: RequestWithUser,
    @Param("id") id: string,
    @Body() dto: AddQueueEntryDto,
  ) {
    return this.liveSessionsService.addQueueEntry(req.user.id, id, dto);
  }

  @Get(":id/host-queue")
  async getHostQueue(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.liveSessionsService.getHostQueue(req.user.id, id, { includeAiFlags: true });
  }

  /** Links to listen to one song from the host's queue or history (works after the live ends) */
  @Get(":id/queue/entries/:entryId/listen")
  async getEntryListen(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("entryId", ParseUUIDPipe) entryId: string,
  ) {
    return this.liveSessionsService.getEntryListen(req.user.id, id, entryId);
  }

  /** Host: what happened in the live, newest first; ?before=<sequence> for older */
  @Get(":id/activity")
  async getActivity(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("before") before?: string,
  ) {
    return this.liveSessionsService.getActivity(req.user.id, id, before === undefined ? undefined : Number(before));
  }

  /** Host: where the live stands and the queue changes since ?after=<sequence> */
  @Get(":id/sync")
  async getSync(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Query("after") after?: string,
  ) {
    return this.liveSessionsService.getSyncState(req.user.id, id, after === undefined ? NaN : Number(after));
  }

  /** Host: star or unstar a song from this live as a pick of the night (up to 3) */
  @Post(":id/queue/entries/:entryId/pick")
  async setHostPick(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("entryId", ParseUUIDPipe) entryId: string,
    @Body() body: { picked?: boolean },
  ) {
    return this.liveSessionsService.setHostPick(req.user.id, id, entryId, body?.picked !== false);
  }

  /** The host's picks of the night in a live (public) */
  @PublicRoute()
  @Get(":id/picks")
  async getPicks(@Param("id", ParseUUIDPipe) id: string) {
    return this.liveSessionsService.getPicks(id);
  }

  @Get(":id/queue")
  async getQueue(@Req() req: RequestWithUser, @Param("id") id: string) {
    return this.liveSessionsService.getQueue(req.user.id, id);
  }

  @Post(":id/queue/play-next")
  async playNext(
    @Req() req: RequestWithUser,
    @Param("id") id: string,
    @Body() dto: PlayNextDto,
  ) {
    const before = await this.playing(id);
    const res = await this.liveSessionsService.playNext(
      req.user.id,
      id,
      dto.expectedQueueRevision,
    );
    this.alert(id, before);
    return res;
  }

  @Post(":id/queue/entries/:entryId/move-to-next")
  async moveToNext(
    @Req() req: RequestWithUser,
    @Param("id") id: string,
    @Param("entryId") entryId: string,
    @Body() dto: MoveToNextDto,
  ) {
    const res = await this.liveSessionsService.moveToNext(
      req.user.id,
      id,
      entryId,
      dto.expectedQueueRevision,
    );
    this.alert(id);
    return res;
  }

  @Post(":id/queue/entries/:entryId/load")
  async loadQueueEntry(
    @Req() req: RequestWithUser,
    @Param("id") id: string,
    @Param("entryId") entryId: string,
    @Body() dto: LoadQueueEntryDto,
  ) {
    const before = await this.playing(id);
    const res = await this.liveSessionsService.loadQueueEntry(
      req.user.id,
      id,
      entryId,
      dto.expectedQueueRevision,
    );
    this.alert(id, before);
    return res;
  }

  /** Put a song from history back in the queue. */
  @Post(":id/queue/entries/:entryId/requeue")
  async requeueFromHistory(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("entryId", ParseUUIDPipe) entryId: string,
    @Body() body: { undo?: boolean } = {},
  ) {
    return this.liveSessionsService.requeueFromHistory(req.user.id, id, entryId, { undo: body?.undo === true });
  }

  /** Drag a waiting song to a new spot within its tier. */
  @Post(":id/queue/entries/:entryId/reorder")
  async reorderEntry(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("entryId", ParseUUIDPipe) entryId: string,
    @Body() dto: ReorderQueueEntryDto,
  ) {
    return this.liveSessionsService.reorderEntry(req.user.id, id, entryId, dto);
  }

  /** Boost a random free-line song to the host's chosen free skip tier. */
  @Post(":id/queue/free-skip")
  async freeSkip(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.liveSessionsService.freeSkip(req.user.id, id);
  }

  /** Empty the host's history (otherwise it carries across broadcasts). */
  @Post(":id/history/clear")
  async clearHistory(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.liveSessionsService.clearHistory(req.user.id, id);
  }

  @Post(":id/queue/player/clear")
  async clearPlayer(
    @Req() req: RequestWithUser,
    @Param("id") id: string,
    @Body() dto: ClearPlayerDto,
  ) {
    return this.liveSessionsService.clearPlayer(
      req.user.id,
      id,
      dto.expectedQueueRevision,
    );
  }

  @Patch(":id/configuration")
  async updateConfiguration(
    @Req() req: RequestWithUser,
    @Param("id") id: string,
    @Body() dto: UpdateLiveSessionConfigDto,
  ) {
    return this.liveSessionsService.updateConfiguration(req.user.id, id, dto);
  }

  @Post(":id/queue/entries/:entryId/tier")
  async changeEntryTier(
    @Req() req: RequestWithUser,
    @Param("id") id: string,
    @Param("entryId") entryId: string,
    @Body(new ZodBody(hostTierChangeSchema)) dto: HostTierChangeInput,
  ) {
    return this.liveSessionsService.changeEntryTier(
      req.user.id,
      id,
      entryId,
      dto,
    );
  }

  @Post(":id/queue/entries/:entryId")
  async handleQueueEntryAction(
    @Req() req: RequestWithUser,
    @Param("id") id: string,
    @Param("entryId") entryId: string,
    @Body() dto: QueueEntryActionDto,
  ) {
    const res =
      dto.action === "COMPLETE"
        ? await this.liveSessionsService.completeQueueEntry(req.user.id, id, entryId, dto.expectedQueueRevision)
        : await this.liveSessionsService.skipQueueEntry(req.user.id, id, entryId, dto.expectedQueueRevision);
    this.alert(id, entryId);
    return res;
  }

  @Delete(":id/queue/entries/:entryId")
  async removeQueueEntry(
    @Req() req: RequestWithUser,
    @Param("id") id: string,
    @Param("entryId") entryId: string,
    @Query("expectedQueueRevision") expectedQueueRevisionStr?: string,
  ) {
    const expectedQueueRevision = expectedQueueRevisionStr
      ? parseInt(expectedQueueRevisionStr, 10)
      : undefined;
    return this.liveSessionsService.removeQueueEntry(
      req.user.id,
      id,
      entryId,
      expectedQueueRevision,
    );
  }

  @PublicRoute()
  @Get(":id/weekly-top3")
  async getWeeklyTop3(
    @Param("id") id: string,
    @Query("date") dateParam?: string,
  ) {
    const refDate = dateParam ? new Date(dateParam) : new Date();
    return this.liveSessionsService.getWeeklyTop3(id, refDate);
  }
}
