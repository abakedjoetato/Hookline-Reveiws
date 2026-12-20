import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsOptional, IsUUID, Max, Min } from "class-validator";

export class UpgradeSubmissionDto {
  @IsUUID()
  tierSnapshotId: string;

  /** Boosts with a multi-song tier: other waiting songs to lift with it */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(9)
  @IsUUID("all", { each: true })
  boostQueueEntryIds?: string[];

  /** Boosts with a multi-song tier: slots that lift a random free-line song */
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(9)
  randomFreeLineCount?: number;

  /** The buyer confirmed leaving the remaining slots empty */
  @IsOptional()
  @IsBoolean()
  confirmEmptySlots?: boolean;
}
