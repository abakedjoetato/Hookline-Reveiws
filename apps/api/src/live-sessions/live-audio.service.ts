import { ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy } from "@nestjs/common";
import { spawn, type ChildProcessWithoutNullStreams } from "child_process";
import { randomUUID } from "crypto";
import Redis from "ioredis";
import type { Response } from "express";
import { PrismaClient } from "@platform/database";

/**
 * Streaming audio on TheQueue.
 *
 * The host's browser mixes their mic with the console's sound (the songs) and
 * sends it here as small WebM/Opus chunks over the live connection. ffmpeg
 * turns that into a plain MP3 stream, which every browser and phone can play
 * from an ordinary audio element. The MP3 goes out over Redis, so listeners
 * connected to any copy of the API hear it.
 */
const AUDIO_CHANNEL = (sessionId: string) => `liveaudio:${sessionId}`;
const ON_AIR_KEY = (sessionId: string) => `liveaudio:on:${sessionId}`;
const CONTROL_CHANNEL = "liveaudio:ctl";
const MP3_BITRATE = "128k";
/** About 2 seconds of 128 kbps MP3, sent to a new listener so sound starts at once */
const RECENT_BYTES = 32 * 1024;
/** A listener this far behind is on a connection too slow to keep up */
const SLOW_LISTENER_BYTES = 512 * 1024;
/** No audio from the host for this long ends the broadcast */
const IDLE_MS = 15_000;
const MAX_CHUNK_BYTES = 256 * 1024;
const MAX_LISTENERS_PER_INSTANCE = 3000;

interface Broadcast {
  sessionId: string;
  hostUserId: string;
  socketId: string;
  ffmpeg: ChildProcessWithoutNullStreams;
  startedAt: number;
  lastChunkAt: number;
  onAirRefreshedAt: number;
}

type ControlMessage =
  | { type: "started"; sessionId: string; instance: string; socketId: string }
  | { type: "ended"; sessionId: string };

@Injectable()
export class LiveAudioService implements OnModuleDestroy {
  private readonly logger = new Logger(LiveAudioService.name);
  private readonly instance = randomUUID();
  private readonly pub: Redis | null = null;
  private readonly sub: Redis | null = null;
  /** Broadcasts whose host is connected to this copy of the API */
  private readonly broadcasts = new Map<string, Broadcast>();
  /** Listeners connected to this copy of the API, by live */
  private readonly listeners = new Map<string, Set<Response>>();
  private readonly recent = new Map<string, Buffer[]>();
  /** Lives on air when Redis isn't set up (local development) */
  private readonly localOnAir = new Set<string>();
  private readonly sweep: ReturnType<typeof setInterval>;
  /** Told when a live goes on or off air, to update open pages */
  onAirChanged?: (sessionId: string, onAir: boolean) => void;

  constructor(private readonly prisma: PrismaClient) {
    const url = process.env.REDIS_URL;
    if (url) {
      this.pub = new Redis(url, { family: 0, maxRetriesPerRequest: 2 });
      this.sub = new Redis(url, { family: 0 });
      this.sub.on("messageBuffer", (channel: Buffer, message: Buffer) => this.onMessage(channel.toString(), message));
      this.sub.on("error", (e) => this.logger.warn(`Live audio Redis: ${e.message}`));
      this.pub.on("error", (e) => this.logger.warn(`Live audio Redis: ${e.message}`));
      void this.sub.subscribe(CONTROL_CHANNEL).catch(() => {});
    }
    this.sweep = setInterval(() => this.endIdle(), 5_000);
    this.sweep.unref?.();
  }

  onModuleDestroy() {
    clearInterval(this.sweep);
    for (const b of this.broadcasts.values()) this.stop(b.sessionId, b.socketId);
    this.pub?.disconnect();
    this.sub?.disconnect();
  }

  /** Whether this host may stream on TheQueue in this live */
  async assertCanBroadcast(userId: string, sessionId: string) {
    const session = await this.prisma.liveSession.findUnique({
      where: { id: sessionId },
      select: { hostId: true, status: true },
    });
    if (!session) throw new NotFoundException("Live not found");
    if (session.hostId !== userId) throw new ForbiddenException("Only the host can stream this live");
    if (session.status !== "LIVE" && session.status !== "PAUSED") {
      throw new ForbiddenException("Go live first, then start streaming");
    }
    const profile = await this.prisma.hostProfile.findUnique({
      where: { userId },
      select: { onSiteStreamingBlocked: true, onSiteStreamingTermsAcceptedAt: true },
    });
    if (profile?.onSiteStreamingBlocked) {
      throw new ForbiddenException("Streaming on TheQueue isn't available for your station");
    }
    if (!profile?.onSiteStreamingTermsAcceptedAt) {
      throw new ForbiddenException("Agree to the streaming terms first");
    }
  }

