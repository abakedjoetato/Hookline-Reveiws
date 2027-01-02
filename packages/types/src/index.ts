export enum PermissionOverrideType {
  GRANT = "GRANT",
  DENY = "DENY",
}

export enum Role {
  USER = "USER",
  HOST = "HOST",
  MODERATOR = "MODERATOR",
  OWNER_ADMIN = "OWNER_ADMIN",
}

export enum AccountStatus {
  ACTIVE = "ACTIVE",
  PENDING_EMAIL_VERIFICATION = "PENDING_EMAIL_VERIFICATION",
  SUSPENDED = "SUSPENDED",
  BANNED = "BANNED",
  DEACTIVATED = "DEACTIVATED",
  DELETION_PENDING = "DELETION_PENDING",
}

export enum HostApplicationStatus {
  DRAFT = "DRAFT",
  SUBMITTED = "SUBMITTED",
  UNDER_REVIEW = "UNDER_REVIEW",
  MORE_INFORMATION_REQUIRED = "MORE_INFORMATION_REQUIRED",
  PAYMENT_VERIFICATION_REQUIRED = "PAYMENT_VERIFICATION_REQUIRED",
  APPROVED = "APPROVED",
  REJECTED = "REJECTED",
  SUSPENDED = "SUSPENDED",
  REVOKED = "REVOKED",
  WITHDRAWN = "WITHDRAWN",
}

export enum StreamingPlatform {
  KICK = "KICK",
  YOUTUBE = "YOUTUBE",
  TIKTOK = "TIKTOK",
  FACEBOOK = "FACEBOOK",
  TWITCH = "TWITCH",
}

export enum PayoutProvider {
  STRIPE = "STRIPE",
}

export enum LiveSessionStatus {
  SCHEDULED = "SCHEDULED",
  PREPARING = "PREPARING",
  LIVE = "LIVE",
  PAUSED = "PAUSED",
  ENDING = "ENDING",
  ENDED = "ENDED",
  CANCELLED = "CANCELLED",
}

export enum ReservationStatus {
  ACTIVE = "ACTIVE",
  CONSUMED = "CONSUMED",
  EXPIRED = "EXPIRED",
  RELEASED = "RELEASED",
  CANCELLED = "CANCELLED",
}

export enum QueueStatus {
  AWAITING_PAYMENT = "AWAITING_PAYMENT",
  QUEUED = "QUEUED",
  NEXT = "NEXT",
  PLAYING = "PLAYING",
  PAUSED = "PAUSED",
  COMPLETED = "COMPLETED",
  SKIPPED = "SKIPPED",
  REJECTED = "REJECTED",
  REMOVED = "REMOVED",
  CARRIED_OVER = "CARRIED_OVER",
  REFUND_PENDING = "REFUND_PENDING",
  REFUNDED = "REFUNDED",
  EXPIRED = "EXPIRED",
  MOVED_TO_HISTORY = "MOVED_TO_HISTORY",
}

export enum QueueBatchOperationType {
  MOVE_TO_HISTORY = "MOVE_TO_HISTORY",
  REINSERT_TO_QUEUE = "REINSERT_TO_QUEUE",
  REMOVE_FROM_ACTIVE_QUEUE = "REMOVE_FROM_ACTIVE_QUEUE",
}

export enum TierColorSlot {
  FREE_LINE = "FREE_LINE",
  TIER_COLOR_1 = "TIER_COLOR_1",
  TIER_COLOR_2 = "TIER_COLOR_2",
  TIER_COLOR_3 = "TIER_COLOR_3",
  TIER_COLOR_4 = "TIER_COLOR_4",
  TIER_COLOR_5 = "TIER_COLOR_5",
  TIER_COLOR_6 = "TIER_COLOR_6",
  TIER_COLOR_7 = "TIER_COLOR_7",
  TIER_COLOR_8 = "TIER_COLOR_8",
  TIER_COLOR_9 = "TIER_COLOR_9",
  TIER_COLOR_10 = "TIER_COLOR_10",
}

export enum PaymentStatus {
  CREATED = "CREATED",
  REQUIRES_ACTION = "REQUIRES_ACTION",
  AUTHORIZED = "AUTHORIZED",
  CAPTURED = "CAPTURED",
  SETTLED = "SETTLED",
  FAILED = "FAILED",
  CANCELLED = "CANCELLED",
  PARTIALLY_REFUNDED = "PARTIALLY_REFUNDED",
  REFUNDED = "REFUNDED",
  DISPUTED = "DISPUTED",
  CHARGEBACK = "CHARGEBACK",
}

export enum HostEarningStatus {
  PAYMENT_PENDING = "PAYMENT_PENDING",
  ALLOCATED_TO_STRIPE = "ALLOCATED_TO_STRIPE",
  REVERSED = "REVERSED",
  REFUNDED = "REFUNDED",
  DISPUTED = "DISPUTED",
}

export enum PayoutStatus {
  PENDING = "PENDING",
  IN_TRANSIT = "IN_TRANSIT",
  PAID = "PAID",
  FAILED = "FAILED",
  CANCELLED = "CANCELLED",
}

export enum ReportStatus {
  OPEN = "OPEN",
  UNDER_REVIEW = "UNDER_REVIEW",
  ACTIONED = "ACTIONED",
  DISMISSED = "DISMISSED",
  APPEALED = "APPEALED",
  CLOSED = "CLOSED",
}

export enum BanScope {
  ACCOUNT = "ACCOUNT",
  HOST_PRIVILEGES = "HOST_PRIVILEGES",
  SUBMISSIONS = "SUBMISSIONS",
  PAYMENTS = "PAYMENTS",
  PAYOUTS = "PAYOUTS",
  CONTENT_UPLOAD = "CONTENT_UPLOAD",
  IP = "IP",
  NETWORK = "NETWORK",
  DEVICE_RISK = "DEVICE_RISK",
  FULL_PLATFORM = "FULL_PLATFORM",
}

export enum TrackSourceType {
  UPLOADED_AUDIO = "UPLOADED_AUDIO",
  YOUTUBE = "YOUTUBE",
  SOUNDCLOUD = "SOUNDCLOUD",
  SPOTIFY = "SPOTIFY",
  BANDCAMP = "BANDCAMP",
  DIRECT_AUDIO_URL = "DIRECT_AUDIO_URL",
  OTHER_EXTERNAL = "OTHER_EXTERNAL",
}

export enum PlaybackCapability {
  NATIVE_AUDIO = "NATIVE_AUDIO",
  EMBEDDED_PLAYER = "EMBEDDED_PLAYER",
  EXTERNAL_ONLY = "EXTERNAL_ONLY",
  UNSUPPORTED = "UNSUPPORTED",
}

export enum ProcessingState {
  UPLOADING = "UPLOADING",
  PROCESSING = "PROCESSING",
  READY = "READY",
  FAILED = "FAILED",
}

export enum UploadIntentStatus {
  PENDING = "PENDING",
  PROCESSING = "PROCESSING",
  COMPLETED = "COMPLETED",
  FAILED = "FAILED",
  EXPIRED = "EXPIRED",
  CANCELLED = "CANCELLED",
}

export enum UploadIntentType {
  TRACK_AUDIO = "TRACK_AUDIO",
  TRACK_ARTWORK = "TRACK_ARTWORK",
}

export enum InvitationStatus {
  PENDING = "PENDING",
  ACCEPTED = "ACCEPTED",
  REVOKED = "REVOKED",
  EXPIRED = "EXPIRED",
}

export enum StripePlatformMode {
  TEST = "TEST",
  LIVE = "LIVE",
}

export enum PaymentEmergencyState {
  PAYMENTS_ENABLED = "PAYMENTS_ENABLED",
  PAYMENTS_PAUSED = "PAYMENTS_PAUSED",
  PAYMENTS_DISABLED = "PAYMENTS_DISABLED",
}

export enum StationStatus {
  ACTIVE = "ACTIVE",
  INACTIVE = "INACTIVE",
  ARCHIVED = "ARCHIVED",
}

export enum AdminPermission {
  ADMIN_PLATFORM_FULL = "ADMIN_PLATFORM_FULL",
  ADMIN_MODERATOR_MANAGE = "ADMIN_MODERATOR_MANAGE",
  ADMIN_ROLE_MANAGE = "ADMIN_ROLE_MANAGE",
  STRIPE_PLATFORM_CONFIGURE = "STRIPE_PLATFORM_CONFIGURE",
  STRIPE_PLATFORM_VIEW_STATUS = "STRIPE_PLATFORM_VIEW_STATUS",
  PAYMENT_CONFIGURATION_MANAGE = "PAYMENT_CONFIGURATION_MANAGE",
  PLATFORM_COMMISSION_MANAGE = "PLATFORM_COMMISSION_MANAGE",
  HOST_APPLICATION_MANAGE = "HOST_APPLICATION_MANAGE",
  USER_BAN_MANAGE = "USER_BAN_MANAGE",
  CONTENT_MODERATE = "CONTENT_MODERATE",
  PAYMENT_RECORD_VIEW = "PAYMENT_RECORD_VIEW",
  REFUND_MANAGE = "REFUND_MANAGE",
  DISPUTE_REVIEW = "DISPUTE_REVIEW",
  AUDIT_LOG_VIEW = "AUDIT_LOG_VIEW",
  PLATFORM_SETTINGS_MANAGE = "PLATFORM_SETTINGS_MANAGE",
}

// ============================================================================
// Worker Job Contracts
// ============================================================================

export enum MediaJobName {
  EXTRACT_AUDIO_METADATA = "EXTRACT_AUDIO_METADATA",
  PROCESS_ARTWORK = "PROCESS_ARTWORK",
  DELETE_USER_MEDIA = "DELETE_USER_MEDIA",
  DELETE_MEDIA_OBJECTS = "DELETE_MEDIA_OBJECTS",
  GENERATE_WAVEFORM = "GENERATE_WAVEFORM",
  TRANSCODE_AUDIO = "TRANSCODE_AUDIO",
  ANALYZE_LOUDNESS = "ANALYZE_LOUDNESS",
  DETECT_SILENCE = "DETECT_SILENCE",
  MALWARE_SCAN = "MALWARE_SCAN",
  CHECK_SENT_SONG = "CHECK_SENT_SONG",
}

export interface ExtractAudioMetadataPayload {
  trackId: string;
  mediaVersionId: string;
  ownerUserId: string;
  objectKey: string;
  correlationId?: string;
}

/** A song file sent without an account, once it's really in a queue */
export interface CheckSentSongPayload {
  trackId: string;
  mediaVersionId: string;
}

export interface ProcessArtworkPayload {
  trackId: string;
  artworkId: string;
  ownerUserId: string;
  objectKey: string;
  correlationId?: string;
}

export interface DeleteUserMediaPayload {
  ownerUserId: string;
  correlationId?: string;
}

export interface DeleteMediaObjectsPayload {
  objectKeys: string[];
  correlationId?: string;
}

export enum StorageStatus {
  AVAILABLE = "AVAILABLE",
  DELETION_PENDING = "DELETION_PENDING",
  DELETED = "DELETED",
  MISSING = "MISSING",
}

