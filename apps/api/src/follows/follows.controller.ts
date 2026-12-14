import { Body, Controller, Delete, Get, Global, HttpCode, Module, Param, Post, Req, UseGuards } from "@nestjs/common";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { SessionGuard } from "../auth/guards/session.guard";
import { OptionalSession } from "../auth/decorators/auth.decorators";
import { RequestWithUser } from "../auth/interfaces/request-with-user.interface";
import { MailModule } from "../mail/mail.module";
import { FollowsService } from "./follows.service";

@Controller()
@UseGuards(SessionGuard, ThrottlerGuard)
export class FollowsController {
  constructor(private readonly follows: FollowsService) {}

  /** Follower count, and whether you follow (works signed out too) */
  @OptionalSession()
  @Get("stations/:hostname/follow")
  status(@Param("hostname") hostname: string, @Req() req: RequestWithUser) {
    return this.follows.status(hostname, req.user?.id ?? null);
  }

  /** Follow, or change email alerts ({ emailAlerts }) */
  @Post("stations/:hostname/follow")
  @HttpCode(200)
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  follow(@Param("hostname") hostname: string, @Req() req: RequestWithUser, @Body() body: { emailAlerts?: boolean }) {
    const email = typeof body?.emailAlerts === "boolean" ? body.emailAlerts : undefined;
    return this.follows.follow(hostname, req.user.id, email);
  }

  @Delete("stations/:hostname/follow")
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  unfollow(@Param("hostname") hostname: string, @Req() req: RequestWithUser) {
    return this.follows.unfollow(hostname, req.user.id);
  }

  /** Hosts you follow */
  @Get("me/following")
  following(@Req() req: RequestWithUser) {
    return this.follows.following(req.user.id);
  }

  @Get("me/notifications")
  notifications(@Req() req: RequestWithUser) {
    return this.follows.notifications(req.user.id);
  }

  /** Mark one ({ id }) or all notifications read */
  @Post("me/notifications/read")
  @HttpCode(200)
  read(@Req() req: RequestWithUser, @Body() body: { id?: string }) {
    return this.follows.markRead(req.user.id, typeof body?.id === "string" ? body.id : undefined);
  }
}

@Global()
@Module({
  imports: [MailModule],
  providers: [FollowsService],
  controllers: [FollowsController],
  exports: [FollowsService],
})
export class FollowsModule {}
