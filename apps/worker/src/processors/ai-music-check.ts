import { PrismaClient, generateUuidV7 } from "@platform/database";
import { AppLogger } from "@platform/logger";
import {
  MODULATE_AI_MUSIC_BATCH_URL,
  MODULATE_MAX_FILE_BYTES,
  aiMusicFlagFor,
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

export type AiMusicCheckOutcome = "checked" | "reused" | "already-checked" | "skipped" | "failed";

type FetchLike = typeof fetch;

/**
 * Checks each uploaded song file with Modulate's AI music detection, once.
 *
 * - The file's content hash is the memory: when the same file was checked
 *   before (even for a song that's since been deleted), its result is copied
 *   and Modulate isn't asked again.
 * - A file that already has a result is never checked again.
 * - With no MODULATE_API_KEY, nothing happens.
 * - Never throws: a failed check is stored as failed and never blocks the upload.
 *
 * The result is private: only the station's host sees it, and only when they
 * turn AI flags on.
 */
export class AiMusicChecker {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly logger: AppLogger,
    private readonly apiKey: string | undefined = process.env.MODULATE_API_KEY,
    private readonly fetchImpl: FetchLike = fetch,
    private readonly timeoutMs = 120_000,
  ) {}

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
        this.logger.warn(`AI music check failed for version ${input.mediaVersionId}: ${message}`);
        await this.save(input, { status: "FAILED", error: message });
        return "failed";
      }

      await this.save(input, {
        status: "CHECKED",
        flag: aiMusicFlagFor(result),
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

  private async save(input: AiMusicCheckInput, data: Record<string, unknown>) {
    await (this.prisma as any).trackAiMusicCheck.create({
      data: {
        id: generateUuidV7(),
        mediaVersionId: input.mediaVersionId,
        trackId: input.trackId,
        sha256Hash: input.sha256Hash,
        ...data,
      },
    });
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
      throw new Error(`Modulate answered ${res.status}${detail ? `: ${detail}` : ""}`);
    }
    const parsed = modulateAiMusicResponseSchema.safeParse(await res.json());
    if (!parsed.success) throw new Error("Modulate's answer wasn't in the expected shape");
    return parsed.data;
  }
}
