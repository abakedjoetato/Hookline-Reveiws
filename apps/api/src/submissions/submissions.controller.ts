import {
  Controller,
  Post,
  Get,
  Body,
  Param,
  UseGuards,
  Req,
  Headers,
  BadRequestException,
  Query,
} from "@nestjs/common";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { SubmissionsService } from "./submissions.service";
import { SubmissionEligibilityService } from "./submission-eligibility.service";
import { SessionGuard } from "../auth/guards/session.guard";
import { RequestWithUser } from "../auth/interfaces/request-with-user.interface";
import { IsOptional, IsUUID, IsArray, ArrayMaxSize, IsString, MaxLength, IsInt, Min, Max } from "class-validator";
import { MAX_TRACKS_PER_TIER } from "@platform/validation";
import { UpgradeSubmissionDto } from "./dto/upgrade-submission.dto";

export class CreateSubmissionDto {
  @IsUUID()
  sourceTrackId: string;

  /** Extra songs for a priority tier that includes several (one payment). */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_TRACKS_PER_TIER - 1)
  @IsUUID("all", { each: true })
  additionalTrackIds?: string[];

  /** Multi-song tier: slots used on songs already waiting in this host's queue */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_TRACKS_PER_TIER - 1)
  @IsUUID("all", { each: true })
  boostQueueEntryIds?: string[];

  /** Multi-song tier: slots that boost a random free-line song when payment completes */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(MAX_TRACKS_PER_TIER - 1)
  randomFreeLineCount?: number;

  @IsOptional()
  @IsUUID()
  artistIdentityId?: string;

  @IsOptional()
  @IsUUID()
  tierSnapshotId?: string;

  /** Optional note to the host, shown under the song in their player */
  @IsOptional()
  @IsString()
  @MaxLength(300)
  noteToHost?: string;
}

@Controller("live-sessions")
@UseGuards(SessionGuard, ThrottlerGuard)
export class SubmissionsController {
  constructor(
    private readonly submissionsService: SubmissionsService,
    private readonly eligibilityService: SubmissionEligibilityService,
  ) {}

  @Get(":id/submission-eligibility")
  async getEligibility(
    @Req() req: RequestWithUser,
    @Param("id") id: string,
    @Query("artistIdentityId") artistIdentityId?: string,
  ) {
    return this.eligibilityService.getEligibility(req.user.id, id, artistIdentityId || null);
  }

  /** Boost someone else's waiting song: tiers it can move to, and the cost */
  @Get(":id/queue/entries/:entryId/boost-options")
  async getBoostOptions(@Req() req: RequestWithUser, @Param("entryId") entryId: string) {
    return this.submissionsService.getBoostOptions(req.user.id, entryId);
  }

  /** Pay to move someone else's waiting song up (never your own) */
  @Post(":id/queue/entries/:entryId/boost")
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async boost(
    @Req() req: RequestWithUser,
    @Param("entryId") entryId: string,
    @Body() dto: UpgradeSubmissionDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    if (!idempotencyKey) throw new BadRequestException("Idempotency-Key header is required");
    return this.submissionsService.boostQueueEntry(req.user.id, entryId, dto, idempotencyKey);
  }

  @Post(":id/submissions")
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  async createSubmission(
    @Req() req: RequestWithUser,
    @Param("id") id: string,
    @Body() dto: CreateSubmissionDto,
    @Headers("idempotency-key") idempotencyKey?: string,
  ) {
    if (!idempotencyKey) {
      throw new BadRequestException("Idempotency-Key header is required");
    }
    return this.submissionsService.createSubmission(
      req.user.id,
      id,
      dto,
      idempotencyKey,
    );
  }
}
