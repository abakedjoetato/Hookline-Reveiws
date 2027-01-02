import { spawn } from "child_process";
import type { Readable } from "stream";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import type { AppLogger } from "@platform/logger";
import { DefectAnalyzer, type Defect } from "./analyzer";
import { summarize, SOUND_CHECK_DETECTOR_VERSION } from "./summary";

interface StorageLike {
  getObjectStream(objectKey: string): Promise<NodeJS.ReadableStream | Readable>;
}

export interface SoundCheckTimings {
  /** Wait between songs */
  gapMs: number;
  /** Wait when nothing needs checking */
  idleMs: number;
}

// Checking for a newly loaded song is one small query, so look often: the
// marks should show up a few seconds after the host presses play
const DEFAULT_TIMINGS: SoundCheckTimings = { gapMs: 1_000, idleMs: 3_000 };
/** A song longer than this isn't decoded (the station limit is 10 minutes) */
const MAX_SECONDS = 20 * 60;
const DECODE_TIMEOUT_MS = 4 * 60_000;
/**
 * The first two channels as they are, like Spectre reads a file; a mono file plays on both sides.
 * (ffmpeg's own stereo mix turns mono down 3 dB, which would change what counts as heard.)
 */
const LEFT_AND_RIGHT = "aeval=val(0)|val(1):c=stereo";

export type SoundCheckStep = "idle" | "checked" | "failed";

/** Decodes a song with ffmpeg and runs it through the analyser, a chunk at a time */
export function analyseStream(
  input: NodeJS.ReadableStream | Readable,
  sampleRate: number,
  timeoutMs = DECODE_TIMEOUT_MS,
): Promise<{ defects: Defect[]; seconds: number }> {
  return new Promise((resolve, reject) => {
    const analyzer = new DefectAnalyzer(sampleRate);
    const proc = spawn(
      process.env.FFMPEG_PATH || "ffmpeg",
      ["-hide_banner", "-loglevel", "error", "-i", "pipe:0", "-vn", "-af", LEFT_AND_RIGHT, "-f", "f32le", "-ac", "2", "-ar", String(sampleRate), "-t", String(MAX_SECONDS), "pipe:1"],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    let settled = false;
    let stderr = "";
    let rest: Buffer = Buffer.alloc(0);
    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      proc.kill("SIGKILL");
      reject(err);
    };
    const timer = setTimeout(() => fail(new Error("Decoding took too long")), timeoutMs);
    proc.on("error", (err: NodeJS.ErrnoException) => fail(err.code === "ENOENT" ? new Error("ffmpeg isn't installed") : err));
    proc.stderr.on("data", (d) => { if (stderr.length < 2000) stderr += d.toString(); });
    proc.stdout.on("data", (chunk: Buffer) => {
      const buf = rest.length ? Buffer.concat([rest, chunk]) : chunk;
      const usable = buf.length - (buf.length % 8); // whole stereo frames
      if (usable > 0) {
        // Copy into an aligned Float32Array (Buffer offsets aren't always 4-aligned)
        const f = new Float32Array(usable / 4);
        new Uint8Array(f.buffer).set(buf.subarray(0, usable));
        try {
          analyzer.push(f, 2);
        } catch (err: any) {
          fail(err);
          return;
        }
      }
      rest = Buffer.from(buf.subarray(usable));
    });
    proc.on("close", (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0 && analyzer.seconds < 1) {
        reject(new Error(stderr.trim().split("\n").pop() || `ffmpeg exited with ${code}`));
        return;
      }
      resolve({ defects: analyzer.finish(), seconds: analyzer.seconds });
    });
    proc.stdin.on("error", () => undefined);
    (input as Readable).on?.("error", (err: Error) => fail(err));
    (input as Readable).pipe(proc.stdin);
  });
}

/**
 * Sound check (beta): finds audible defects in the song a host is playing,
 * for hosts an admin has given sound check to. Only songs that actually get
 * played are checked (never ones still waiting, which may drop out of the
 * queue); each file is checked once. Nothing is scanned for anyone else.
 */
export class SoundCheckScanner {
  private readonly timings: SoundCheckTimings;
  private readonly failedThisRun = new Set<string>();
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  /** Called after a song's check is saved (to tell the host's console) */
  onSaved?: (trackId: string) => void;

  constructor(
    private readonly prisma: PrismaClient,
    private readonly storage: StorageLike,
    private readonly logger: AppLogger,
    timings: Partial<SoundCheckTimings> = {},
  ) {
    this.timings = { ...DEFAULT_TIMINGS, ...timings };
  }