  /** Starts (or restarts) the broadcast for a live from this host connection */
  async start(sessionId: string, hostUserId: string, socketId: string) {
    await this.assertCanBroadcast(hostUserId, sessionId);
    const existing = this.broadcasts.get(sessionId);
    if (existing) this.stopProcess(existing);

    const ffmpeg = spawn(
      process.env.FFMPEG_PATH || "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-fflags",
        "+nobuffer",
        "-f",
        "webm",
        "-i",
        "pipe:0",
        "-vn",
        "-ac",
        "2",
        "-ar",
        "44100",
        "-c:a",
        "libmp3lame",
        "-b:a",
        MP3_BITRATE,
        "-f",
        "mp3",
        "-flush_packets",
        "1",
        "pipe:1",
      ],
      { stdio: ["pipe", "pipe", "pipe"] },
    );
    const now = Date.now();
    const b: Broadcast = { sessionId, hostUserId, socketId, ffmpeg, startedAt: now, lastChunkAt: now, onAirRefreshedAt: 0 };
    this.broadcasts.set(sessionId, b);

    ffmpeg.stdout.on("data", (mp3: Buffer) => {
      if (this.broadcasts.get(sessionId) !== b) return;
      this.publish(sessionId, mp3);
      this.refreshOnAir(b);
    });
    ffmpeg.stderr.on("data", (d: Buffer) => this.logger.warn(`ffmpeg (${sessionId}): ${d.toString().trim().slice(0, 300)}`));
    ffmpeg.stdin.on("error", () => {});
    ffmpeg.on("error", (e) => {
      this.logger.error(`Couldn't start ffmpeg for live audio: ${e.message}`);
      if (this.broadcasts.get(sessionId) === b) this.stop(sessionId, socketId);
    });
    ffmpeg.on("close", () => {
      if (this.broadcasts.get(sessionId) === b) this.stop(sessionId, socketId);
    });