export interface User {
  id: string;
  email: string;
  username: string;
  displayName: string;
  accountStatus: AccountStatus;
  emailVerified: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface PublicLiveSessionSummary {
  id: string;
  stationId: string;
  /** Trusted host: gold ring and Top Host plaque, listed first */
  trusted?: boolean;
  rating?: HostRatingSummary;
  /** Songs waiting in the station's queue */
  queueCount?: number;
  stationName: string;
  stationSlug: string;
  hostName: string;
  /** Station photo and banner, for the live tiles */
  profileImageKey?: string | null;
  bannerImageKey?: string | null;
  liveTitle: string;
  status: LiveSessionStatus;
  startedAt: Date | string | null;
  primaryStreamingPlatform: StreamingPlatform;
  streamUrl: string | null;
  submissionsOpen: boolean;
  freeLineOpen: boolean;
  paidSubmissionsOpen: boolean;
  /** Every line the host has in this live */
  lines?: PublicLine[];
}

/**
 * One line a song can wait in during a live: the free line, or one of the
 * host's own paid lines, as listeners see it.
 */
export interface PublicLine {
  /** FREE_LINE_ID, or the id of this live's copy of the paid line */
  id: string;
  name: string;
  isFree: boolean;
  /** What it costs right now (0 on the free line) */
  priceCents: number;
  /** The normal price, while a skip sale lowers it */
  regularPriceCents?: number;
  saleEndsAt?: string;
  /** Songs one payment covers */
  trackCount: number;
  colorSlot: string;
  /** FULL: the host's limit on waiting songs is reached; it opens again as songs play */
  status: "OPEN" | "CLOSED" | "FULL";
}

/** The free line's id wherever lines are listed (paid lines use their own ids) */
export const FREE_LINE_ID = "FREE";

export interface PublicLiveSessionDetail {
  id: string;
  /** Every line the host has in this live: paid lines in the host's order, then the free line */
  lines?: PublicLine[];
  /** The host is streaming this live's audio on TheQueue right now */
  onSiteAudio?: boolean;
  stationId: string;
  stationName: string;
  stationSlug: string;
  hostName: string;
  hostBio: string | null;
  liveTitle: string;
  /** The host's "More information" (rules, what they're looking for). */
  moreInfo?: string | null;
  status: LiveSessionStatus;
  startedAt: Date | string | null;
  primaryStreamingPlatform: StreamingPlatform;
  streamUrl: string | null;
  queueRevision: number;
  submissionsOpen: boolean;
  freeLineOpen: boolean;
  paidSubmissionsOpen: boolean;
  currentQueueEntryId: string | null;
  currentTrack: {
    songName: string;
    artistName: string;
    durationSeconds: number;
    submitterName?: string;
    audioUrl?: string;
    artworkUrl?: string | null;
    spotifyUrl?: string | null;
    artistIdentityId?: string | null;
    /** Host only: link for tracks submitted as a link (YouTube, Suno, ...). */
    externalUrl?: string | null;
    /** Host only: how the track can be played (NATIVE_AUDIO, EMBEDDED_PLAYER, EXTERNAL_ONLY). */
    playbackCapability?: string;
    tierName?: string | null;
    isPriority?: boolean;
    /** Host only: the uploaded song's measured loudness (LUFS), for even volume; null until measured */
    loudnessLufs?: number | null;
    /** Host only: the song's measured true peak (dBTP): how far it can be turned up before clipping */
    truePeakDb?: number | null;
    /** Host only: where the artist says the best part begins, in seconds */
    startAtSeconds?: number | null;
    /** Host only: who made the song */
    credits?: SongCredit[];
  } | null;
}

/** A queue entry as the host sees it in the console. */
export interface HostQueueEntry extends PublicQueueEntry {
  submitterName: string;
  externalUrl: string | null;
  playbackCapability: string;
  explicitContent: boolean;
  /** When it left the queue (played / skipped / removed), for history. */
  endedAt?: string | null;
  /** The tier it's in now (null = free line). */
  tierSnapshotId?: string | null;
  /** Set when the host moved it to a tier for a payment made outside TheQueue. */
  hostGrant?: { at: string; note: string | null } | null;
  /** True when someone paid through TheQueue for this song. */
  paidOnPlatform?: boolean;
  /** Boosted for free by the host's Free skip button */
  freeSkip?: boolean;
  /** The artist swapped the song or artwork while it waited */
  songChangedAt?: Date | string | null;
  /** The artist's note to the host (host-only) */
  artistNote?: string | null;
  /** Someone else paid to move this song up */
  boostedBy?: QueueBoostInfo | null;
  /** This song's artwork; null means show the site's default artwork */
  artworkUrl?: string | null;
  /** Where the artist says the best part begins, in seconds */
  startAtSeconds?: number | null;
  /** Who made the song */
  credits?: SongCredit[];
  /** The host starred it as a pick of the night */
  hostPick?: boolean;
  /**
   * Host only, and only when they turn AI flags on: Modulate's flag for the
   * uploaded file, or LINK for a song sent as a link (never checked). Null:
   * not checked yet, or the check failed. Never sent to listeners.
   */
  aiFlag?: "HUMAN" | "AI_GENERATED" | "AI_VOCAL" | "AI_INSTRUMENTAL" | "LINK" | null;
  /**
   * Host only, and only when an admin has given them sound check: audible
   * defects found in the uploaded file. Absent when the host doesn't have it.
   */
  soundCheck?: SoundCheckInfo | null;
}

export type SoundDefectType = "CLICK" | "SHIMMER" | "RINGING" | "CLIPPING" | "DROPOUT";
export type SoundDefectTier = "UNHEARD" | "LIGHT" | "MEDIUM" | "HEAVY";

/** An automatic review marker: a Heavy defect, with the reason in plain words */
export interface SoundCheckMark {
  /** Seconds into the song */
  at: number;
  type: SoundDefectType;
  /** Short label, e.g. "Heavy click" */
  label: string;
  /** Why it's marked, e.g. "+14 dB over hearing · right channel, razor-sharp edge" */
  note: string;
}

export interface SoundCheckSummary {
  /** Heard defects (Light and up) per type, by tier */
  counts: Record<SoundDefectType, { light: number; medium: number; heavy: number }>;
  /** Defects the music masks (not heard) */
  masked: number;
  /** Share of the song (0-100) with audible vocal/cymbal shimmer */
  shimmerPercent: number;
  /** The worst shimmer stretch */
  shimmerLevel: "NONE" | "LIGHT" | "MEDIUM" | "HEAVY";
  verdict: "CLEAN" | "MINOR" | "NOTICEABLE" | "HEAVY";
  /** Heavy defects, as automatic markers (at most 25) */
  marks: SoundCheckMark[];
  /** Detector version that graded it, e.g. "2.4.0" (same number as the desktop app) */
  detectorVersion?: string;
}

/**
 * Sound check of a queue entry's file. PENDING: waiting to be scanned;
 * LINK: sent as a link, nothing to scan; FAILED: the file couldn't be read.
 */
export interface SoundCheckInfo {
  status: "PENDING" | "DONE" | "FAILED" | "LINK";
  summary?: SoundCheckSummary | null;
}

/** One change in a live's queue log, for catching up after a missed message */
export interface LiveQueueLogEvent {
  sequence: number;
  type: string;
  entryId: string;
  newState: string;
  previousState?: string | null;
  reason?: string | null;
  at: string;
}

/**
 * A cheap check of where a live stands, so the host panel only reloads the
 * queue or the player when something changed (after a reconnect, or on the
 * safety check), and can catch up on what it missed.
 */
export interface LiveSyncState {
  sessionId: string;
  status: string;
  queueRevision: number;
  lastEventSequence: number;
  currentQueueEntryId: string | null;
  /** Changes after the sequence asked for (newest last, at most 50) */
  events: LiveQueueLogEvent[];
  /** True when more than 50 changes were missed: reload everything */
  truncated: boolean;
}

/** A priority tier in this broadcast, for the host's "change priority" picker. */
export interface LiveTierOption {
  tierSnapshotId: string;
  name: string;
  priceCents: number;
  priorityRank: number;
  colorSlot: string;
  trackCount: number;
}

/** The host's queue rules: they change which song plays when the host presses Next */
export interface QueueRules {
  /** After this many paid songs in a row, the first free-line song plays (null = off) */
  freeTurnEvery: number | null;
  /** Don't play the same artist twice in a row (only swaps within the same tier) */
  noSameArtistTwice: boolean;
}

export interface HostQueueResponse {
  /** How many picks of the night the host has used this live (up to 3) */
  picksUsed?: number;
  /** When a queue rule changes which song plays next: that song, and which rule */
  ruleNext?: { entryId: string; reason: "free-turn" | "no-repeat-artist" } | null;
  queueRevision: number;
  currentQueueEntryId: string | null;
  /** Last time the host played a song from the queue (Load next / Play now) */
  lastPlayedAt?: string | null;
  /** The live ends by itself at this time unless the host plays a song (90 min idle) */
  autoEndsAt?: string;
  active: HostQueueEntry[];
  history: HostQueueEntry[];
  tiers: LiveTierOption[];
}

export interface HostTierChangeInput {
  destinationType: "FREE" | "PRIORITY_TIER";
  tierSnapshotId?: string;
  /** The person paid the host some other way (PayPal, gifts, cash…). */
  paidOutside?: boolean;
  note?: string;
}

/** What it costs a person to move one of their waiting songs to each tier. */
export interface UpgradeOptions {
  submissionId: string;
  currentTier: { tierSnapshotId: string; name: string; valueCents: number } | null;
  options: Array<
    LiveTierOption & {
      /** What they pay now: the full price from the free line, or the difference. */
      costCents: number;
      available: boolean;
      reason: string;
      /** The tier's normal price while a skip sale is on (priceCents is the sale price) */
      regularPriceCents?: number;
      saleEndsAt?: string;
    }
  >;
}

/** No skip ever costs less than this after a sale discount */
export const SKIP_SALE_FLOOR_CENTS = 500;

/** A timed sale on paid skips, set by the host */
export interface SkipSale {
  /** PERCENT: `amount` is percent off (1-95). AMOUNT: `amount` is cents off. */
  kind: "PERCENT" | "AMOUNT";
  amount: number;
  /** Station tier ids the sale covers */
  tierIds: string[];
  startedAt: string;
  endsAt: string;
}

/** The host's view: the sale (if one is on) and what each tier costs during it */
export interface HostSkipSaleStatus {
  sale: SkipSale | null;
  tiers: Array<{ id: string; name: string; priceCents: number; salePriceCents: number; isActive: boolean }>;
}

/** Shown to viewers on the station page while a skip sale is on */
export interface PublicSkipSale {
  kind: SkipSale["kind"];
  amount: number;
  endsAt: string;
  tiers: Array<{ name: string; priceCents: number; salePriceCents: number }>;
}

export interface PublicQueueEntry {
  id: string;
  liveSessionId: string;
  status: QueueStatus;
  sortOrder: number;
  priorityRank: number;
  isPriority: boolean;
  tierName: string | null;
  /** Which of the live's lines it's in (PublicLine.id); null when the host keeps that private */
  lineId?: string | null;
  colorSlot: string;
  songName: string;
  artistName: string;
  durationSeconds: number;
  submittedAt: Date | string;
  spotifyUrl?: string | null;
  artistIdentityId?: string | null;
  submitterName?: string;
}

export interface UserSubmissionSummary {
  id: string;
  liveSessionId: string;
  sessionTitle: string;
  sessionStatus: LiveSessionStatus;
  stationName: string;
  songName: string;
  artistName: string;
  durationSeconds: number;
  isPriority: boolean;
  tierName: string | null;
  tierColorSlot: string | null;
  tierSnapshotId?: string | null;
  currentQueueStatus: QueueStatus;
  submittedAt: Date | string;
  spotifyUrl?: string | null;
  artistIdentityId?: string | null;
  queueEntry: {
    id: string;
    status: QueueStatus;
    priorityRank: number;
    sortOrder: number;
  } | null;
  /** The track in the queue now (changes when the artist swaps it) */
  sourceTrackId?: string;
  /** Short-lived artwork link, for songs still waiting */
  artworkUrl?: string | null;
  /** The artist uploaded artwork just for this submission */
  customArtwork?: boolean;
  /** You own this submission's artist and it's still waiting: you can swap the song or artwork */
  canChangeSong?: boolean;
  /** When the artist last changed the song or artwork */
  songChangedAt?: Date | string | null;
  /** Place in line and rough wait while the song waits in a live */
  queuePosition?: { position: number; songsAhead: number; etaSeconds: number } | null;
}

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
  /** The chosen artist is at this host's per-artist limits */
  THIS_ARTIST_ACTIVE_LIMIT_REACHED = "THIS_ARTIST_ACTIVE_LIMIT_REACHED",
  THIS_ARTIST_TOTAL_LIMIT_REACHED = "THIS_ARTIST_TOTAL_LIMIT_REACHED",
  THIS_ARTIST_FREE_LIMIT_REACHED = "THIS_ARTIST_FREE_LIMIT_REACHED",
}

