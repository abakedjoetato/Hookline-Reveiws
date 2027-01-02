import crypto from "crypto";
import { PrismaClient } from "@platform/database";
import { AppLogger } from "@platform/logger";
import { ProcessingState } from "@platform/types";
import { AI_MUSIC_BACKCHECK_FLAG } from "@platform/validation";
import type { AiMusicCheckOutcome, AiMusicChecker } from "./ai-music-check";

/** Where the admin's platform switches live (same row the API's PlatformSettingsService uses) */
const PLATFORM_CONFIG_ID = "00000000-0000-0000-0000-000000000002";
const PAGE_SIZE = 50;
const MAX_PAGES_PER_TICK = 20;
/** A song Modulate keeps failing on (server errors, timeouts) is given up after this many tries */
const MAX_TRIES = 3;

interface StorageLike {
  getObjectStream(objectKey: string): Promise<NodeJS.ReadableStream>;
}

export interface BackCheckTimings {
  /** Wait between songs, so Modulate is asked one song at a time, slowly */
  gapMs: number;
  /** Wait when there's nothing to do, the switch is off or there's no key */
  idleMs: number;
  /** Wait after Modulate says we're over the usage limit or the key is refused */
  limitPauseMs: number;
  /** Wait after Modulate didn't answer or had a server error */
  unavailablePauseMs: number;
}

const DEFAULT_TIMINGS: BackCheckTimings = {
  gapMs: 15_000,
  idleMs: 5 * 60_000,
  limitPauseMs: 60 * 60_000,
  unavailablePauseMs: 10 * 60_000,
};

export type BackCheckStep = "off" | "idle" | "checked" | "reused" | "gave-up" | "limited" | "unavailable";

/**
 * Checks songs that were uploaded before AI flags existed, or whose check at
 * upload couldn't reach Modulate. One song at a time, in the background, only
 * while the owner has turned it on in Admin. Each file is checked once; a file
 * checked before (by content hash) reuses its result with no new Modulate call.
 * Pauses for an hour when Modulate says we're over the usage limit.
 */
