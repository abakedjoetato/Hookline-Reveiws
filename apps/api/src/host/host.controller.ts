import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from "@nestjs/common";
import {
  createHostApplicationSchema,
  createStationPriorityTierSchema,
  goLiveSchema,
  reorderStationPriorityTiersSchema,
  startSkipSaleSchema,
  saveShowPresetsSchema,
  updateStationPriorityTierSchema,
  updateStationSchema,
  updateHostApplicationSchema,
  CreateHostApplicationInput,
  CreateStationPriorityTierInput,
  GoLiveInput,
  ReorderStationPriorityTiersInput,
  StartSkipSaleInput,
  SaveShowPresetsInput,
  UpdateStationInput,
  UpdateStationPriorityTierInput,
  UpdateHostApplicationInput,
} from "@platform/validation";
import { getShowPresets, saveShowPresets } from "./show-presets";
import { QueuePassService } from "./queue-pass.service";
import { SessionGuard } from "../auth/guards/session.guard";
import { RequestWithUser } from "../auth/interfaces/request-with-user.interface";
import { ZodBody } from "../common/zod-validation.pipe";
import { clientIp, userAgent } from "../common/request-meta";
import { LiveSessionsService } from "../live-sessions/live-sessions.service";
import { HostService } from "./host.service";
import { HostEarningsService } from "./host-earnings.service";
import { FollowsService } from "../follows/follows.service";
import { PrismaClient } from "@platform/database";
import { liveRecap, recentLives } from "./live-recap";
import { hostInsights } from "./host-insights";
import type { ScheduleSlotInput } from "@platform/types";

/** Host onboarding, station management and income: /api/v1/host/... */
@Controller("host")
@UseGuards(SessionGuard)
export class HostController {
  constructor(
    private readonly host: HostService,
    private readonly earnings: HostEarningsService,
    private readonly liveSessions: LiveSessionsService,
    private readonly follows: FollowsService,
    private readonly prisma: PrismaClient,
    private readonly passes: QueuePassService,
  ) {}

  // ---- Onboarding ---------------------------------------------------------

  @Get("onboarding-status")
  onboardingStatus(@Req() req: RequestWithUser) {
    return this.host.onboardingStatus(req.user.id);
  }

  @Post("apply")
  apply(
    @Req() req: RequestWithUser,
    @Body(new ZodBody(createHostApplicationSchema)) body: CreateHostApplicationInput,
  ) {
    return this.host.apply(req.user, body, { ipAddress: clientIp(req), userAgent: userAgent(req) });
  }

  /** Edit your application while it is still waiting for review. */
  @Patch("application")
  updateApplication(
    @Req() req: RequestWithUser,
    @Body(new ZodBody(updateHostApplicationSchema)) body: UpdateHostApplicationInput,
  ) {
    return this.host.updateApplication(req.user.id, body);
  }

  @Post("stripe/connect")
  stripeConnect(@Req() req: RequestWithUser) {
    return this.host.createStripeConnectLink(req.user);
  }

  @Get("stripe/status")
  stripeStatus(@Req() req: RequestWithUser) {
    return this.host.getStripeStatus(req.user.id);
  }

  /** Re-checks the account with Stripe (after returning from onboarding). */
  @Post("stripe/status")
  stripeSync(@Req() req: RequestWithUser) {
    return this.host.syncStripeStatus(req.user.id);
  }

  @Post("stripe/dashboard-link")
  stripeDashboard(@Req() req: RequestWithUser) {
    return this.host.stripeDashboardLink(req.user.id);
  }

  // ---- Station ------------------------------------------------------------

  @Get("station")
  station(@Req() req: RequestWithUser) {
    return this.host.getStation(req.user.id);
  }

  @Patch("station")
  updateStation(
    @Req() req: RequestWithUser,
    @Body(new ZodBody(updateStationSchema)) body: UpdateStationInput,
  ) {
    return this.host.updateStation(req.user.id, body);
  }

  @Get("station/weekly-top3")
  async weeklyTop3(@Req() req: RequestWithUser, @Query("date") date?: string) {
    const { station } = await this.host.requireApprovedHost(req.user.id);
    return this.liveSessions.getWeeklyTop3(station.id, date ? new Date(date) : undefined);
  }

