import { PrismaClient, generateUuidV7 } from "@platform/database";
import { AppLogger } from "@platform/logger";
import {
  MODULATE_AI_MUSIC_BATCH_URL,
  MODULATE_MAX_FILE_BYTES,
  aiMusicFlagForScores,
  aiPartScoresFor,
  aiPartScoresFromSummary,
  modulateAiMusicResponseSchema,
  type ModulateAiMusicResponse,
} from "@platform/validation";

export interface AiMusicCheckInput {
  trackId: string;
  mediaVersionId: string;
  sha256Hash: string;
  buffer: Buffer;
  filename: string;
  mimeType?: string | null;
}

/**
 * - checked / reused / already-checked: the file has a result
 * - failed: Modulate can never check this file (bad or oversized file); stored, not retried
 * - limited: Modulate is refusing us for now (usage limit, or the key is wrong); nothing stored
 * - unavailable: Modulate didn't answer, timed out or had a server error; nothing stored
 * - skipped: no API key
 */
export type AiMusicCheckOutcome =
  | "checked"
  | "reused"
  | "already-checked"
  | "skipped"
  | "failed"
  | "limited"
  | "unavailable";

/** Modulate answers that mean the file itself can't be checked, so trying again won't help */
const PERMANENT_STATUSES = new Set([400, 413, 415, 422]);
/** Modulate answers that mean "not now" for every file: usage limit, or a key problem */
const LIMIT_STATUSES = new Set([401, 402, 403, 429]);

class ModulateError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly badAnswer = false,
  ) {
    super(message);
  }
}

type FetchLike = typeof fetch;

/**
 * Checks each uploaded song file with Modulate's AI music detection, once.
 *
 * - The file's content hash is the memory: when the same file was checked
 *   before (even for a song that's since been deleted), its result is copied
 *   and Modulate isn't asked again.
 * - A file that already has a result is never checked again.
 * - With no MODULATE_API_KEY, nothing happens.
 * - Never throws, and never blocks the upload. A file Modulate can't check is
 *   stored as failed. When Modulate is down, slow or over its usage limit,
 *   nothing is stored, so the background back-check tries the song again later.
 *
 * The result is private: only the station's host sees it, and only when they
 * turn AI flags on.
 */
