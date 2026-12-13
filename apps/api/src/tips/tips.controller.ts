import { Body, Controller, Param, ParseUUIDPipe, Post, Req, UseGuards } from "@nestjs/common";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { createTipSchema } from "@platform/validation";
import type { CreateTipInput } from "@platform/types";
import { SessionGuard } from "../auth/guards/session.guard";
import { OptionalSession } from "../auth/decorators/auth.decorators";
import { RequestWithUser } from "../auth/interfaces/request-with-user.interface";
import { ZodBody } from "../common/zod-validation.pipe";
import { TipsService } from "./tips.service";

/** Tipping a host: /api/v1/stations/:hostname/tips, /api/v1/tips/:id/cancel. Signing in is optional. */
@Controller()
@UseGuards(SessionGuard, ThrottlerGuard)
export class TipsController {
  constructor(private readonly tips: TipsService) {}

  @Post("stations/:hostname/tips")
  @OptionalSession()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  create(
    @Req() req: RequestWithUser,
    @Param("hostname") hostname: string,
    @Body(new ZodBody(createTipSchema)) body: CreateTipInput,
  ) {
    return this.tips.createTip(req.user?.id ?? null, hostname, body);
  }

  @Post("tips/:tipId/cancel")
  @OptionalSession()
  cancel(@Req() req: RequestWithUser, @Param("tipId", ParseUUIDPipe) tipId: string) {
    return this.tips.cancelTip(req.user?.id ?? null, tipId);
  }
}