  /** Your recent finished lives */
  @Get("lives")
  async lives(@Req() req: RequestWithUser) {
    const { station } = await this.host.requireApprovedHost(req.user.id);
    return recentLives(this.prisma, station.id);
  }

  /** How a live went: songs, artists, money in, new followers */
  @Get("lives/:id/recap")
  async recap(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string) {
    const { station } = await this.host.requireApprovedHost(req.user.id);
    return liveRecap(this.prisma, station.id, id);
  }

  /** Your lives over the last 30 days, with totals and averages */
  @Get("insights")
  async insights(@Req() req: RequestWithUser, @Query("days") days?: string) {
    const { station } = await this.host.requireApprovedHost(req.user.id);
    const d = Math.min(Math.max(Number(days) || 30, 7), 90);
    return hostInsights(this.prisma, station.id, d);
  }

  /** Weekly schedule shown on the station page (followers get reminders) */
  // ---- Pass the queue -------------------------------------------------------

  /** Hosts live now who could take your waiting free-line songs */
  @Get("pass/targets")
  passTargets(@Req() req: RequestWithUser) {
    return this.passes.targets(req.user.id);
  }

  /** Your open offer and offers waiting for you */
  @Get("pass")
  passState(@Req() req: RequestWithUser) {
    return this.passes.state(req.user.id);
  }

  @Post("pass")
  offerPass(@Req() req: RequestWithUser, @Body() body: { toStationId?: string }) {
    if (!body?.toStationId || !/^[0-9a-f-]{36}$/i.test(body.toStationId)) throw new BadRequestException("Pick a host");
    return this.passes.offer(req.user.id, body.toStationId);
  }

  @Post("pass/:id/accept")
  acceptPass(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.passes.accept(req.user.id, id);
  }

  @Post("pass/:id/decline")
  declinePass(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.passes.decline(req.user.id, id);
  }

  @Post("pass/:id/cancel")
  cancelPass(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.passes.cancel(req.user.id, id);
  }

  /** Saved Go Live presets */
  @Get("station/presets")
  async presets(@Req() req: RequestWithUser) {
    const { station } = await this.host.requireApprovedHost(req.user.id);
    return getShowPresets(this.prisma, station.id);
  }

  @Put("station/presets")
  async savePresets(
    @Req() req: RequestWithUser,
    @Body(new ZodBody(saveShowPresetsSchema)) body: SaveShowPresetsInput,
  ) {
    const { station } = await this.host.requireApprovedHost(req.user.id);
    return saveShowPresets(this.prisma, station.id, body.items);
  }

  @Get("station/schedule")
  async getSchedule(@Req() req: RequestWithUser) {
    const { station } = await this.host.requireApprovedHost(req.user.id);
    return this.follows.schedule(station.id);
  }

  @Put("station/schedule")
  async setSchedule(@Req() req: RequestWithUser, @Body() body: { timeZone?: string; slots?: ScheduleSlotInput[] }) {
    const { station } = await this.host.requireApprovedHost(req.user.id);
    return this.follows.setSchedule(station.id, body?.slots ?? [], body?.timeZone ?? "", req.user.id);
  }

  /** Shows a test pop-up on the host's alerts overlay */
  @Post("station/overlay-test-alert")
  @HttpCode(200)
  async overlayTestAlert(@Req() req: RequestWithUser) {
    const { station } = await this.host.requireApprovedHost(req.user.id);
    await this.host.sendOverlayTestAlert(station.id);
    return { success: true };
  }

  @Get("station/blocked")
  blocked(@Req() req: RequestWithUser) {
    return this.host.listBlocked(req.user.id);
  }

  @Post("station/blocked")
  block(
    @Req() req: RequestWithUser,
    @Body() body: { queueEntryId: string; reason?: string; removeQueued?: boolean },
  ) {
    return this.host.blockSubmitter(req.user.id, body ?? ({} as any));
  }

  @Delete("station/blocked/:userId")
  unblock(@Req() req: RequestWithUser, @Param("userId", ParseUUIDPipe) blockedUserId: string) {
    return this.host.unblock(req.user.id, blockedUserId);
  }

