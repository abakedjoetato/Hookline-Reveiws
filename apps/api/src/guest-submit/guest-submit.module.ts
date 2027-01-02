import { Body, Controller, Get, HttpCode, Module, Param, Post, UseGuards } from "@nestjs/common";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { guestFileSchema, guestSubmitSchema, guestTicketSchema, type GuestFileInput, type GuestSubmitInput } from "@platform/validation";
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

  /** A song file, step 1: where to upload it. Few an hour from one address. */
  @PublicRoute()
  @Post("file")
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 3_600_000 } })
  startFile(@Param("slug") slug: string, @Body(new ZodBody(guestFileSchema)) body: GuestFileInput) {
    return this.guests.startFile(slug, body);
  }

  /** Step 2: it's uploaded */
  @PublicRoute()
  @Post("file/uploaded")
  @HttpCode(200)
  @Throttle({ default: { limit: 20, ttl: 3_600_000 } })
  fileUploaded(@Param("slug") slug: string, @Body(new ZodBody(guestTicketSchema)) body: { ticket: string }) {
    return this.guests.fileUploaded(slug, body.ticket);
  }

  /** Step 3: into the free line; the page asks again every couple of seconds while the file is read */
  @PublicRoute()
  @Post("file/send")
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  sendFile(@Param("slug") slug: string, @Body(new ZodBody(guestTicketSchema)) body: { ticket: string }) {
    return this.guests.sendFile(slug, body.ticket);
  }
}

@Module({
  imports: [TracksModule, SubmissionsModule],
  controllers: [GuestSubmitController],
  providers: [GuestSubmitService],
})
export class GuestSubmitModule {}