  start(firstDelayMs = 20_000) {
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
      let step: SoundCheckStep = "idle";
      try {
        step = await this.tick();
      } catch (err: any) {
        this.logger.warn(`Sound check hit a problem: ${err?.message ?? err}`);
      }
      this.schedule(step === "idle" ? this.timings.idleMs : this.timings.gapMs);
    }, ms);
    this.timer.unref?.();
  }

  /** The next file that needs checking, or null */
  async nextToCheck(): Promise<{ id: string; trackId: string; objectKey: string; sampleRateHz: number | null } | null> {
    const db = this.prisma as any;
    const entries: { submission: { sourceTrackId: string; trackSnapshot: { mediaVersionId: string | null; sourceType: string } | null } }[] =
      await db.queueEntry.findMany({
        where: {
          status: "PLAYING",
          liveSession: { status: { in: ["LIVE", "PAUSED"] }, station: { host: { soundCheckEnabled: true } } },
        },
        select: { submission: { select: { sourceTrackId: true, trackSnapshot: { select: { mediaVersionId: true, sourceType: true } } } } },
        take: 50,
      });
    const uploads = entries.filter((e) => (e.submission.trackSnapshot?.sourceType ?? "UPLOADED_AUDIO") === "UPLOADED_AUDIO");
    if (!uploads.length) return null;

    // The file that was sent, or the song's current file when the snapshot doesn't say
    const needCurrent = uploads.filter((e) => !e.submission.trackSnapshot?.mediaVersionId).map((e) => e.submission.sourceTrackId);
    const current = needCurrent.length
      ? await db.trackMediaVersion.findMany({ where: { trackId: { in: needCurrent }, isCurrent: true }, select: { id: true, trackId: true } })
      : [];
    const currentByTrack = new Map<string, string>(current.map((v: any) => [v.trackId, v.id]));
    const ordered: string[] = [];
    for (const e of uploads) {
      const id = e.submission.trackSnapshot?.mediaVersionId ?? currentByTrack.get(e.submission.sourceTrackId);
      if (id && !ordered.includes(id) && !this.failedThisRun.has(id)) ordered.push(id);
    }
    if (!ordered.length) return null;

    const done = await db.trackSoundCheck.findMany({
      where: { mediaVersionId: { in: ordered }, detectorVersion: SOUND_CHECK_DETECTOR_VERSION },
      select: { mediaVersionId: true },
    });
    const doneIds = new Set(done.map((d: any) => d.mediaVersionId));
    const todo = ordered.filter((id) => !doneIds.has(id));
    if (!todo.length) return null;

    const versions = await db.trackMediaVersion.findMany({
      where: { id: { in: todo }, processingState: "READY" },
      select: { id: true, trackId: true, originalObjectKey: true, processedObjectKey: true, sampleRateHz: true },
    });
    const byId = new Map<string, any>(versions.map((v: any) => [v.id, v]));
    for (const id of todo) {
      const v = byId.get(id);
      if (v) return { id: v.id, trackId: v.trackId, objectKey: v.processedObjectKey || v.originalObjectKey, sampleRateHz: v.sampleRateHz };
    }
    return null;
  }

  /** Checks at most one song */
  async tick(): Promise<SoundCheckStep> {
    const next = await this.nextToCheck();
    if (!next) return "idle";
    // Analyse at the file's own rate (clipping shows as flat tops only there)
    const sr = next.sampleRateHz && next.sampleRateHz >= 22_050 && next.sampleRateHz <= 96_000 ? next.sampleRateHz : 48_000;
    const started = Date.now();
    try {
      const stream = await this.storage.getObjectStream(next.objectKey);
      const { defects, seconds } = await analyseStream(stream, sr);
      const summary = summarize(defects);
      // Only the audible defects are kept (masked ones are counted in the summary)
      const heard = defects.filter((d) => d.tier !== "UNHEARD").slice(0, 500);
      await this.save(next, { status: "DONE", durationSeconds: Math.round(seconds * 10) / 10, summary, defects: heard, error: null });
      this.logger.info(
        `Sound check for version ${next.id}: ${summary.verdict.toLowerCase()}, ${summary.marks.length} heavy mark(s), ${((Date.now() - started) / 1000).toFixed(1)}s`,
      );
      this.onSaved?.(next.trackId);
      return "checked";
    } catch (err: any) {
      const message = String(err?.message ?? err).slice(0, 290);
      this.failedThisRun.add(next.id);
      this.logger.warn(`Sound check couldn't check version ${next.id}: ${message}`);
      // ffmpeg missing is our problem, not the file's: don't store a failure for it
      if (!/ffmpeg isn't installed/.test(message)) {
        await this.save(next, { status: "FAILED", durationSeconds: null, summary: null, defects: null, error: message }).catch(() => undefined);
        this.onSaved?.(next.trackId);
      }
      return "failed";
    }
  }

  private async save(
    v: { id: string; trackId: string },
    data: { status: string; durationSeconds: number | null; summary: unknown; defects: unknown; error: string | null },
  ) {
    const db = this.prisma as any;
    const fields = {
      status: data.status,
      detectorVersion: SOUND_CHECK_DETECTOR_VERSION,
      durationSeconds: data.durationSeconds,
      summary: data.summary ?? undefined,
      defects: data.defects ?? undefined,
      error: data.error,
      checkedAt: new Date(),
    };
    await db.trackSoundCheck.upsert({
      where: { mediaVersionId: v.id },
      create: { id: generateUuidV7(), mediaVersionId: v.id, trackId: v.trackId, ...fields },
      update: fields,
    });
  }
}