  /** The host agreed to the streaming terms (first time they stream on TheQueue) */
  @Post("on-site-streaming/terms")
  acceptOnSiteStreamingTerms(@Req() req: RequestWithUser) {
    return this.host.acceptOnSiteStreamingTerms(req.user.id);
  }

  @Post("go-live")
  goLive(@Req() req: RequestWithUser, @Body(new ZodBody(goLiveSchema)) body: GoLiveInput) {
    return this.host.goLive(req.user, body, { ipAddress: clientIp(req), userAgent: userAgent(req) });
  }

  @Post("go-offline")
  goOffline(@Req() req: RequestWithUser) {
    return this.host.goOffline(req.user.id);
  }

  // ---- Priority tiers -----------------------------------------------------

  @Get("station/tiers")
  tiers(@Req() req: RequestWithUser) {
    return this.host.listTiers(req.user.id);
  }

  @Post("station/tiers")
  createTier(
    @Req() req: RequestWithUser,
    @Body(new ZodBody(createStationPriorityTierSchema)) body: CreateStationPriorityTierInput,
  ) {
    return this.host.createTier(req.user.id, body);
  }

  @Post("station/tiers/reorder")
  reorderTiers(
    @Req() req: RequestWithUser,
    @Body(new ZodBody(reorderStationPriorityTiersSchema)) body: ReorderStationPriorityTiersInput,
  ) {
    return this.host.reorderTiers(req.user.id, body.tierIds);
  }

  @Patch("station/tiers/:tierId")
  updateTier(
    @Req() req: RequestWithUser,
    @Param("tierId", ParseUUIDPipe) tierId: string,
    @Body(new ZodBody(updateStationPriorityTierSchema)) body: UpdateStationPriorityTierInput,
  ) {
    return this.host.updateTier(req.user.id, tierId, body);
  }

  @Delete("station/tiers/:tierId")
  deleteTier(@Req() req: RequestWithUser, @Param("tierId", ParseUUIDPipe) tierId: string) {
    return this.host.deleteTier(req.user.id, tierId);
  }

  // ---- Skip sales ---------------------------------------------------------

  /** The running sale (if any) and each tier's sale price */
  @Get("station/skip-sale")
  skipSale(@Req() req: RequestWithUser) {
    return this.host.getSkipSale(req.user.id);
  }

  /** Start a sale now (replaces one that's running) */
  @Put("station/skip-sale")
  startSkipSale(@Req() req: RequestWithUser, @Body(new ZodBody(startSkipSaleSchema)) body: StartSkipSaleInput) {
    return this.host.startSkipSale(req.user.id, body);
  }

  @Delete("station/skip-sale")
  endSkipSale(@Req() req: RequestWithUser) {
    return this.host.endSkipSale(req.user.id);
  }

  // ---- Income -------------------------------------------------------------

  /** Totals, per-year and per-broadcast income. `tz` sets year boundaries. */
  @Get("earnings")
  async earningsSummary(@Req() req: RequestWithUser, @Query("tz") tz?: string) {
    const { hostProfile } = await this.host.requireApprovedHost(req.user.id);
    return this.earnings.summary(hostProfile.id, tz || undefined);
  }

  /** Payments page: tips and priority income, recent tips, Stripe status. */
  /** The host's top 3 supporters with what each paid (station page shows names only). */
  @Get("station/top-supporters")
  async topSupporters(@Req() req: RequestWithUser): Promise<import("@platform/types").HostTopSupportersResponse> {
    const { hostProfile } = await this.host.requireApprovedHost(req.user.id);
    return this.host.topSupporters(hostProfile.id);
  }

  @Get("payments")
  async payments(@Req() req: RequestWithUser, @Query("tz") tz?: string) {
    const { hostProfile } = await this.host.requireApprovedHost(req.user.id);
    return this.earnings.paymentsOverview(hostProfile.id, tz || undefined);
  }

  /** Income for one broadcast (the live dashboard polls this). */
  @Get("earnings/live/:liveSessionId")
  async liveEarnings(
    @Req() req: RequestWithUser,
    @Param("liveSessionId", ParseUUIDPipe) liveSessionId: string,
  ) {
    const { hostProfile } = await this.host.requireApprovedHost(req.user.id);
    return this.earnings.forLive(hostProfile.id, liveSessionId);
  }
}