export class AiMusicChecker {
  /** Told when a song's AI flag is stored, so a live showing it can update */
  onSaved?: (trackId: string) => void;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: AppLogger,
    private readonly apiKey: string | undefined = process.env.MODULATE_API_KEY,
    private readonly fetchImpl: FetchLike = fetch,
    private readonly timeoutMs = 120_000,
  ) {}

  /** Whether checks can run at all (an API key is set) */
  get enabled(): boolean {
    return !!this.apiKey;
  }

  /** Stores a file as one Modulate can't check, so it isn't tried again. Never throws. */
  async recordFailure(input: Omit<AiMusicCheckInput, "buffer" | "filename" | "mimeType">, message: string) {
    try {
      await this.save(input, { status: "FAILED", error: message.slice(0, 300) });
    } catch (err: any) {
      if (err?.code !== "P2002") this.logger.warn(`Couldn't store a failed AI music check: ${err?.message}`);
    }
  }

  async checkOnce(input: AiMusicCheckInput): Promise<AiMusicCheckOutcome> {
    try {
      const db = this.prisma as any;
      const existing = await db.trackAiMusicCheck.findUnique({
        where: { mediaVersionId: input.mediaVersionId },
        select: { id: true },
      });
      if (existing) return "already-checked";

      // Same file checked before (any song, deleted or not): reuse the answer
      const earlier = await db.trackAiMusicCheck.findFirst({
        where: { sha256Hash: input.sha256Hash, status: "CHECKED" },
        orderBy: { checkedAt: "asc" },
      });
      if (earlier) {
        await this.save(input, {
          status: "CHECKED",
          flag: earlier.flag,
          primaryVerdict: earlier.primaryVerdict,
          vocalPercentage: earlier.vocalPercentage,
          vocalAiPercentage: earlier.vocalAiPercentage,
          instrumentalPercentage: earlier.instrumentalPercentage,
          instrumentalAiPercentage: earlier.instrumentalAiPercentage,
          vocalAiScore: earlier.vocalAiScore ?? null,
          instrumentalAiScore: earlier.instrumentalAiScore ?? null,
          checkedAt: earlier.checkedAt,
        });
        return "reused";
      }

      if (!this.apiKey) return "skipped";

      if (input.buffer.length === 0 || input.buffer.length > MODULATE_MAX_FILE_BYTES) {
        await this.save(input, { status: "FAILED", error: "File is empty or larger than 100 MB" });
        return "failed";
      }

      let result: ModulateAiMusicResponse;
      try {
        result = await this.callModulate(input);
      } catch (err: any) {
        const message = String(err?.message || "Check failed").slice(0, 300);
        const status: number | undefined = err instanceof ModulateError ? err.status : undefined;
        if ((status !== undefined && PERMANENT_STATUSES.has(status)) || (err instanceof ModulateError && err.badAnswer)) {
          this.logger.warn(`AI music check failed for version ${input.mediaVersionId}: ${message}`);
          await this.save(input, { status: "FAILED", error: message });
          return "failed";
        }
        if (status !== undefined && LIMIT_STATUSES.has(status)) {
          this.logger.warn(`AI music check paused for version ${input.mediaVersionId}: ${message}`);
          return "limited";
        }
        this.logger.warn(`Modulate unavailable for version ${input.mediaVersionId}: ${message}`);
        return "unavailable";
      }

      const scores = aiPartScoresFor(result);
      await this.save(input, {
        status: "CHECKED",
        flag: aiMusicFlagForScores(result.primary_verdict, result.vocal_percentage, scores),
        vocalAiScore: scores.vocalAiScore,
        instrumentalAiScore: scores.instrumentalAiScore,
        primaryVerdict: result.primary_verdict,
        vocalPercentage: result.vocal_percentage ?? null,
        vocalAiPercentage: result.vocal_ai_percentage ?? null,
        instrumentalPercentage: result.instrumental_percentage ?? null,
        instrumentalAiPercentage: result.instrumental_ai_percentage ?? null,
      });
      return "checked";
    } catch (err: any) {
      // A second job for the same file got here first (unique media version), or the database hiccuped
      if (err?.code === "P2002") return "already-checked";
      this.logger.warn(`AI music check skipped for version ${input.mediaVersionId}: ${err?.message}`);
      return "failed";
    }
  }

  /**
   * Re-works the flag of checks stored before part scores were kept, from
   * their saved numbers. No Modulate calls. Safe to run on every start: a
   * check that already has part scores is left alone. Never throws.
   */
  async remapStoredFlags(): Promise<number> {
    const db = this.prisma as any;
    let changed = 0;
    let cursor: string | undefined;
    try {
      for (;;) {
        const rows: any[] = await db.trackAiMusicCheck.findMany({
          where: {
            status: "CHECKED",
            primaryVerdict: { not: null },
            vocalAiScore: null,
            instrumentalAiScore: null,
            ...(cursor ? { id: { gt: cursor } } : {}),
          },
          orderBy: { id: "asc" },
          take: 200,
          select: {
            id: true,
            flag: true,
            primaryVerdict: true,
            vocalPercentage: true,
            vocalAiPercentage: true,
            instrumentalAiPercentage: true,
          },
        });
        if (rows.length === 0) break;
        cursor = rows[rows.length - 1].id;
        for (const row of rows) {
          const verdict = row.primaryVerdict as string;
          if (verdict !== "ai-vocal-music" && verdict !== "ai-instrumental" && verdict !== "not-ai-music") continue;
          const scores = aiPartScoresFromSummary(row);
          const flag = aiMusicFlagForScores(verdict, row.vocalPercentage, scores);
          if (scores.vocalAiScore === null && scores.instrumentalAiScore === null && flag === row.flag) continue;
          await db.trackAiMusicCheck.update({
            where: { id: row.id },
            data: { flag, vocalAiScore: scores.vocalAiScore, instrumentalAiScore: scores.instrumentalAiScore },
          });
          if (flag !== row.flag) changed++;
        }
      }
      if (changed > 0) this.logger.info(`AI music flags: corrected ${changed} stored flag(s)`);
    } catch (err: any) {
      this.logger.warn(`Couldn't re-work stored AI music flags: ${err?.message}`);
    }
    return changed;
  }

  private async save(input: Pick<AiMusicCheckInput, "trackId" | "mediaVersionId" | "sha256Hash">, data: Record<string, unknown>) {
    await (this.prisma as any).trackAiMusicCheck.create({
      data: {
        id: generateUuidV7(),
        mediaVersionId: input.mediaVersionId,
        trackId: input.trackId,
        sha256Hash: input.sha256Hash,
        ...data,
      },
    });
    this.onSaved?.(input.trackId);
  }

  private async callModulate(input: AiMusicCheckInput): Promise<ModulateAiMusicResponse> {
    const form = new FormData();
    const blob = new Blob([new Uint8Array(input.buffer)], { type: input.mimeType || "application/octet-stream" });
    form.append("upload_file", blob, input.filename || "song");

    const res = await this.fetchImpl(MODULATE_AI_MUSIC_BATCH_URL, {
      method: "POST",
      headers: { "X-API-Key": this.apiKey as string },
      body: form,
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      let detail = "";
      try {
        const body: any = await res.json();
        detail = typeof body?.detail === "string" ? body.detail : "";
      } catch {
        /* not JSON */
      }
      throw new ModulateError(`Modulate answered ${res.status}${detail ? `: ${detail}` : ""}`, res.status);
    }
    const parsed = modulateAiMusicResponseSchema.safeParse(await res.json());
    if (!parsed.success) throw new ModulateError("Modulate's answer wasn't in the expected shape", undefined, true);
    return parsed.data;
  }
}