/** Someone a host has blocked from submitting to their station. */
export interface StationBlockedUserSummary {
  userId: string;
  displayName: string;
  username: string;
  reason: string | null;
  blockedAt: string;
}

export interface TierEligibilityInfo {
  tierSnapshotId?: string;
  isFree: boolean;
  available: boolean;
  reason: SubmissionEligibilityReason;
  name: string;
  priceCents: number;
  priorityRank: number;
  colorSlot?: string;
  /** Songs included for one payment (1 for the free line). */
  trackCount: number;
  /** The normal price while a skip sale is on (priceCents is the sale price) */
  regularPriceCents?: number;
  /** When the skip sale on this tier ends */
  saleEndsAt?: string;
}

/** The host's per-person limits and where this person stands against them. */
export interface ArtistLimitStatus {
  maxActive: number | null;
  maxTotal: number | null;
  activeCount: number;
  totalCount: number;
  /** Free-line songs sent this broadcast */
  freeCount?: number;
  /** How many more songs this person can add right now; null = no limit. */
  remaining: number | null;
  /** False: the limits only cover free-line songs; paid songs skip them. */
  appliesToPaid: boolean;
  /** The chosen artist's own limits, when the host set any */
  artist?: (ArtistLimitStatus & { maxFree: number | null }) | null;
}

export interface SubmissionEligibilityResponse {
  liveSessionId: string;
  free: TierEligibilityInfo;
  priorityTiers: TierEligibilityInfo[];
  artistLimits: ArtistLimitStatus;
}

// ============================================================================
// Artist Identity Types
// ============================================================================

export interface ArtistIdentity {
  id: string;
  userId: string;
  artistName: string;
  normalizedArtistName?: string;
  spotifyUrl?: string | null;
  biography?: string | null;
  profileImageKey?: string | null;
  isDefault?: boolean;
  isPublic?: boolean;
  createdAt: Date | string;
  updatedAt: Date | string;
  deletedAt?: Date | string | null;
  /** Uploaded artist picture, ready to use in <img src>. */
  profileImageUrl?: string | null;
}

export interface ArtistIdentitySummary {
  id: string;
  userId: string;
  artistName: string;
  spotifyUrl?: string | null;
  biography?: string | null;
  profileImageKey?: string | null;
  isDefault: boolean;
  trackCount?: number;
  submissionCount?: number;
  createdAt: Date | string;
  updatedAt: Date | string;
  /** Uploaded artist picture, ready to use in <img src>. */
  profileImageUrl?: string | null;
}

export interface CreateArtistIdentityDto {
  artistName: string;
  spotifyUrl?: string | null;
  biography?: string | null;
  profileImageKey?: string | null;
  isDefault?: boolean;
}

export interface UpdateArtistIdentityDto {
  artistName?: string;
  spotifyUrl?: string | null;
  biography?: string | null;
  profileImageKey?: string | null;
  isDefault?: boolean;
}

export interface TrackSummary {
  id: string;
  userId: string;
  artistIdentityId?: string | null;
  songName: string;
  albumName?: string | null;
  explicitContent: boolean;
  bpm?: number | null;
  musicalKey?: string | null;
  durationSeconds: number;
  processingState: ProcessingState;
  isPublic?: boolean;
  /** Owner-only link to the track's current artwork. */
  artworkUrl?: string | null;
  /** Set for tracks added by link (YouTube, Spotify, Suno, ...). */
  externalUrl?: string | null;
  linkPlatform?: string | null;
  sourceType?: string;
  playbackCapability?: string;
  artistIdentity?: {
    id: string;
    artistName: string;
    spotifyUrl?: string | null;
  } | null;
  /** "Start here": where the best part begins, in seconds */
  startAtSeconds?: number | null;
  /** Who made the song, as the artist listed them */
  credits?: SongCredit[];
  createdAt: Date | string;
  updatedAt: Date | string;
}

/** Roles an artist can credit on a song */
export const SONG_CREDIT_ROLES = ["FEATURED_ARTIST", "PRODUCER", "WRITER", "MIX_ENGINEER", "MASTERING_ENGINEER", "OTHER"] as const;
export type SongCreditRole = (typeof SONG_CREDIT_ROLES)[number];

export interface SongCredit {
  name: string;
  role: SongCreditRole;
}

export interface CreateTrackUploadUrlDto {
  artistName: string;
  songName: string;
  artistIdentityId?: string | null;
  spotifyUrl?: string | null;
  albumName?: string;
  explicitContent?: boolean;
  bpm?: number;
  musicalKey?: string;
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  /** SHA-256 of the file (lowercase hex), so the same file isn't uploaded twice */
  sha256?: string;
}

export interface CreateUploadUrlResponse {
  trackId: string;
  uploadIntentId: string;
  uploadUrl: string;
  expiresAt: Date | string;
}

export interface CreateSubmissionDto {
  sourceTrackId: string;
  /** Extra songs for a priority tier that includes several (one payment covers all). */
  additionalTrackIds?: string[];
  /** Multi-song tier: slots used on songs already waiting in this host's queue */
  boostQueueEntryIds?: string[];
  /** Multi-song tier: slots that boost a random free-line song when payment completes */
  randomFreeLineCount?: number;
  artistIdentityId?: string | null;
  tierSnapshotId?: string;
  /** Optional note to the host (up to 300 characters), shown under the song in their player */
  noteToHost?: string;
}

export interface CreateSubmissionResponse {
  submission: {
    id: string;
    submittingUserId: string;
    sourceTrackId: string;
    artistIdentityId?: string | null;
    liveSessionId: string;
    isPriority: boolean;
    priorityTierSnapshotId?: string | null;
    currentQueueStatus: QueueStatus;
    submittedAt: Date | string;
  };
  queueEntry: {
    id: string;
    liveSessionId: string;
    submissionId: string;
    status: QueueStatus;
    priorityRank: number;
    sortOrder: number;
  };
  /** Stripe's checkout page; send the person there to pay. */
  checkoutUrl?: string | null;
  paymentId?: string;
  clientSecret?: string;
}

export interface UpgradeSubmissionDto {
  tierSnapshotId: string;
}

export interface UpgradeSubmissionResponse {
  submission: {
    id: string;
    submittingUserId: string;
    sourceTrackId: string;
    artistIdentityId?: string | null;
    liveSessionId: string;
    isPriority: boolean;
    priorityTierSnapshotId?: string | null;
    currentQueueStatus: QueueStatus;
    submittedAt: Date | string;
  };
  queueEntry: {
    id: string;
    liveSessionId: string;
    submissionId: string;
    status: QueueStatus;
    priorityRank: number;
    sortOrder: number;
  };
  /** Stripe's checkout page; send the person there to pay. */
  checkoutUrl?: string | null;
  paymentId?: string;
  /** @deprecated card-form payments; checkout pages are used now */
  clientSecret?: string;
  /** What this upgrade charges: the full price from the free line, or the difference. */
  amountCents?: number;
}

// ============================================================================
// Theme & Global Site Customization Types
// ============================================================================

export interface ThemeTokens {
  primaryColor: string;
  primaryHoverColor: string;
  secondaryColor: string;
  accentColor: string;
  backgroundColor: string;
  surfaceColor: string;
  textColor: string;
  mutedTextColor: string;
  borderColor: string;
  liveColor: string;
  successColor: string;
  warningColor: string;
  dangerColor: string;
}

export interface PublicThemeConfig {
  siteName: string;
  primaryLogoUrl: string | null;
  alternateLogoUrl: string | null;
  faviconUrl: string | null;
  /** Shown on the stream overlay when a track has no artwork. */
  defaultArtworkUrl: string | null;
  /** Shown on stations running Song Wars when the host hasn't set their own picture. */
  songWarsImageUrl: string | null;
  tokens: ThemeTokens;
  updatedAt: string;
}

export interface AdminCustomizationConfig extends PublicThemeConfig {
  id: string;
  customCss: string | null;
  updatedByUserId: string | null;
}

export interface UpdateCustomizationDto {
  siteName?: string;
  primaryLogoUrl?: string | null;
  alternateLogoUrl?: string | null;
  faviconUrl?: string | null;
  defaultArtworkUrl?: string | null;
  songWarsImageUrl?: string | null;
  tokens?: Partial<ThemeTokens>;
  primaryColor?: string;
  primaryHoverColor?: string;
  secondaryColor?: string;
  accentColor?: string;
  backgroundColor?: string;
  surfaceColor?: string;
  textColor?: string;
  mutedTextColor?: string;
  borderColor?: string;
  liveColor?: string;
  successColor?: string;
  warningColor?: string;
  dangerColor?: string;
  customCss?: string | null;
}

// ============================================================================
// User Account, Profile & Session Types
// ============================================================================

