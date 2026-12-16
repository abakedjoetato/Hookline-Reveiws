import {
  Controller,
  Get,
  Post,
  Patch,
  Body,
  Param,
  UseGuards,
  Req,
  Headers,
  Query,
  BadRequestException,
  ParseUUIDPipe,
} from "@nestjs/common";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { SubmissionsService } from "./submissions.service";
import { SessionGuard } from "../auth/guards/session.guard";
import { RequestWithUser } from "../auth/interfaces/request-with-user.interface";
import { UpgradeSubmissionDto } from "./dto/upgrade-submission.dto";
import { ZodBody } from "../common/zod-validation.pipe";
import { changeSubmissionArtworkSchema, renameSubmissionSchema, swapSubmissionSongSchema } from "@platform/validation";

@Controller("submissions")
@UseGuards(SessionGuard, ThrottlerGuard)
export class UserSubmissionsController {
  constructor(private readonly submissionsService: SubmissionsService) {}

  /** Your songs (sent by you or under your artist); ?liveSessionId= for one live */
  @Get("mine")
  async getMySubmissions(@Req() req: RequestWithUser, @Query("liveSessionId") liveSessionId?: string) {
    const live = liveSessionId && /^[0-9a-f-]{36}$/i.test(liveSessionId) ? liveSessionId : undefined;
    return this.submissionsService.getMySubmissions(req.user.id, live);
  }

  /** Backed out of Stripe's checkout page: release the unpaid songs now. */
  @Post("payments/:paymentId/cancel")
  async cancelCheckout(
    @Req() req: RequestWithUser,
    @Param("paymentId", ParseUUIDPipe) paymentId: string,
  ) {
    return this.submissionsService.cancelCheckout(req.user.id, paymentId);
  }

  /** Swap a waiting song for another track from your library (artist owner only). */
  @Patch(":submissionId/song")
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async swapSong(
    @Req() req: RequestWithUser,
    @Param("submissionId", ParseUUIDPipe) submissionId: string,
    @Body(new ZodBody(swapSubmissionSongSchema)) body: { sourceTrackId: string },
  ) {
    return this.submissionsService.swapSong(req.user.id, submissionId, body.sourceTrackId);
  }

  /** Change (or reset, with imageKey null) the artwork of a waiting song (artist owner only). */
  @Patch(":submissionId/artwork")
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async changeArtwork(
    @Req() req: RequestWithUser,
    @Param("submissionId", ParseUUIDPipe) submissionId: string,
    @Body(new ZodBody(changeSubmissionArtworkSchema)) body: { imageKey: string | null },
  ) {
    return this.submissionsService.changeArtwork(req.user.id, submissionId, body.imageKey);
  }

  /** Rename a waiting song as it shows in the host's queue (artist owner only) */
  @Patch(":submissionId/details")
  @Throttle({ default: { limit: 20, ttl: 60000 } })
  async renameSong(
    @Req() req: RequestWithUser,
    @Param("submissionId", ParseUUIDPipe) submissionId: string,
    @Body(new ZodBody(renameSubmissionSchema)) body: { songName?: string; artistName?: string },
  ) {
    return this.submissionsService.renameSong(req.user.id, submissionId, body);
  }

  @Get(":submissionId/upgrade-options")
  async getUpgradeOptions(
    @Req() req: RequestWithUser,
    @Param("submissionId", ParseUUIDPipe) submissionId: string,
  ) {
    return this.submissionsService.getUpgradeOptions(req.user.id, submissionId);
  }

  @Post(":submissionId/upgrade")
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async upgradeSubmission(
    @Req() req: RequestWithUser,
    @Param("submissionId") submissionId: string,
    @Body() dto: UpgradeSubmissionDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    if (!idempotencyKey) {
      throw new BadRequestException("Idempotency-Key header is required");
    }
    return this.submissionsService.upgradeSubmission(
      req.user.id,
      submissionId,
      dto,
      idempotencyKey,
    );
  }
}