export class AiMusicBackCheck {
  private readonly timings: BackCheckTimings;
  private readonly tries = new Map<string, number>();
  private cursor: Date | null = null;
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly storage: StorageLike,
    private readonly checker: AiMusicChecker,
    private readonly logger: AppLogger,
    timings: Partial<BackCheckTimings> = {},
  ) {
    this.timings = { ...DEFAULT_TIMINGS, ...timings };
  }

  start(firstDelayMs = 30_000) {
    this.stopped = false;
    this.schedule(firstDelayMs);
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private schedule(ms: number) {
    if (this.stopped) return;
    this.timer = setTimeout(async () => {
      let step: BackCheckStep = "idle";
      try {
        step = await this.tick();
      } catch (err: any) {
        this.logger.warn(`AI music back-check hit a problem: ${err?.message ?? err}`);
      }
      this.schedule(this.delayAfter(step));
    }, ms);
    this.timer.unref?.();
  }

  delayAfter(step: BackCheckStep): number {
    switch (step) {
      case "checked":
      case "gave-up":
        return this.timings.gapMs;
      case "reused":
        return 1_000;
      case "limited":
        return this.timings.limitPauseMs;
      case "unavailable":
        return this.timings.unavailablePauseMs;
      default:
        return this.timings.idleMs;
    }
  }

  /** Checks at most one song. Never throws for Modulate problems. */
  async tick(): Promise<BackCheckStep> {
    if (!this.checker.enabled) return "off";
    if (!(await this.switchedOn())) return "off";

    const next = await this.nextUnchecked();
    if (!next) return "idle";

    let buffer: Buffer;
    try {
      buffer = await this.download(next.originalObjectKey);
    } catch (err: any) {
      this.logger.warn(`AI music back-check couldn't read the file for version ${next.id}: ${err?.message}`);
      await this.checker.recordFailure(
        { trackId: next.trackId, mediaVersionId: next.id, sha256Hash: next.sha256Hash ?? "" },
        "The song file couldn't be read from storage",
      );
      return "gave-up";
    }

    const sha256Hash = next.sha256Hash || crypto.createHash("sha256").update(buffer).digest("hex");
    const input = {
      trackId: next.trackId,
      mediaVersionId: next.id,
      sha256Hash,
      buffer,
      filename: next.originalFilename || "song",
      mimeType: next.mimeType,
    };
    const outcome = await this.checker.checkOnce(input);
    this.logger.info(`AI music back-check for version ${next.id}: ${outcome}`);

    switch (outcome) {
      case "checked":
      case "failed":
        this.tries.delete(next.id);
        return "checked";
      case "reused":
      case "already-checked":
        this.tries.delete(next.id);
        return "reused";
      case "limited":
        return "limited";
      case "skipped":
        return "off";
      case "unavailable":
      default: {
        const tries = (this.tries.get(next.id) ?? 0) + 1;
        if (tries >= MAX_TRIES) {
          this.tries.delete(next.id);
          await this.checker.recordFailure(input, `Modulate couldn't check this song after ${MAX_TRIES} tries`);
          return "gave-up";
        }
        this.tries.set(next.id, tries);
        return "unavailable";
      }
    }
  }

  /** Checks one file now, whatever the admin's switch says. Used once a guest's file is in a queue. */
  async checkVersion(mediaVersionId: string): Promise<AiMusicCheckOutcome | "gone"> {
    if (!this.checker.enabled) return "skipped";
    const v = await this.prisma.trackMediaVersion.findFirst({
      where: { id: mediaVersionId, processingState: ProcessingState.READY as any, track: { deletedAt: null } },
      select: { id: true, trackId: true, originalObjectKey: true, originalFilename: true, mimeType: true, sha256Hash: true },
    });
    if (!v) return "gone";
    const buffer = await this.download(v.originalObjectKey);
    return this.checker.checkOnce({
      trackId: v.trackId,
      mediaVersionId: v.id,
      sha256Hash: v.sha256Hash || crypto.createHash("sha256").update(buffer).digest("hex"),
      buffer,
      filename: v.originalFilename || "song",
      mimeType: v.mimeType,
    });
  }

  private async switchedOn(): Promise<boolean> {
    const row = await this.prisma.platformConfiguration.findUnique({
      where: { id: PLATFORM_CONFIG_ID },
      select: { featureFlags: true },
    });
    try {
      return !!(row?.featureFlags && JSON.parse(row.featureFlags)?.[AI_MUSIC_BACKCHECK_FLAG] === true);
    } catch {
      return false;
    }
  }

  /** Newest first: the current, ready file of a song that isn't deleted and has no result yet */
  private async nextUnchecked() {
    for (let page = 0; page < MAX_PAGES_PER_TICK; page++) {
      const versions = await this.prisma.trackMediaVersion.findMany({
        where: {
          isCurrent: true,
          processingState: ProcessingState.READY as any,
          // Files sent without an account count once they've been in a queue
          track: { deletedAt: null, OR: [{ user: { isGuest: false } }, { submissions: { some: {} } }] },
          ...(this.cursor ? { createdAt: { lt: this.cursor } } : {}),
        },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: PAGE_SIZE,
        select: {
          id: true,
          trackId: true,
          originalObjectKey: true,
          originalFilename: true,
          mimeType: true,
          sha256Hash: true,
          createdAt: true,
        },
      });
      if (!versions.length) {
        // Reached the oldest song: start again from the newest next time
        this.cursor = null;
        return null;
      }
      const done = await (this.prisma as any).trackAiMusicCheck.findMany({
        where: { mediaVersionId: { in: versions.map((v) => v.id) } },
        select: { mediaVersionId: true },
      });
      const doneIds = new Set<string>(done.map((d: { mediaVersionId: string }) => d.mediaVersionId));
      const next = versions.find((v) => !doneIds.has(v.id));
      if (next) return next;
      // Everything on this page has a result: move past it
      this.cursor = versions[versions.length - 1]!.createdAt;
    }
    return null;
  }

  private async download(objectKey: string): Promise<Buffer> {
    const stream = await this.storage.getObjectStream(objectKey);
    const chunks: Buffer[] = [];
    return new Promise((resolve, reject) => {
      stream.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      stream.on("error", reject);
      stream.on("end", () => resolve(Buffer.concat(chunks)));
    });
  }
}