export interface UserProfile {
  id: string;
  email: string;
  username: string;
  displayName: string;
  bio?: string | null;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  country?: string | null;
  websiteUrl?: string | null;
  spotifyProfileUrl?: string | null;
  genres?: string[];
  accountStatus: AccountStatus;
  emailVerified: boolean;
  roles: Role[];
  permissions: string[];
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface PublicUserProfile {
  id: string;
  username: string;
  displayName: string;
  bio?: string | null;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  country?: string | null;
  websiteUrl?: string | null;
  spotifyProfileUrl?: string | null;
  genres?: string[];
  artistIdentities: {
    id: string;
    artistName: string;
    spotifyUrl?: string | null;
    biography?: string | null;
  }[];
  publicTracks: TrackSummary[];
  stats: {
    publicTracksCount: number;
    artistIdentitiesCount: number;
    joinedDate: string;
  };
  /** Artist badges (submissions, plays, time on TheQueue, priority, Weekly Top 3, tips) */
  badges?: Badge[];
  /** Set when this person is a host */
  host?: {
    stationName: string;
    stationSlug: string;
    trusted: boolean;
    rating: HostRatingSummary;
    badges: Badge[];
  } | null;
}

export interface RegisterDto {
  email: string;
  username: string;
  displayName: string;
  password: string;
  passwordConfirmation?: string;
  confirmPassword?: string;
}

export interface RegisterResponseDto {
  success: boolean;
  message: string;
  user?: UserProfile;
}

export interface UpdateUserProfileDto {
  displayName?: string;
  bio?: string;
  avatarUrl?: string;
  country?: string;
  websiteUrl?: string;
  spotifyProfileUrl?: string;
}

export interface ChangePasswordDto {
  currentPassword?: string;
  newPassword: string;
}

export interface UserSessionInfo {
  id: string;
  createdAt: Date | string;
  lastSeenAt: Date | string;
  ipAddress?: string | null;
  userAgent?: string | null;
  isCurrent: boolean;
}

export interface SecurityEventLog {
  id: string;
  eventType: string;
  createdAt: Date | string;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface UserPreferencesDto {
  emailNotifications: boolean;
  marketingEmails: boolean;
  soundEffects: boolean;
  themeMode: "dark" | "system";
  /** Appear in hosts' public "Top supporters" lists (on unless the user opts out) */
  showInSupporterLists: boolean;
  /** Bell alerts when my song is up next, playing, played or skipped (on unless turned off) */
  songAlerts: boolean;
}

// ============================================================================
// Host, Station, Stripe Connect & Platform Settings Types
// ============================================================================

export interface PlatformSettingsDto {
  requireManualHostApproval: boolean;
  allowPublicRegistrations?: boolean;
  maxActiveStations?: number;
  maintenanceMode?: boolean;
  updatedAt?: Date | string;
  updatedByUserId?: string | null;
}

export type PlatformSettings = PlatformSettingsDto;

export interface UpdatePlatformSettingsDto {
  requireManualHostApproval: boolean;
}

export interface HostProfileSummary {
  id: string;
  userId: string;
  publicHostName: string;
  normalizedHostName: string;
  hostSlug: string;
  normalizedHostSlug: string;
  isApproved: boolean;
  biography?: string | null;
  profileImageKey?: string | null;
  bannerImageKey?: string | null;
  primaryStreamingPlatform: StreamingPlatform;
  primaryStreamingProfileUrl?: string | null;
  country?: string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface StationSummary {
  id: string;
  hostId: string;
  /** Discord invite; the station page shows a Join Discord button when set */
  discordUrl?: string | null;
  stationName: string;
  normalizedStationName: string;
  slug: string;
  description?: string | null;
  profileImageKey?: string | null;
  bannerImageKey?: string | null;
  status: StationStatus;
  isPublicVisible: boolean;
  isApproved: boolean;
  primaryStreamingPlatform: StreamingPlatform;
  streamUrl?: string | null;
  acceptedContentRules?: string | null;
  explicitContentAllowed: boolean;
  maxTrackDurationSeconds: number;
  maxQueueSize: number;
  isLive?: boolean;
  currentLiveSessionId?: string | null;
  hostName?: string;
  /** Songs waiting in the station's queue (public listings only) */
  queueCount?: number;
  /** Trusted host: gold ring and Top Host plaque, listed first (public listings only) */
  trusted?: boolean;
  rating?: HostRatingSummary;
  /** When the host's next scheduled live starts (public listings only) */
  nextLiveAt?: string | null;
  /** When the host's last live ended (public listings only) */
  lastLiveAt?: string | null;
  /** The host's next event, if one is planned (public listings only) */
  nextEvent?: UpcomingEvent | null;
  createdAt: Date | string;
  updatedAt: Date | string;
}

/** Station settings only the host sees and can edit at any time, live or offline. */
export interface HostStationSettings {
  repeatsAllowed: boolean;
  duplicateTracksAllowed: boolean;
  publicQueueVisibilityMode:
    | "SHOW_FULL_TRACK_INFORMATION"
    | "SHOW_ARTIST_ONLY"
    | "SHOW_POSITION_ONLY"
    | "HIDE_PUBLIC_QUEUE";
  showSongNamePublicly: boolean;
  showArtistNamePublicly: boolean;
  showTierPublicly: boolean;
  showCurrentTrackPublicly: boolean;
  /** The songs already played, on the station page */
  showRecentlyPlayedPublicly: boolean;
  /** Pre-filled into Go Live; the live session's own toggles win while live. */
  defaultSubmissionsOpen: boolean;
  defaultFreeLineOpen: boolean;
  defaultPaidSubmissionsOpen: boolean;
  /** Per person, across free and paid. null = unlimited. Applies immediately, even mid-broadcast. */
  maxActivePerArtist: number | null;
  maxTotalPerArtist: number | null;
  /** Free-line songs per person per broadcast. null = unlimited. */
  freeTracksPerArtist: number | null;
  /** Each artist (one artist profile), across free and paid. null = unlimited. */
  artistMaxActive: number | null;
  artistMaxTotal: number | null;
  /** Free-line songs per artist per broadcast. null = unlimited. */
  artistFreePerLive: number | null;
  /** Whether paid priority songs count toward (and are held back by) the limits above. */
  paidCountsTowardLimits: boolean;
  /** The current broadcast's title when live, else the saved title for the next one. */
  liveTitle: string | null;
  /** Station priority tier a free skip boosts a random free-line song to. null = not set. */
  freeSkipTierId: string | null;
  /** Show "Top supporters" on the station page */
  showTopSupporters: boolean;
  /** Even volume in the host's player (saved for the station, so it follows the host to any device) */
  evenVolume: EvenVolumeSettings;
  /** Show the private AI music flags in the console (off by default) */
  showAiFlags: boolean;
  /** The host streams on TheQueue instead of TikTok/Twitch (off by default) */
  streamOnSite?: boolean;
  /** Send artists bell alerts when their song is up next, playing, played or skipped (on by default) */
  songAlerts: boolean;
  /** Rules for which song plays when the host presses Next (both off by default) */
  queueRules: QueueRules;
  /** People can send a free-line song link without an account (off by default) */
  guestSubmissions: boolean;
  /** People without an account can send song files too, not only links */
  guestFiles: boolean;
  /** Most songs waiting at once, per line (null = no cap) */
  queueCaps: QueueCaps;
}

/** Most songs allowed to wait at once. Tiers are keyed by the station tier's id. */
export interface QueueCaps {
  freeLine: number | null;
  tiers: Record<string, number | null>;
}

export interface FreeSkipResponse {
  success: boolean;
  entryId: string;
  tierName: string;
  songName: string;
  artistName: string;
  submitterName: string;
}

export type HostStationDetail = StationSummary & {
  hostSettings?: HostStationSettings;
  isLive?: boolean;
  currentSessionId?: string | null;
  currentSession?: PublicLiveSessionDetail | null;
  /** While offline: the host's most recent live, so its queue and history stay on screen */
  lastLiveSessionId?: string | null;
  /** The host may stream audio on TheQueue (on unless an admin blocked them) */
  onSiteStreamingAllowed?: boolean;
  /** The host agreed to the streaming terms */
  onSiteStreamingTermsAccepted?: boolean;
};

/** Links to listen to one song from a host's queue or history (host only) */
export interface HostEntryListen {
  entryId: string;
  songName: string;
  artistName: string;
  durationSeconds: number;
  submitterName?: string;
  spotifyUrl?: string | null;
  /** Uploaded songs: a short-lived link to the file */
  audioUrl: string | null;
  artworkUrl: string | null;
  /** Songs sent as a link play on their own site */
  externalUrl: string | null;
}

export interface PublicStationDetail {
  id: string;
  /** The host streams on TheQueue (not TikTok/Twitch) */
  streamsOnSite?: boolean;
  stationName: string;
  hostname: string;
  slug: string;
  description?: string | null;
  profileImageKey?: string | null;
  bannerImageKey?: string | null;
  primaryStreamingPlatform: StreamingPlatform;
  streamUrl?: string | null;
  acceptedContentRules?: string | null;
  explicitContentAllowed: boolean;
  maxTrackDurationSeconds: number;
  maxQueueSize: number;
  hostName: string;
  hostBio?: string | null;
  isLive: boolean;
  currentSession: PublicLiveSessionDetail | null;
  /** HIDE_PUBLIC_QUEUE means the host keeps the queue private. */
  publicQueueVisibilityMode?: string;
  /** The host can receive tips (Stripe connected). Tips work live or offline. */
  tipsEnabled?: boolean;
  /** Songs waiting in the station's queue */
  queueCount?: number;
  /** Trusted host ("Top Host") */
  trusted?: boolean;
  rating?: HostRatingSummary;
  hostBadges?: Badge[];
  /** Discord invite; shown as a Join Discord button when set */
  discordUrl?: string | null;
  /** Weekly schedule (empty when the host hasn't set one) */
  schedule?: ScheduleSlot[];
  followerCount?: number;
  /** A skip sale the host is running right now */
  skipSale?: PublicSkipSale | null;
  /** This station shares another host's live in a collab; currentSession is that live */
  collab?: PublicCollabInfo | null;
}

export interface HostApplicationSummary {
  id: string;
  applicantUserId: string;
  applicantUser?: {
    id: string;
    email: string;
    username: string;
    displayName: string;
  };
  publicHostName: string;
  normalizedHostName: string;
  primaryStreamingPlatform: StreamingPlatform;
  primaryStreamingProfileUrl: string;
  country: string;
  biography?: string | null;
  acceptedGenres?: string | null;
  exampleLivestreamLinks?: string | null;
  payoutOnboardingStatus: string;
  status: HostApplicationStatus;
  reviewedByUserId?: string | null;
  rejectionReasonCode?: string | null;
  internalRejectionNotes?: string | null;
  userFacingRejectionReason?: string | null;
  submittedAt: Date | string;
  reviewedAt?: Date | string | null;
  createdAt: Date | string;
  updatedAt: Date | string;
  stripeConnected: boolean;
  stripeAccountId?: string | null;
  stripeChargesEnabled: boolean;
  stripePayoutsEnabled: boolean;
  stripeDetailsSubmitted: boolean;
  isEligibleForApproval: boolean;
  stationSlug?: string | null;
  /** When the applicant last edited the application after sending it. */
  lastEditedAt?: Date | string | null;
}

export type AdminHostApplicationDetail = HostApplicationSummary;

/** One step in an application's history, as the applicant sees it. */
export interface HostApplicationHistoryEntry {
  kind: "STATUS" | "EDITED";
  status: HostApplicationStatus;
  at: Date | string;
  /** Only notes meant for the applicant (e.g. a rejection reason). */
  note?: string | null;
}

export interface HostOnboardingStatus {
  hasApplication: boolean;
  application: HostApplicationSummary | null;
  stripeConnected: boolean;
  stripeAccountId: string | null;
  stripeChargesEnabled: boolean;
  stripePayoutsEnabled: boolean;
  stripeDetailsSubmitted: boolean;
  isEligibleForApproval: boolean;
  isApproved: boolean;
  status: HostApplicationStatus | "NOT_STARTED";
  station: StationSummary | null;
  requireManualHostApproval: boolean;
  /** Newest first. Empty when there is no application. */
  history?: HostApplicationHistoryEntry[];
  /** The application is still waiting for review, so the applicant can edit it. */
  canEditApplication?: boolean;
  /** The last application was rejected or withdrawn, so a new one can be sent. */
  canReapply?: boolean;
}

export type UpdateHostApplicationDto = Omit<CreateHostApplicationDto, "acceptHostTerms" | "termsVersion">;

export interface CreateHostApplicationDto {
  publicHostName: string;
  primaryStreamingPlatform: StreamingPlatform;
  primaryStreamingProfileUrl: string;
  country: string;
  biography?: string;
  acceptedGenres?: string;
  exampleLivestreamLinks?: string;
  acceptHostTerms: boolean;
  termsVersion?: string;
}

export interface StripeConnectLinkResponse {
  accountLinkUrl: string;
  accountId: string;
  expiresAt?: Date | string;
}

export interface StripeConnectStatusResponse {
  connected: boolean;
  accountId: string | null;
  detailsSubmitted: boolean;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  isComplete: boolean;
}

/** A saved set of Go Live choices the host can pick in one tap */
export interface ShowPreset {
  id: string;
  name: string;
  liveTitle: string;
  streamUrl: string | null;
  submissionsOpen: boolean;
  freeLineOpen: boolean;
  paidSubmissionsOpen: boolean;
}

export interface ShowPresetsResponse {
  items: ShowPreset[];
}

export interface UpdateStationDto extends Partial<HostStationSettings> {
  description?: string | null;
  /** Discord invite link; "" or null removes the Join Discord button */
  discordUrl?: string | null;
  profileImageKey?: string | null;
  bannerImageKey?: string | null;
  primaryStreamingPlatform?: StreamingPlatform;
  streamUrl?: string | null;
  acceptedContentRules?: string | null;
  explicitContentAllowed?: boolean;
  maxTrackDurationSeconds?: number;
  maxQueueSize?: number;
}

export interface GoLiveDto {
  liveTitle: string;
  primaryStreamingPlatform: StreamingPlatform;
  streamUrl?: string | null;
  submissionsOpen?: boolean;
  freeLineOpen?: boolean;
  paidSubmissionsOpen?: boolean;
}

export interface StationPriorityTier {
  id: string;
  stationId: string;
  name: string;
  description?: string | null;
  priceCents: number;
  priorityRank: number;
  colorSlot: string;
  isActive: boolean;
  isUpgradeEnabled: boolean;
  /** Songs included per purchase. */
  trackCount: number;
  sortOrder: number;
  createdAt: Date | string;
  updatedAt: Date | string;
}

export interface CreateStationPriorityTierDto {
  name: string;
  description?: string | null;
  priceCents: number;
  /** Ignored: rank is set from price */
  priorityRank?: number;
  colorSlot: string;
  isActive?: boolean;
  isUpgradeEnabled?: boolean;
  trackCount?: number;
}

export interface UpdateStationPriorityTierDto {
  name?: string;
  description?: string | null;
  priceCents?: number;
  priorityRank?: number;
  colorSlot?: string;
  isActive?: boolean;
  isUpgradeEnabled?: boolean;
  trackCount?: number;
  sortOrder?: number;
}

export interface ReorderStationPriorityTiersDto {
  tierIds: string[];
}

// ============================================================================
// Host Income (net = host's 85% share minus refunded host share, USD cents)
// ============================================================================

export interface HostEarningsTotals {
  grossCents: number;
  netHostCents: number;
  refundedHostCents: number;
  paidSubmissions: number;
}

export interface HostEarningsYearRow {
  year: number;
  grossCents: number;
  netHostCents: number;
  paidSubmissions: number;
}

export interface HostEarningsLiveRow {
  liveSessionId: string;
  liveTitle: string;
  stationName: string;
  status: LiveSessionStatus;
  startedAt: string;
  endedAt: string | null;
  grossCents: number;
  netHostCents: number;
  paidSubmissions: number;
}

export interface HostEarningsSummary {
  currency: "USD";
  timeZone: string;
  total: HostEarningsTotals;
  yearly: HostEarningsYearRow[];
  perLive: HostEarningsLiveRow[];
}

export interface HostLiveEarnings {
  liveSessionId: string;
  currency: "USD";
  grossCents: number;
  netHostCents: number;
  paidSubmissions: number;
}

// ============================================================================
// Legal & Terms of Service Models
// ============================================================================

export type LegalAcceptanceSource =
  | "SIGNUP"
  | "HOST_APPLICATION"
  | "HOST_GO_LIVE"
  | "TERMS_UPDATE"
  | "STATION_ACTIVATION";

export interface LegalDocumentMetadata {
  slug: string;
  title: string;
  version: string;
  effectiveDate: string;
  lastUpdated: string;
  legalEntityName: string;
  legalContactEmail: string;
  copyrightContactEmail: string;
  legalMailingAddress: string;
  governingJurisdiction: string;
  sectionsCount: number;
}

export interface LegalAcceptanceRecord {
  id: string;
  userId: string;
  documentSlug: string;
  version: string;
  acceptanceSource: LegalAcceptanceSource;
  acceptedAt: string;
  ipAddress?: string;
  userAgent?: string;
}

export interface RecordLegalAcceptanceDto {
  documentSlug?: string;
  version: string;
  acceptanceSource: LegalAcceptanceSource;
}

export interface LegalAcceptanceStatusResponse {
  currentVersion: string;
  isAccepted: boolean;
  lastAcceptedVersion?: string | null;
  lastAcceptedAt?: string | null;
  history: LegalAcceptanceRecord[];
}

// ============================================================================
// Weekly Top 3 & Playback Analytics Models
// ============================================================================

export interface WeeklyTop3Period {
  start: string; // ISO UTC string corresponding to Saturday 00:00 America/New_York
  end: string;   // ISO UTC string corresponding to next Saturday 00:00 America/New_York
  timeZone: "America/New_York";
  formattedRange: string; // e.g. "Aug 29, 2026 – Sep 5, 2026"
  periodKey: string;     // e.g. "2026-08-29"
}

export interface WeeklyTop3Item {
  rank: number; // 1, 2, or 3
  trackId: string;
  songName: string;
  artistName: string;
  qualifyingPlayCount: number;
  lastQualifyingPlayAt?: string; // ISO string
  spotifyUrl?: string | null;
  artistIdentityId?: string | null;
}

export interface WeeklyTop3Response {
  /** null for the site-wide chart */
  stationId: string | null;
  stationName: string;
  hostName: string;
  period: WeeklyTop3Period;
  items: WeeklyTop3Item[];
}

/** One of a host's top supporters: artists who've paid the most for priority with them. */
export interface TopSupporter {
  rank: number;
  artistName: string;
  artistIdentityId: string | null;
  spotifyUrl: string | null;
  /** Paid priority songs they've sent this host */
  prioritySongs: number;
}

/** Station page: amounts are never shown publicly. enabled=false: the host hid the list. */
export interface TopSupportersResponse {
  enabled: boolean;
  items: TopSupporter[];
}

/** The host's own view, with what each supporter paid (after refunds). */
export interface HostTopSupportersResponse {
  enabled: boolean;
  items: (TopSupporter & { totalPaidCents: number })[];
}

// ============================================================================
// Operational Admin Layer Types & Contracts
// ============================================================================

export interface AdminOperationalAlert {
  id: string;
  severity: "CRITICAL" | "WARNING" | "INFO";
  title: string;
  description: string;
  entityType?: string;
  entityId?: string;
  createdAt: string;
  suggestedAction?: string;
}

export interface AdminRecentQueueActivity {
  id: string;
  queueEntryId: string;
  liveSessionId: string;
  actingUserId: string;
  actorName: string;
  eventType: string;
  songName: string;
  artistName: string;
  previousState?: string | null;
  newState?: string | null;
  createdAt: string;
}

export interface AdminDashboardMetrics {
  totalUsers: number;
  activeHosts: number;
  pendingHostApplications: number;
  approvedHosts: number;
  suspendedHosts: number;
  liveStations: number;
  activeLiveSessions: number;
  submissionsToday: number;
  submissionsThisWeek: number;
  paidSubmissions: number;
  freeLineSubmissions: number;
  grossPriorityRevenueCents: number;
  platformRevenueCents: number;
  hostAllocationsCents: number;
  failedPaymentsCount: number;
  pendingPaymentsCount: number;
  alerts: AdminOperationalAlert[];
  recentQueueActivity: AdminRecentQueueActivity[];
}

export interface AdminSubmissionFilterDto {
  search?: string;
  submissionId?: string;
  username?: string;
  artistName?: string;
  songName?: string;
  stationId?: string;
  hostId?: string;
  liveSessionId?: string;
  paymentStatus?: string;
  queueStatus?: string;
  isPriority?: boolean;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}

export interface AdminSubmissionSummary {
  id: string;
  submittingUserId: string;
  submittingUsername: string;
  submittingEmail: string;
  artistIdentityId?: string | null;
  artistName: string;
  songName: string;
  durationSeconds: number;
  explicitContent: boolean;
  stationId: string;
  stationName: string;
  hostId: string;
  hostUsername: string;
  liveSessionId: string;
  isPriority: boolean;
  tierName?: string | null;
  priorityRank: number;
  queueStatus: string;
  paymentStatus?: string | null;
  grossAmountCents?: number | null;
  hostAllocationCents?: number | null;
  platformAllocationCents?: number | null;
  submittedAt: string;
}

export interface AdminSubmissionDetail extends AdminSubmissionSummary {
  trackSnapshot: {
    albumName?: string | null;
    sourceType: string;
    playbackCapability: string;
    mediaVersionId?: string | null;
    artworkS3Key?: string | null;
    audioFileUrl?: string | null;
  };
  paymentDetails?: {
    id: string;
    providerPaymentId?: string | null;
    currency: string;
    status: string;
    settledAt?: string | null;
    allocations?: {
      hostAmountCents: number;
      platformGrossAmountCents: number;
      stripeFeeAmountCents?: number | null;
      platformNetAmountCents?: number | null;
      stripeConnectedAccountDest: string;
    }[];
  } | null;
  queueEntry?: {
    id: string;
    sortOrder: number;
    status: string;
  } | null;
  lifecycleHistory: {
    id: string;
    eventType: string;
    actingUserId: string;
    actorName?: string;
    previousState?: string | null;
    newState?: string | null;
    metadata?: any;
    createdAt: string;
  }[];
  auditLogs: AdminAuditLogRecord[];
}

export interface AdminSubmissionActionDto {
  action: "REMOVE" | "RESTRICT" | "INVESTIGATE_FLAG";
  reason: string;
  adminNotes?: string;
}

export interface AdminUserFilterDto {
  search?: string;
  role?: string;
  accountStatus?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}

export interface AdminUserSummary {
  id: string;
  email: string;
  username: string;
  displayName: string;
  roles: Role[];
  accountStatus: AccountStatus;
  emailVerified: boolean;
  isHost: boolean;
  isAdmin: boolean;
  submissionCount: number;
  artistIdentityCount: number;
  createdAt: string;
  lastLoginAt?: string | null;
}

export interface AdminUserDetail extends AdminUserSummary {
  bio?: string | null;
  country?: string | null;
  artistIdentities: {
    id: string;
    artistName: string;
    spotifyUrl?: string | null;
    isDefault: boolean;
    createdAt: string;
  }[];
  recentSubmissions: {
    id: string;
    songName: string;
    artistName: string;
    stationName: string;
    status: string;
    isPriority: boolean;
    submittedAt: string;
  }[];
  activeSessions: {
    id: string;
    ipAddress?: string;
    userAgent?: string;
    createdAt: string;
    lastSeenAt?: string;
  }[];
  securityLogs: {
    id: string;
    eventType: string;
    ipAddress?: string;
    createdAt: string;
  }[];
}

export interface AdminUserActionDto {
  action: "SUSPEND" | "UNSUSPEND" | "REVOKE_SESSIONS" | "VERIFY_EMAIL";
  reason: string;
}

export interface AdminHostFilterDto {
  search?: string;
  status?: string;
  stripeReadiness?: "READY" | "INCOMPLETE";
  page?: number;
  limit?: number;
}

export interface AdminHostSummary {
  id: string;
  userId: string;
  username: string;
  displayName: string;
  email: string;
  stationId?: string | null;
  stationName?: string | null;
  stationHostname?: string | null;
  applicationStatus: string;
  isSuspended: boolean;
  isLive: boolean;
  stripeConnect: {
    chargesEnabled: boolean;
    payoutsEnabled: boolean;
    detailsSubmitted: boolean;
    providerAccountId?: string | null;
  };
  totalEarningsCents: number;
  createdAt: string;
  /** Trusted ("Top Host") */
  trust?: HostTrustStatus;
  /** Admin gave this host sound check (beta) */
  soundCheckEnabled?: boolean;
  /** Admin blocked this host from streaming audio on TheQueue */
  onSiteStreamingBlocked?: boolean;
}

export interface AdminStationSummary {
  id: string;
  stationName: string;
  hostname: string;
  hostId: string;
  hostUsername: string;
  hostDisplayName: string;
  status: string;
  isLive: boolean;
  currentLiveSessionId?: string | null;
  activeQueueSize: number;
  priorityQueueSize: number;
  freeQueueSize: number;
  submissionsEnabled: boolean;
  publicUrl: string;
  createdAt: string;
}

export interface AdminLiveSessionSummary {
  id: string;
  stationId: string;
  stationName: string;
  hostname: string;
  hostId: string;
  hostUsername: string;
  status: string;
  startedAt: string;
  endedAt?: string | null;
  queueRevision: number;
  totalSubmissions: number;
  activeQueueCount: number;
  currentPlayingTrack?: string | null;
  currentPlayingArtist?: string | null;
  lastPlaybackActivityAt?: string | null;
}

export interface AdminLedgerSummary {
  grossVolumeCents: number;
  platformGrossCents: number;
  platformNetCents: number;
  hostAllocationsCents: number;
  stripeFeesCents: number;
  refundedVolumeCents: number;
  settledPaymentsCount: number;
  failedPaymentsCount: number;
  pendingPaymentsCount: number;
}

/**
 * Owner's income panel: what the site keeps from song payments and tips
 * (its share of each payment) after Stripe's processing fees and refunds.
 * All amounts are USD cents.
 */
export interface AdminIncomeTotals {
  /** Everything viewers paid, hosts' share included */
  chargedCents: number;
  /** The site's share of those payments, before fees */
  siteShareCents: number;
  /** Stripe's processing fees (they come out of the site's share) */
  stripeFeesCents: number;
  /** The site's share given back on refunds */
  refundsCents: number;
  /** siteShareCents - stripeFeesCents - refundsCents */
  netCents: number;
  /** Paid song payments and tips counted */
  paymentsCount: number;
}

export interface AdminIncomePoint {
  /** YYYY-MM-DD for a day, YYYY-MM for a month, in the report's time zone */
  key: string;
  chargedCents: number;
  netCents: number;
}

export interface AdminIncomeReport {
  timeZone: string;
  generatedAt: string;
  periods: {
    today: AdminIncomeTotals;
    week: AdminIncomeTotals;
    month: AdminIncomeTotals;
    allTime: AdminIncomeTotals;
  };
  /** All time, split by where the money came from */
  sources: { songs: AdminIncomeTotals; tips: AdminIncomeTotals };
  /** The last 30 days, oldest first */
  daily: AdminIncomePoint[];
  /** The last 12 months, oldest first */
  monthly: AdminIncomePoint[];
  /** Paid items whose Stripe fee isn't known yet (net is too high by those fees) */
  feesPendingCount: number;
}

export interface AdminLedgerEntryDetail {
  id: string;
  transactionId?: string;
  paymentId?: string;
  submissionId?: string;
  songName?: string;
  artistName?: string;
  stationName?: string;
  hostUsername?: string;
  systemSource: string;
  description: string;
  grossAmountCents: number;
  hostAmountCents: number;
  platformAmountCents: number;
  stripeFeeAmountCents?: number | null;
  currency: string;
  isPosted: boolean;
  effectiveAt: string;
}

export interface AdminCompensatingEntryDto {
  paymentId?: string;
  submissionId?: string;
  description: string;
  hostAmountCents: number;
  platformAmountCents: number;
  reason: string;
}

export interface AdminPaymentFilterDto {
  search?: string;
  submissionId?: string;
  status?: string;
  payingUserId?: string;
  hostId?: string;
  stationId?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}

export interface AdminPaymentSummary {
  id: string;
  submissionId?: string | null;
  providerPaymentId?: string | null;
  payingUserId: string;
  payingUsername: string;
  stationName?: string | null;
  hostUsername?: string | null;
  songName?: string | null;
  grossAmountCents: number;
  hostAllocationCents: number;
  platformAllocationCents: number;
  currency: string;
  status: string;
  isPriority: boolean;
  tierName?: string | null;
  settledAt?: string | null;
  createdAt: string;
}

export interface AdminDiscrepancyItem {
  id: string;
  type:
    | "PAYMENT_SETTLED_NO_ALLOCATION"
    | "PAYMENT_SETTLED_NO_QUEUE_ENTRY"
    | "QUEUE_PRIORITY_NO_PAYMENT"
    | "EXPIRED_ACTIVE_RESERVATION"
    | "STUCK_PENDING_PAYMENT"
    | "DUPLICATE_PAYMENT_SUBMISSION";
  severity: "CRITICAL" | "WARNING" | "INFO";
  title: string;
  details: string;
  paymentId?: string;
  submissionId?: string;
  reservationId?: string;
  detectedAt: string;
  repairable: boolean;
}

export interface AdminReconciliationReport {
  scannedAt: string;
  totalChecked: number;
  discrepanciesCount: number;
  criticalCount: number;
  discrepancies: AdminDiscrepancyItem[];
}

export interface AdminRepairDto {
  discrepancyType: string;
  targetId: string;
  reason: string;
}

export interface AdminRepairResult {
  success: boolean;
  message: string;
  targetId: string;
  repairedAt: string;
}

export interface AdminAuditLogFilterDto {
  search?: string;
  actingAdminUserId?: string;
  actionType?: string;
  targetEntityType?: string;
  targetEntityId?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}

export interface AdminAuditLogRecord {
  id: string;
  actingAdminUserId: string;
  actingAdminUsername: string;
  actingAdminRole: string;
  actionType: string;
  targetEntityType: string;
  targetEntityId: string;
  beforeState?: any;
  afterState?: any;
  reason: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  createdAt: string;
}

export interface AdminMediaFilterDto {
  search?: string;
  ownerUserId?: string;
  storageStatus?: string;
  isPlayed?: boolean;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}

export interface AdminMediaSummary {
  id: string;
  trackId: string;
  songName: string;
  artistName: string;
  ownerUserId: string;
  ownerUsername: string;
  storageStatus: string;
  playbackCapability: string;
  durationSeconds: number;
  fileSizeBytes?: number | null;
  activeQueueCount: number;
  submissionCount: number;
  lastPlayedAt?: string | null;
  createdAt: string;
}

export interface AdminStorageCleanupCandidate {
  trackId: string;
  songName: string;
  ownerUsername: string;
  storageStatus: string;
  reason: string;
  canSafelyDelete: boolean;
  activeQueueCount: number;
}

export interface AdminStorageCleanupReport {
  generatedAt: string;
  totalCandidateTracks: number;
  eligibleForPurgeCount: number;
  blockedByActiveQueueCount: number;
  candidates: AdminStorageCleanupCandidate[];
}

export type AdminExportType = "submissions" | "payments" | "ledger" | "hosts" | "stations";





// ============================================================================
// Tips & host payments
// ============================================================================

export interface CreateTipInput {
  amountCents: number;
  /** Optional note to the host (up to 200 characters) */
  message?: string;
}

export interface CreateTipResponse {
  tipId: string;
  /** Stripe's checkout page; send the person there to pay. */
  checkoutUrl: string;
}

export interface HostTipSummary {
  id: string;
  tipperName: string;
  message: string | null;
  amountCents: number;
  /** What the host receives after the platform fee (and any refund). */
  netCents: number;
  stationName: string;
  createdAt: string;
  refunded: boolean;
}

/** Totals for one period (all time, this year, this month). Amounts are the host's share, net of refunds. */
export interface HostPaymentsPeriod {
  tips: { count: number; netCents: number };
  /** Paid priority submissions */
  priority: { count: number; netCents: number };
  /** Every song submitted to the host (free and paid) */
  submissions: number;
  totalNetCents: number;
}

export interface HostPaymentsOverview {
  currency: "USD";
  platformFeePercent: number;
  /** Time zone used for "this year" and "this month" */
  timeZone: string;
  periods: { allTime: HostPaymentsPeriod; thisYear: HostPaymentsPeriod; thisMonth: HostPaymentsPeriod };
  tips: { count: number; grossCents: number; netCents: number };
  priority: { count: number; grossCents: number; netCents: number };
  totalNetCents: number;
  recentTips: HostTipSummary[];
  stripe: {
    connected: boolean;
    onboardingComplete: boolean;
    chargesEnabled: boolean;
    payoutsEnabled: boolean;
    country: string | null;
    accountType: string | null;
  };
}


// ============================================================================
// Badges, host ratings and Trusted hosts
// ============================================================================

/** 1 bronze · 2 silver · 3 gold · 4 platinum · 5 diamond */
export type BadgeTier = 1 | 2 | 3 | 4 | 5;

export type BadgeCategory =
  | "submissions"
  | "plays"
  | "member"
  | "priority"
  | "chart"
  | "chart-first"
  | "tips"
  | "host-time"
  | "host-plays"
  | "picks"
  | "top-host"
  | "rating"
  | "custom";

export interface Badge {
  /** Stable id, e.g. "submissions-50", or "custom-<id>" */
  id: string;
  category: BadgeCategory;
  label: string;
  description: string;
  tier: BadgeTier;
  /** Admin-uploaded picture; without one the default design shows */
  imageUrl?: string | null;
}

export type BadgeAudience = "ARTIST" | "HOST" | "ANY";

/** Admin: a built-in badge level and its artwork */
export interface AdminBuiltInBadge extends Badge {
  audience: "ARTIST" | "HOST";
  /** True when an admin has uploaded artwork for it */
  customArtwork: boolean;
}

/** Admin: a badge made by an admin and awarded by hand */
export interface AdminCustomBadge {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  audience: BadgeAudience;
  awardedCount: number;
  createdAt: string;
  archived: boolean;
}

/** Admin badge awarding: one person in the A to Z pick list */
export interface AdminBadgePerson {
  userId: string;
  username: string;
  displayName: string;
  avatarUrl: string | null;
  isHost: boolean;
}

export interface AdminBadgeAward {
  userId: string;
  username: string;
  displayName: string;
  note: string | null;
  awardedAt: string;
}

/** Average in stars (0.5–5, one decimal), or null with no ratings yet */
export interface HostRatingSummary {
  average: number | null;
  count: number;
}

export interface MyHostRating {
  /** Your rating in half stars (1–10), or null if you haven't rated */
  halfStars: number | null;
  /** You can rate once this host has played one of your songs */
  canRate: boolean;
  reason?: string;
  summary: HostRatingSummary;
}

export type HostTrustOverride = "AUTO" | "ALWAYS" | "NEVER";

/** Where a host stands on the Trusted ("Top Host") requirements */
export interface HostTrustStatus {
  trusted: boolean;
  /** "admin" = set permanently by an admin; "earned" = met the requirements */
  source: "earned" | "admin" | null;
  override: HostTrustOverride;
  monthsHosting: number;
  songsPlayed: number;
  rating: HostRatingSummary;
}


// ============================================================================
// Reports (songs and hosts)
// ============================================================================

export type ReportTargetType = "SONG" | "HOST";
export type ReportReason =
  | "COPYRIGHT"
  | "HATE_OR_HARASSMENT"
  | "EXPLICIT_NOT_MARKED"
  | "SPAM_OR_SCAM"
  | "PAID_NOT_PLAYED"
  | "INAPPROPRIATE"
  | "OTHER";

/** Reasons offered for each kind of report */
export const REPORT_REASONS: Record<ReportTargetType, { code: ReportReason; label: string }[]> = {
  SONG: [
    { code: "COPYRIGHT", label: "Stolen or copyrighted music" },
    { code: "HATE_OR_HARASSMENT", label: "Hate or harassment" },
    { code: "EXPLICIT_NOT_MARKED", label: "Explicit but not marked explicit" },
    { code: "SPAM_OR_SCAM", label: "Spam or scam" },
    { code: "OTHER", label: "Something else" },
  ],
  HOST: [
    { code: "PAID_NOT_PLAYED", label: "Took payment but didn't play my song" },
    { code: "HATE_OR_HARASSMENT", label: "Hate or harassment" },
    { code: "SPAM_OR_SCAM", label: "Spam or scam" },
    { code: "INAPPROPRIATE", label: "Inappropriate stream or station" },
    { code: "OTHER", label: "Something else" },
  ],
};

export interface AdminReportItem {
  id: string;
  targetType: ReportTargetType;
  status: "OPEN" | "UNDER_REVIEW" | "ACTIONED" | "DISMISSED" | "APPEALED" | "CLOSED";
  reason: ReportReason;
  details: string | null;
  reporter: string;
  moderatorNotes: string | null;
  createdAt: string;
  /** How many reports this song or host has had in total */
  timesReported: number;
  song?: {
    submissionId: string;
    trackId: string;
    songName: string;
    artistName: string;
    submittedBy: string;
    stationName: string;
    stationSlug: string;
    /** Still waiting in the queue (can be removed) */
    waiting: boolean;
  } | null;
  station?: {
    stationId: string;
    stationName: string;
    stationSlug: string;
    hostProfileId: string;
    hostName: string;
    suspended: boolean;
  } | null;
}

export type ReportAction = "REVIEW" | "DISMISS" | "REMOVE_FROM_QUEUE" | "HIDE_TRACK" | "SUSPEND_HOST";

// ============================================================================
// Stream overlays: alerts and Up next
// ============================================================================

export type OverlayAlertKind = "TIP" | "PRIORITY" | "TEST";

/** One pop-up on the alerts overlay */
export interface OverlayAlert {
  /** Stable id, so an alert never shows twice */
  id: string;
  kind: OverlayAlertKind;
  /** Who it's from: the tipper's name, or the artist for a priority spot */
  name: string;
  /** What they paid; null when the host gave priority for a payment outside TheQueue */
  amountCents: number | null;
  currency: string;
  /** Tip message */
  message: string | null;
  /** Priority: the tier and song */
  tierName: string | null;
  colorSlot: string | null;
  songName: string | null;
  at: string;
}

export interface OverlayAlertsResponse {
  /** Pass back as ?since= on the next poll */
  now: string;
  /** The live on air now, for live messages (null when off air) */
  liveSessionId?: string | null;
  alerts: OverlayAlert[];
}

export interface OverlayUpNextItem {
  id: string;
  songName: string;
  artistName: string;
  isPriority: boolean;
  tierName: string | null;
  colorSlot: string;
  /** Song artwork (404s when the song has none; then use defaultArtworkUrl) */
  artworkUrl?: string | null;
}

export interface OverlayUpNextResponse {
  /** Site default artwork for songs without their own */
  defaultArtworkUrl?: string | null;
  stationName: string;
  isLive: boolean;
  /** The live on air now, for live messages (null when off air) */
  liveSessionId?: string | null;
  items: OverlayUpNextItem[];
  /** Songs waiting in all (may be more than shown) */
  waiting: number;
}

/** One of your songs waiting in a live */
export interface MyQueuePosition {
  submissionId: string;
  queueEntryId: string;
  songName: string;
  /** 0 = in the host's player now */
  position: number;
  songsAhead: number;
  etaSeconds: number;
  /** Which of your saved songs this is, so the Submit window can tell it's already waiting */
  sourceTrackId?: string | null;
  /** 0 on the free line; higher for paid lines */
  priorityRank?: number;
  /** The paid line it's in, or null on the free line */
  tierName?: string | null;
}

// ============================================================================
// Follows, notifications, schedules
// ============================================================================

/** A weekly slot when a host plans to be live (times in the host's time zone) */
export interface ScheduleSlot {
  id: string;
  /** 0 = Sunday … 6 = Saturday */
  dayOfWeek: number;
  /** Minutes after midnight */
  startMinute: number;
  durationMinutes: number;
  /** IANA time zone, e.g. America/Halifax */
  timeZone: string;
  title: string | null;
  /** The next time this slot starts (ISO) */
  nextStartsAt: string;
  /** YYYY-MM-DD (host's time zone) for an event (one-off show); null when it repeats every week */
  date?: string | null;
  /** Events only: what the show is about */
  description?: string | null;
  /** Events only: the uploaded poster's storage key, and its link */
  posterImageKey?: string | null;
  posterUrl?: string | null;
}

export interface ScheduleSlotInput {
  dayOfWeek: number;
  startMinute: number;
  durationMinutes: number;
  title?: string | null;
  /** YYYY-MM-DD (host's time zone) for an event (one-off show); leave out for every week */
  date?: string | null;
  /** Events only */
  description?: string | null;
  /** Events only: key from an "event-poster" upload, or null for the built-in design */
  posterImageKey?: string | null;
}

/** A host's next event, for listings */
export interface UpcomingEvent {
  title: string | null;
  startsAt: string;
  posterUrl: string | null;
}

export interface FollowStatus {
  following: boolean;
  emailAlerts: boolean;
  followerCount: number;
}

export type NotificationKind =
  | "WENT_LIVE"
  | "SCHEDULE_REMINDER"
  | "SONG_UP_NEXT"
  | "SONG_PLAYING"
  | "SONG_PLAYED"
  | "SONG_SKIPPED";

export interface AppNotification {
  id: string;
  kind: NotificationKind;
  title: string;
  body: string;
  url: string;
  read: boolean;
  createdAt: string;
}

export interface NotificationsResponse {
  items: AppNotification[];
  unread: number;
}

export interface FollowedStation {
  stationId: string;
  slug: string;
  stationName: string;
  hostName: string;
  avatarUrl: string | null;
  isLive: boolean;
  emailAlerts: boolean;
  /** Next scheduled live, if the host has a schedule */
  nextStartsAt: string | null;
}

// ============================================================================
// Live recap (host)
// ============================================================================

export interface LiveRecapListItem {
  id: string;
  liveTitle: string | null;
  startedAt: string;
  endedAt: string | null;
  songsPlayed: number;
}

export interface LiveRecap {
  id: string;
  liveTitle: string | null;
  startedAt: string;
  endedAt: string | null;
  isOnAir: boolean;
  minutesOnAir: number;
  songsPlayed: number;
  songsSubmitted: number;
  prioritySongs: number;
  /** Different people who sent songs */
  artists: number;
  /** Your share of priority purchases */
  priorityEarnedCents: number;
  tipCount: number;
  /** Your share of tips */
  tipsEarnedCents: number;
  newFollowers: number;
  /** Songs still waiting (they carry into your next live); null once a newer live started */
  leftWaiting: number | null;
  /** Deeper numbers: skips, waits, pace, free vs paid, returning artists */
  insights?: LiveRecapInsights;
  played: {
    id: string;
    songName: string;
    artistName: string;
    tierName: string | null;
    colorSlot: string | null;
    playedAt: string | null;
    /** Starred as a pick of the night */
    hostPick?: boolean;
  }[];
}

/** A host's pick of the night, as the station page shows it */
export interface LivePick {
  entryId: string;
  songName: string;
  artistName: string;
  artistIdentityId: string | null;
  pickedAt: string;
}

/** A song the host already played, as listeners see it */
export interface PlayedSong {
  id: string;
  /** Null when the host keeps song titles private */
  songName: string | null;
  /** Null when the host keeps artist names private */
  artistName: string | null;
  /** Which of the live's lines it came from; null when the host keeps that private */
  lineId: string | null;
  playedAt: string;
  /** One of the host's picks of the night */
  picked: boolean;
}

/** What a station played: in the live that's on now, or else in its last one */
export interface StationPlayedResponse {
  live: boolean;
  startedAt: string | null;
  /** Newest first; at most MAX_PLAYED_SHOWN of them */
  songs: PlayedSong[];
  /** Every song played in that live, listed here or not */
  total: number;
  /** That live's lines, for their names and colors */
  lines: { id: string; name: string; colorSlot: string }[];
}

export const MAX_PLAYED_SHOWN = 50;

/** Most picks of the night a host can give in one live */
export const MAX_PICKS_PER_LIVE = 3;

// ============================================================================
// Station moderators
// ============================================================================

export interface StationModeratorSummary {
  userId: string;
  username: string;
  displayName: string;
  addedAt: string;
}

/** A station you help moderate */
export interface ModeratedStation {
  slug: string;
  stationName: string;
  hostName: string;
  isLive: boolean;
}

export interface ModQueueEntry {
  id: string;
  songName: string;
  artistName: string;
  submitterName: string;
  isPriority: boolean;
  tierName: string | null;
  colorSlot: string;
  status: string;
  durationSeconds: number;
  artistNote: string | null;
}

export interface ModQueueResponse {
  stationName: string;
  hostName: string;
  isLive: boolean;
  /** The live on air now, for live messages (null when off air) */
  liveSessionId?: string | null;
  liveTitle: string | null;
  /** The song in the host's player */
  current: ModQueueEntry | null;
  waiting: ModQueueEntry[];
}

/** Boosting someone else's waiting song */
export interface BoostOptions {
  queueEntryId: string;
  songName: string;
  artistName: string;
  currentTier: { tierSnapshotId: string; name: string; valueCents: number } | null;
  options: UpgradeOptions["options"];
}

/** Who paid to move a song up, when it isn't their own song (shown to the host) */
export interface QueueBoostInfo {
  byName: string;
  /** Picked at random from the free line by a multi-song purchase */
  random: boolean;
}

/** Admin: one person's Top Host status and hand-awarded badges */
export interface AdminUserRecognition {
  /** Their host profile, when they're a host (Top Host only applies to hosts) */
  hostProfileId: string | null;
  trust: HostTrustStatus | null;
  badges: {
    id: string;
    name: string;
    description: string;
    imageUrl: string | null;
    audience: BadgeAudience;
    awarded: boolean;
    note: string | null;
  }[];
}

/** Admin: is outgoing email set up? */
export interface AdminEmailStatus {
  configured: boolean;
  /** Mail server host (no password), or null when not set */
  host: string | null;
  from: string;
}

/** One person in the top-bar search */
export interface PeopleSearchResult {
  username: string;
  displayName: string;
  avatarUrl: string | null;
  /** Their public artist names that matched the search */
  artistNames: string[];
  /** Set when they host a public station */
  host: { stationName: string; stationSlug: string; isLive: boolean } | null;
}

// ============================================================================
// Song battles
// ============================================================================

export type BattleMode = "KING_OF_THE_HILL" | "HEAD_TO_HEAD" | "TOURNAMENT";
export type BattleStatusName = "READY" | "VOTING" | "TIED" | "DECIDED" | "CANCELLED";
export type BattleSideName = "A" | "B";

/** The host's battle rules (saved per station; a game keeps the rules it started with) */
export interface BattleSettings {
  enabled: boolean;
  mode: BattleMode;
  voteSeconds: number;
  showLiveCounts: boolean;
  tieRule: "HOST_PICKS" | "REVOTE" | "CHAMPION_KEEPS";
  loserOutcome: "OUT" | "BACK_OF_LINE";
  pointsEnabled: boolean;
  pointsPerWin: number;
  pointsToWin: number;
  championSong: "SAME_SONG" | "NEW_SONG";
  maxReign: number;
  bracketSize: 4 | 8 | 16;
  allowSelfVote: boolean;
  /** Host's own Song Wars picture (storage key); null uses the site default */
  imageKey: string | null;
}

export interface BattleSideView {
  entryId: string;
  songName: string;
  artistName: string;
  artworkKey: string | null;
  submitterUserId: string;
  submitterName: string;
  /** King of the hill: this side holds the crown, with wins in a row */
  isChampion: boolean;
  reign: number;
  /** Hidden (null) from viewers while voting is open unless the host shows live counts */
  votes: number | null;
  percent: number | null;
}

export interface BattleView {
  id: string;
  round: number;
  bracketRound: number | null;
  bracketSlot: number | null;
  status: BattleStatusName;
  votingStartedAt: string | null;
  votingEndsAt: string | null;
  /** Server clock when this was read, so countdowns line up on every device */
  serverNow: string;
  revotes: number;
  sideA: BattleSideView;
  sideB: BattleSideView;
  winnerSide: BattleSideName | null;
  decidedBy: string | null;
  pointsAwarded: number;
  totalVotes: number | null;
  /** The signed-in viewer's vote */
  myVote: BattleSideName | null;
}

export interface BattleScore {
  userId: string;
  name: string;
  points: number;
  wins: number;
}

export interface BattleBracketSide {
  name: string;
  songName: string;
}

export interface BattleBracketMatch {
  round: number;
  slot: number;
  sideA: BattleBracketSide | null;
  sideB: BattleBracketSide | null;
  winnerSide: BattleSideName | null;
}

export interface BattleGameView {
  id: string;
  mode: BattleMode;
  status: "ACTIVE" | "FINISHED";
  settings: BattleSettings;
  championUserId: string | null;
  championName: string | null;
  championReign: number;
  winnerUserId: string | null;
  winnerName: string | null;
  finishReason: string | null;
  startedAt: string;
  endedAt: string | null;
  scoreboard: BattleScore[];
  /** TOURNAMENT: every match, round by round */
  bracket: BattleBracketMatch[][] | null;
  battlesPlayed: number;
}

export interface BattleUpNext {
  songName: string;
  artistName: string;
}

/** What viewers see: the game, the current battle and the last result */
export interface BattleState {
  enabled: boolean;
  /** Picture shown while Song Wars is on: the host's own, else the site default, else null (built-in design) */
  imageUrl: string | null;
  game: BattleGameView | null;
  battle: BattleView | null;
  /** Most recent finished battle, for showing the result between battles */
  lastBattle: BattleView | null;
  /** Songs at the front of the line, who battle next */
  upNext: BattleUpNext[];
}

export interface BattleCandidate {
  entryId: string;
  songName: string;
  artistName: string;
  submitterName: string;
  status: string;
}

/** What the host sees: everything viewers see, plus the rules and songs to swap in */
export interface HostBattleState extends BattleState {
  settings: BattleSettings;
  candidates: BattleCandidate[];
  /** Entry statuses of the current battle's songs (PLAYING, MOVED_TO_HISTORY…) */
  sideStatus: { A: string | null; B: string | null };
  /** The site's default Song Wars picture, used when the host hasn't set one */
  defaultImageUrl: string | null;
}

/** Owner's AI music check panel: how many songs have a result and what checking the rest costs */
export interface AdminAiMusicStatus {
  /** Songs on the site (not deleted) with an uploaded file */
  totalSongs: number;
  checkedSongs: number;
  /** Songs Modulate can't check (bad file, or it kept failing) */
  failedSongs: number;
  /** Songs with no result yet */
  waitingSongs: number;
  /** Total length of the waiting songs, in hours */
  waitingHours: number;
  /** Waiting songs that are the same file as one already checked (no credits needed) */
  waitingReused: number;
  /** Rough Modulate credits needed to check the waiting songs */
  estimatedCredits: number;
  flags: Record<"HUMAN" | "AI_GENERATED" | "AI_VOCAL" | "AI_INSTRUMENTAL", number>;
  /** Whether the worker checks older songs in the background */
  backCheckOn: boolean;
  lastCheckedAt: string | null;
}

// ---------------------------------------------------------------- live activity

/** One thing that happened in a live, for the host's Activity tab and the moderators' log */
export interface LiveActivityItem {
  sequence: number;
  /** SUBMIT, TIER_UPGRADE, SONG_CHANGED, PLAY, PLAYED, SKIP, REMOVE, ADMIN_REMOVE, MAKE_NEXT, BACK_TO_QUEUE, REQUEUED, TIER_CHANGED, REORDERED */
  type: string;
  at: string;
  entryId: string;
  songName: string;
  artistName: string | null;
  submitterName: string | null;
  /** Who did it */
  actor: "host" | "moderator" | "artist" | "system" | "someone";
  actorName: string | null;
}

export interface LiveActivityResponse {
  items: LiveActivityItem[];
  hasMore: boolean;
}

// ---------------------------------------------------------------- guest submissions

/** A small sum guests answer before sending, and its signed token */
export interface GuestChallenge {
  question: string;
  token: string;
}

export interface GuestSubmitStatus {
  /** The host takes songs without an account */
  enabled: boolean;
  /** …and the free line is open right now */
  open: boolean;
  /** …and the host takes song files from them too, not only links */
  files?: boolean;
}

/** What the guest form sends */
export interface GuestSubmitRequest {
  name: string;
  email: string;
  url: string;
  songName: string;
  artistName: string;
  note?: string;
  challengeToken: string;
  challengeAnswer: string;
  /** Left empty by people */
  website?: string;
}

export interface GuestSubmitResult {
  success: boolean;
  songName: string;
  /** Its place among the waiting songs; null when the host keeps the queue private */
  place?: number | null;
}

/** What the guest form sends first when the song is a file */
export interface GuestFileRequest extends Omit<GuestSubmitRequest, "url"> {
  originalFilename: string;
  mimeType: string;
  fileSize: number;
  /** The file's SHA-256, when the browser can work it out */
  sha256?: string;
}

export interface GuestFileStart {
  /** Proves the next steps come from whoever started this upload */
  ticket: string;
  /** Where the file goes; null when this guest sent the same file before, so it's already here */
  uploadUrl: string | null;
}

/** CHECKING: the file is here and being read; ask again in a moment */
export type GuestFileResult = { state: "CHECKING" } | ({ state: "SENT" } & GuestSubmitResult);

// ---------------------------------------------------------------- pass the queue

/** A host who is live now and could take your waiting free-line songs */
export interface QueuePassTarget {
  stationId: string;
  stationName: string;
  hostName: string;
  slug: string;
  liveTitle: string | null;
  freeLineOpen: boolean;
}

export interface QueuePassSummary {
  id: string;
  status: "PENDING" | "ACCEPTED" | "DECLINED" | "CANCELLED" | "EXPIRED";
  fromName: string;
  toName: string;
  /** Songs offered */
  songCount: number;
  /** Songs that moved (after the other host accepted) */
  movedCount: number;
  createdAt: string;
}

export interface QueuePassState {
  /** Your free-line songs still waiting, which you could pass on */
  freeWaiting: number;
  outgoing: QueuePassSummary | null;
  incoming: QueuePassSummary[];
}

// ---------------------------------------------------------------- control keys (Stream Deck)

export type ControlAction = "next" | "played" | "skip" | "toggle-submissions" | "toggle-free-line";

export interface ControlKeySummary {
  id: string;
  label: string;
  lastFour: string;
  createdAt: string;
  lastUsedAt: string | null;
}

/** Returned once, when a key is made: the key itself is never shown again */
export interface NewControlKey {
  id: string;
  key: string;
  label: string;
}

/** What a Stream Deck shows on its buttons */
export interface ControlStatus {
  live: boolean;
  waiting: number;
  nowPlaying: string | null;
  submissionsOpen: boolean;
  freeLineOpen: boolean;
}

// ---------------------------------------------------------------- host insights

export interface LiveRecapInsights {
  skipped: number;
  /** From entering the queue to starting to play, for songs played (null when none) */
  avgWaitMinutes: number | null;
  longestWaitMinutes: number | null;
  songsPerHour: number;
  freePlayed: number;
  paidPlayed: number;
  /** Artists who'd sent you songs in an earlier live */
  returningArtists: number;
  newArtists: number;
  /** Songs sent in, per 15 minutes from the start of the live */
  sentByQuarterHour: number[];
}

export interface HostInsights {
  days: number;
  lives: {
    id: string;
    liveTitle: string | null;
    startedAt: string;
    minutesOnAir: number;
    songsPlayed: number;
    /** Your share of priority payments and tips */
    earnedCents: number;
    artists: number;
  }[];
  totals: { lives: number; minutesOnAir: number; songsPlayed: number; earnedCents: number };
  perLive: { minutesOnAir: number; songsPlayed: number; earnedCents: number; artists: number } | null;
  /** The weekday (UTC) your lives play the most songs, once you've gone live on 2+ different days */
  bestWeekday: { day: string; songsPerLive: number } | null;
}

// ---------------------------------------------------------------- collab lives

export type CollabStatus = "PENDING" | "ACTIVE" | "ENDED" | "CANCELLED";
export type CollabMemberStatus = "INVITED" | "ACCEPTED" | "DECLINED" | "LEFT";

export interface CollabMemberSummary {
  id: string;
  stationId: string;
  stationName: string;
  slug: string;
  hostName: string;
  isLead: boolean;
  isYou: boolean;
  sharePercent: number;
  status: CollabMemberStatus;
}

export interface CollabSummary {
  id: string;
  status: CollabStatus;
  leadStationName: string;
  leadSlug: string;
  createdAt: string;
  startedAt: string | null;
  members: CollabMemberSummary[];
  /** You started it, so you set the split and can end it */
  youLead: boolean;
}

export interface CollabState {
  /** The collab you're in or setting up (lead or accepted guest) */
  current: CollabSummary | null;
  /** Invites waiting for your answer */
  invites: CollabSummary[];
  /** You're live, so you can start a collab */
  canStart: boolean;
  /** Your Stripe account can receive a share */
  payoutsReady: boolean;
}

export interface CollabTarget {
  stationId: string;
  stationName: string;
  slug: string;
  hostName: string;
  /** Their Stripe account can receive a share */
  payoutsReady: boolean;
  isLive: boolean;
}

export interface CollabSplitInput {
  /** Your own share, in whole percent */
  leadPercent: number;
  guests: Array<{ stationId: string; sharePercent: number }>;
}

/** Shown on a station page while it shares another host's live */
export interface PublicCollabInfo {
  leadStationName: string;
  leadSlug: string;
  hosts: Array<{ stationName: string; slug: string; hostName: string }>;
}

/** Even volume levels: the loudness (LUFS) songs are brought to */
export const EVEN_VOLUME_LEVELS = { QUIET: -18, NORMAL: -16, LOUD: -14 } as const;
export type EvenVolumeLevel = keyof typeof EVEN_VOLUME_LEVELS;

export interface EvenVolumeSettings {
  /** On by default */
  enabled: boolean;
  /** How loud songs are brought to (Normal by default) */
  level: EvenVolumeLevel;
  /** Also turn quiet songs up (on by default); off = only loud songs are turned down */
  boostQuiet: boolean;
}

/** Live chat (lives the host streams on TheQueue) */
export interface LiveChatMessage {
  id: string;
  userId: string;
  name: string;
  username: string | null;
  imageKey: string | null;
  role: "host" | "mod" | "viewer";
  text: string;
  at: string;
}

export interface LiveChatState {
  /** The host streams on TheQueue, so this live has chat */
  enabled: boolean;
  /** Enabled and the live is on */
  open: boolean;
  canModerate: boolean;
  signedIn: boolean;
  /** Oldest first */
  messages: LiveChatMessage[];
}
