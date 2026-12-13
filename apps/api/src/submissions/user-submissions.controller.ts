import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  UseGuards,
  Req,
  Headers,
  BadRequestException,
  ParseUUIDPipe,
} from "@nestjs/common";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { SubmissionsService } from "./submissions.service";
import { SessionGuard } from "../auth/guards/session.guard";
import { RequestWithUser } from "../auth/interfaces/request-with-user.interface";
import { UpgradeSubmissionDto } from "./dto/upgrade-submission.dto";

@Controller("submissions")
@UseGuards(SessionGuard, ThrottlerGuard)
export class UserSubmissionsController {
  constructor(private readonly submissionsService: SubmissionsService) {}

  @Get("mine")
  async getMySubmissions(@Req() req: RequestWithUser) {
    return this.submissionsService.getMySubmissions(req.user.id);
  }

  /** Backed out of Stripe's checkout page: release the unpaid songs now. */
  @Post("payments/:paymentId/cancel")
  async cancelCheckout(
    @Req() req: RequestWithUser,
    @Param("paymentId", ParseUUIDPipe) paymentId: string,
  ) {
    return this.submissionsService.cancelCheckout(req.user.id, paymentId);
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