    await this.setOnAir(sessionId, true);
    this.control({ type: "started", sessionId, instance: this.instance, socketId });
    this.onAirChanged?.(sessionId, true);
  }

  /** A piece of the host's audio */
  chunk(sessionId: string, socketId: string, data: Buffer): boolean {
    const b = this.broadcasts.get(sessionId);
    if (!b || b.socketId !== socketId || !data?.length || data.length > MAX_CHUNK_BYTES) return false;
    b.lastChunkAt = Date.now();
    if (!b.ffmpeg.stdin.destroyed) b.ffmpeg.stdin.write(data);
    return true;
  }

  /** Ends the broadcast (only the connection that started it can, unless forced) */
  stop(sessionId: string, socketId?: string) {
    const b = this.broadcasts.get(sessionId);
    if (!b || (socketId && b.socketId !== socketId)) return false;
    this.broadcasts.delete(sessionId);
    this.stopProcess(b);
    void this.setOnAir(sessionId, false);
    this.control({ type: "ended", sessionId });
    this.onAirChanged?.(sessionId, false);
    return true;
  }

  /** The host's connection closed: end anything it was streaming */
  stopBySocket(socketId: string) {
    for (const b of [...this.broadcasts.values()]) if (b.socketId === socketId) this.stop(b.sessionId, socketId);
  }

  async isOnAir(sessionId: string): Promise<boolean> {
    if (!this.pub) return this.localOnAir.has(sessionId);
    try {
      return (await this.pub.exists(ON_AIR_KEY(sessionId))) === 1;
    } catch {
      return this.broadcasts.has(sessionId);
    }
  }

  /** Sends the live's audio to one listener, as an endless MP3 */
  async listen(sessionId: string, res: Response) {
    if (!(await this.isOnAir(sessionId))) throw new NotFoundException("This live isn't streaming on TheQueue right now");
    let total = 0;
    for (const set of this.listeners.values()) total += set.size;
    if (total >= MAX_LISTENERS_PER_INSTANCE) throw new ForbiddenException("Too many listeners right now. Try again soon.");

    res.status(200);
    res.setHeader("Content-Type", "audio/mpeg");
    res.setHeader("Cache-Control", "no-store, no-transform");
    res.setHeader("X-Accel-Buffering", "no");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders?.();
    for (const piece of this.recent.get(sessionId) ?? []) res.write(piece);

    let set = this.listeners.get(sessionId);
    if (!set) {
      set = new Set();
      this.listeners.set(sessionId, set);
      void this.sub?.subscribe(AUDIO_CHANNEL(sessionId)).catch(() => {});
    }
    set.add(res);
    res.on("close", () => {
      const s = this.listeners.get(sessionId);
      if (!s) return;
      s.delete(res);
      if (s.size === 0) {
        this.listeners.delete(sessionId);
        if (!this.broadcasts.has(sessionId)) this.recent.delete(sessionId);
        void this.sub?.unsubscribe(AUDIO_CHANNEL(sessionId)).catch(() => {});
      }
    });
  }

  /** How many people are listening through this copy of the API */
  listenerCount(sessionId: string) {
    return this.listeners.get(sessionId)?.size ?? 0;
  }

  private publish(sessionId: string, mp3: Buffer) {
    if (this.pub) void this.pub.publish(AUDIO_CHANNEL(sessionId), mp3).catch(() => {});
    else this.deliver(sessionId, mp3);
  }

  private onMessage(channel: string, message: Buffer) {
    if (channel === CONTROL_CHANNEL) {
      let msg: ControlMessage;
      try {
        msg = JSON.parse(message.toString());
      } catch {
        return;
      }
      if (msg.type === "started") {
        // The host started again from another connection: that one wins
        const b = this.broadcasts.get(msg.sessionId);
        if (b && (msg.instance !== this.instance || msg.socketId !== b.socketId)) {
          this.broadcasts.delete(msg.sessionId);
          this.stopProcess(b);
        }
        this.recent.delete(msg.sessionId);
      } else if (msg.type === "ended") {
        this.endListeners(msg.sessionId);
      }
      return;
    }
    if (channel.startsWith("liveaudio:")) this.deliver(channel.slice("liveaudio:".length), message);
  }

  private deliver(sessionId: string, mp3: Buffer) {
    const recent = this.recent.get(sessionId) ?? [];
    recent.push(mp3);
    let bytes = recent.reduce((n, p) => n + p.length, 0);
    while (recent.length > 1 && bytes > RECENT_BYTES) bytes -= recent.shift()!.length;
    this.recent.set(sessionId, recent);
    const set = this.listeners.get(sessionId);
    if (!set) return;
    for (const res of set) {
      if (res.writableLength > SLOW_LISTENER_BYTES) {
        res.destroy();
        continue;
      }
      res.write(mp3);
    }
  }

  private endListeners(sessionId: string) {
    const set = this.listeners.get(sessionId);
    if (set) for (const res of set) res.end();
    this.listeners.delete(sessionId);
    this.recent.delete(sessionId);
    void this.sub?.unsubscribe(AUDIO_CHANNEL(sessionId)).catch(() => {});
  }

  private control(msg: ControlMessage) {
    if (this.pub) void this.pub.publish(CONTROL_CHANNEL, JSON.stringify(msg)).catch(() => {});
    else if (msg.type === "ended") this.endListeners(msg.sessionId);
  }

  private async setOnAir(sessionId: string, on: boolean) {
    if (!this.pub) {
      if (on) this.localOnAir.add(sessionId);
      else this.localOnAir.delete(sessionId);
      return;
    }
    try {
      if (on) await this.pub.set(ON_AIR_KEY(sessionId), this.instance, "EX", 30);
      else await this.pub.del(ON_AIR_KEY(sessionId));
    } catch {
      // Redis hiccup: the key expires by itself
    }
  }

  private refreshOnAir(b: Broadcast) {
    const now = Date.now();
    if (now - b.onAirRefreshedAt < 10_000) return;
    b.onAirRefreshedAt = now;
    void this.setOnAir(b.sessionId, true);
  }

  private stopProcess(b: Broadcast) {
    try {
      b.ffmpeg.stdin.end();
    } catch {
      // already closed
    }
    const kill = setTimeout(() => b.ffmpeg.kill("SIGKILL"), 2_000);
    kill.unref?.();
    b.ffmpeg.once("close", () => clearTimeout(kill));
  }

  private endIdle() {
    const now = Date.now();
    for (const b of [...this.broadcasts.values()]) {
      if (now - b.lastChunkAt > IDLE_MS) this.stop(b.sessionId, b.socketId);
    }
  }
}
