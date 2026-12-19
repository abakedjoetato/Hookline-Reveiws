import { Body, Controller, Get, HttpCode, Module, Param, Post, UseGuards } from "@nestjs/common";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { guestSubmitSchema, type GuestSubmitInput } from "@platform/validation";
import { PublicRoute } from "../auth/decorators/auth.decorators";
import { ZodBody } from "../common/zod-validation.pipe";
import { SubmissionsModule } from "../submissions/submissions.module";
import { TracksModule } from "../tracks/tracks.module";
import { GuestSubmitService, makeChallenge } from "./guest-submit.service";

/** Songs sent without an account, when the host allows it */
@Controller("public/stations/:slug/guest")
@UseGuards(ThrottlerGuard)
export class GuestSubmitController {
  constructor(private readonly guests: GuestSubmitService) {}

  @PublicRoute()
  @Get()
  status(@Param("slug") slug: string) {
    return this.guests.status(slug);
  }

  /** A fresh human-check question */
  @PublicRoute()
  @Get("challenge")
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  challenge() {
    return makeChallenge();
  }

  @PublicRoute()
  @Post()
  @HttpCode(200)
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  submit(@Param("slug") slug: string, @Body(new ZodBody(guestSubmitSchema)) body: GuestSubmitInput) {
    return this.guests.submit(slug, body);
  }
}

@Module({
  imports: [TracksModule, SubmissionsModule],
  controllers: [GuestSubmitController],
  providers: [GuestSubmitService],
})
export class GuestSubmitModule {}
