export enum SubmissionEligibilityReason {
  AVAILABLE = "AVAILABLE",
  SUBMISSIONS_DISABLED = "SUBMISSIONS_DISABLED",
  FREE_LINE_DISABLED = "FREE_LINE_DISABLED",
  TIER_DISABLED = "TIER_DISABLED",
  ACTIVE_FREE_LIMIT_REACHED = "ACTIVE_FREE_LIMIT_REACHED",
  TOTAL_FREE_LIMIT_REACHED = "TOTAL_FREE_LIMIT_REACHED",
  TOTAL_FREE_CAPACITY_REACHED = "TOTAL_FREE_CAPACITY_REACHED",
  USER_TIER_LIMIT_REACHED = "USER_TIER_LIMIT_REACHED",
  TOTAL_TIER_CAPACITY_REACHED = "TOTAL_TIER_CAPACITY_REACHED",
  SESSION_NOT_FOUND = "SESSION_NOT_FOUND",
  INVALID_TIER = "INVALID_TIER",
  BLOCKED_BY_HOST = "BLOCKED_BY_HOST",
  ARTIST_ACTIVE_LIMIT_REACHED = "ARTIST_ACTIVE_LIMIT_REACHED",
  ARTIST_TOTAL_LIMIT_REACHED = "ARTIST_TOTAL_LIMIT_REACHED",
  /** The host's cap on songs waiting at once is reached; opens again as songs play */
  LINE_FULL = "LINE_FULL",
  THIS_ARTIST_ACTIVE_LIMIT_REACHED = "THIS_ARTIST_ACTIVE_LIMIT_REACHED",
  THIS_ARTIST_TOTAL_LIMIT_REACHED = "THIS_ARTIST_TOTAL_LIMIT_REACHED",
  THIS_ARTIST_FREE_LIMIT_REACHED = "THIS_ARTIST_FREE_LIMIT_REACHED",
}

export interface TierEligibilityInfo {
  tierSnapshotId?: string; // null/undefined means Free line
  isFree: boolean;
  available: boolean;
  reason: SubmissionEligibilityReason;
  // Safe UI metadata
  name: string;
  priceCents: number;
  priorityRank: number;
  colorSlot?: string;
  /** Songs included for one payment (1 for the free line). */
  trackCount: number;
  /** The normal price while a skip sale is on (priceCents is the sale price) */
  regularPriceCents?: number;
  saleEndsAt?: string;
}

export interface SubmissionEligibilityResponse {
  liveSessionId: string;
  free: TierEligibilityInfo;
  priorityTiers: TierEligibilityInfo[];
  artistLimits: import("@platform/types").ArtistLimitStatus;
}

export interface HostManualTierChangeDto {
  destinationType: "FREE" | "PRIORITY_TIER";
  tierSnapshotId?: string;
}
