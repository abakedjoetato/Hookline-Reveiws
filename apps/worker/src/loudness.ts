import { spawn } from "child_process";
import type { PrismaClient } from "@platform/database";
import type { AppLogger } from "@platform/logger";
import type { StorageService } from "./storage.service";

/**
 * Even volume: measures a song's loudness with ffmpeg's EBU R128 filter
 * (integrated loudness in LUFS and true peak in dBTP). The host's player
 * turns loud songs down to a common level, so a quiet demo and a loud master
 * play at about the same volume on stream. Without ffmpeg, nothing is
 * measured and songs play as they are.
 */

export interface Loudness {
  lufs: number;
  truePeakDb: number;
}

let ffmpegMissing = false;

/** Measures a whole file held in memory; null when it can't be measured */
export function measureLoudness(buffer: Buffer, timeoutMs = 90_000): Promise<Loudness | null> {
  if (ffmpegMissing) return Promise.resolve(null);
  return new Promise((resolve) => {
    let stderr = "";
    let done = false;
    const finish = (value: Loudness | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(value);
    };
    const proc = spawn(
      process.env.FFMPEG_PATH || "ffmpeg",
      ["-hide_banner", "-nostats", "-i", "pipe:0", "-vn", "-af", "loudnorm=print_format=json", "-f", "null", "-"],
      { stdio: ["pipe", "ignore", "pipe"] },
    );
    const timer = setTimeout(() => {
      proc.kill("SIGKILL");
      finish(null);
    }, timeoutMs);
    proc.on("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "ENOENT") ffmpegMissing = true;
      finish(null);
    });
    proc.stderr.on("data", (d) => {
      stderr += d.toString();
      if (stderr.length > 200_000) stderr = stderr.slice(-50_000);
    });
    proc.on("close", () => finish(parseLoudnorm(stderr)));
    proc.stdin.on("error", () => undefined);
    proc.stdin.end(buffer);
  });
}

/** Reads the JSON block ffmpeg's loudnorm filter prints at the end */
export function parseLoudnorm(output: string): Loudness | null {
  const start = output.lastIndexOf("{");
  const end = output.lastIndexOf("}");
  if (start < 0 || end < start) return null;
  try {
    const json = JSON.parse(output.slice(start, end + 1)) as Record<string, string>;
    const lufs = Number(json.input_i);
    const truePeakDb = Number(json.input_tp);
    // Silence measures as -inf / -70; treat it as unmeasured
    if (!Number.isFinite(lufs) || lufs <= -70 || !Number.isFinite(truePeakDb)) return null;
    return { lufs: Math.round(lufs * 100) / 100, truePeakDb: Math.round(truePeakDb * 100) / 100 };
  } catch {
    return null;
  }
}

/**
 * Songs uploaded before even volume: measured one at a time in the
 * background (one every few seconds), newest first, until none are left.
 */
export class LoudnessBackfill {
  private stopped = false;
  private timer: NodeJS.Timeout | null = null;
  private failed = new Set<string>();

  constructor(
    private readonly prisma: PrismaClient,
    private readonly storage: StorageService,
    private readonly logger: AppLogger,
    private readonly gapMs = 5_000,
    private readonly idleMs = 10 * 60_000,
  ) {}

  start() {
    this.schedule(30_000);
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
  }

  private schedule(ms: number) {
    if (this.stopped) return;
    this.timer = setTimeout(() => void this.tick(), ms);
  }

  async tick(): Promise<boolean> {
    if (ffmpegMissing) {
      this.logger.info("ffmpeg isn't installed: even volume measurements are off");
      return false;
    }
    let next = this.idleMs;
    let measured = false;
    try {
      const row = await this.prisma.trackMediaVersion.findFirst({
        where: {
          isCurrent: true,
          processingState: "READY" as any,
          loudnessLufs: null,
          ...(this.failed.size ? { id: { notIn: [...this.failed] } } : {}),
        },
        orderBy: { createdAt: "desc" },
        select: { id: true, originalObjectKey: true, processedObjectKey: true },
      });
      if (row) {
        next = this.gapMs;
        const stream = await this.storage.getObjectStream(row.processedObjectKey || row.originalObjectKey);
        const chunks: Buffer[] = [];
        for await (const c of stream as AsyncIterable<Buffer>) chunks.push(Buffer.from(c));
        const loud = await measureLoudness(Buffer.concat(chunks));
        if (loud) {
          await this.prisma.trackMediaVersion.update({
            where: { id: row.id },
            data: { loudnessLufs: loud.lufs, truePeakDb: loud.truePeakDb },
          });
          measured = true;
        } else {
          this.failed.add(row.id);
        }
      }
    } catch (err: any) {
      this.logger.warn(`Even volume: couldn't measure an older song: ${err?.message}`);
      next = 60_000;
    }
    this.schedule(next);
    return measured;
  }
}
