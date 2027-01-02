// Local development: load the repo-root .env (production uses real env vars)
if (process.env.NODE_ENV !== "production") {
  for (const file of [".env", "../../.env"]) {
    try {
      process.loadEnvFile(file);
    } catch {
      /* file not present */
    }
  }
}

import Redis from "ioredis";
import { LiveNotifier } from "./live-notify";
import { LoudnessBackfill } from "./loudness";
import { Worker, Queue, Job } from "bullmq";
import express from "express";
import { createLogger } from "@platform/logger";
import { APP_PORTS } from "@platform/config";
import { validateWorkerEnv } from "@platform/validation";
import { MediaJobName } from "@platform/types";
import { PrismaClient } from "@platform/database";
import { StorageService } from "./storage.service";
import { AudioMetadataProcessor } from "./processors/audio-metadata.processor";
import { ArtworkProcessor } from "./processors/artwork.processor";
import { MediaDeletionProcessor } from "./processors/media-deletion.processor";
import { AiMusicChecker } from "./processors/ai-music-check";
import { AiMusicBackCheck } from "./processors/ai-music-backcheck";
import { SoundCheckScanner } from "./defects/sound-check";

const logger = createLogger("worker");

// Validate environment parameters on startup. Fail early if invalid.
try {
  validateWorkerEnv(process.env);
  logger.info("✅ Worker environment configuration successfully validated");
} catch (error: any) {
  logger.error(
    "❌ Failed to start Worker: Environment validation failed",
    error,
  );
  process.exit(1);
}

const redisUrl = process.env.REDIS_URL || "redis://localhost:6379";

// 1. Shared Redis Connection Settings
const connectionConfig = {
  maxRetriesPerRequest: null, // Critical requirement for BullMQ
  connectTimeout: 5000,
  family: 0, // resolve IPv4 or IPv6 (Railway private network hostnames)
};

logger.info("Initializing worker application...");

// 2. Redis Connection Instances
const workerRedisConnection = new Redis(redisUrl, connectionConfig);
const testQueueRedisConnection = new Redis(redisUrl, connectionConfig);

// 3. Queue & Worker Definition
const QUEUE_NAME = "media-processing";
let bullmqWorker: Worker | null = null;
let testQueue: Queue | null;

const prisma = new PrismaClient();
const storageService = new StorageService();
// AI music flags for hosts: needs MODULATE_API_KEY; without it no checks run
const aiMusicChecker = new AiMusicChecker(prisma, logger);
if (!process.env.MODULATE_API_KEY) {
  logger.info("MODULATE_API_KEY not set: AI music checks are off");
}
const audioProcessor = new AudioMetadataProcessor(
  storageService,
  prisma,
  logger,
  aiMusicChecker,
);
// Songs uploaded before AI flags (or whose upload check couldn't reach
// Modulate): checked one at a time in the background, only while the owner
// has it turned on in Admin
const aiMusicBackCheck = new AiMusicBackCheck(prisma, storageService, aiMusicChecker, logger);
aiMusicBackCheck.start();
// Fix flags stored by the earlier mapping (no Modulate calls)
void aiMusicChecker.remapStoredFlags();
const artworkProcessor = new ArtworkProcessor(storageService, prisma, logger);
// Live messages to the API when a waiting song's artwork, file or AI flag is ready
const liveNotifyRedis = new Redis(redisUrl, { ...connectionConfig, lazyConnect: true });
const liveNotifier = new LiveNotifier(prisma, liveNotifyRedis, logger);
aiMusicChecker.onSaved = (trackId) => void liveNotifier.trackChanged(trackId, "ai-flag");
// Sound check (beta): audible defects in songs waiting in the lives of hosts
// an admin gave it to, one song at a time; their console updates when each is in
const soundCheck = new SoundCheckScanner(prisma, storageService, logger);
soundCheck.onSaved = (trackId) => void liveNotifier.trackChanged(trackId, "sound-check");
soundCheck.start();
// Even volume for songs uploaded before it: measured one at a time
const loudnessBackfill = new LoudnessBackfill(prisma, storageService, logger);
loudnessBackfill.start();
const mediaDeletionProcessor = new MediaDeletionProcessor(
  storageService,
  prisma,
  logger,
);

try {
  // Processor logic for queue jobs
  bullmqWorker = new Worker(
    QUEUE_NAME,
    async (job: Job) => {
      logger.info(`Processing job ${job.id} of type "${job.name}"...`, {
        jobId: job.id,
        jobName: job.name,
      });

      if (job.name === MediaJobName.EXTRACT_AUDIO_METADATA) {
        const result = await audioProcessor.process(job);
        void liveNotifier.trackChanged((job.data as any)?.trackId, "song-ready");
        return result;
      }

      if (job.name === MediaJobName.PROCESS_ARTWORK) {
        const result = await artworkProcessor.process(job);
        void liveNotifier.trackChanged((job.data as any)?.trackId, "artwork-ready");
        return result;
      }

      if (job.name === MediaJobName.CHECK_SENT_SONG) {
        const outcome = await aiMusicBackCheck.checkVersion((job.data as any)?.mediaVersionId);
        logger.info(`AI music check for a sent guest file: ${outcome}`);
        return { outcome };
      }

      if (job.name === MediaJobName.DELETE_MEDIA_OBJECTS) {
        return await mediaDeletionProcessor.processDeleteMediaObjects(
          job as any,
        );
      }

      if (job.name === MediaJobName.DELETE_USER_MEDIA) {
        return await mediaDeletionProcessor.processDeleteUserMedia(job as any);
      }

      if (job.name === "test-job") {
        logger.info("Successfully ran example development test job!", {
          data: job.data,
        });
        return { success: true, timestamp: new Date().toISOString() };
      }

      throw new Error(`Unknown job type: ${job.name}`);
    },
    {
      connection: workerRedisConnection,
      concurrency: process.env.WORKER_CONCURRENCY
        ? parseInt(process.env.WORKER_CONCURRENCY, 10)
        : 5,
    },
  );

  bullmqWorker.on("completed", (job) => {
    logger.info(`Job ${job.id} successfully completed`);
  });

  bullmqWorker.on("failed", (job, err) => {
    logger.error(`Job ${job?.id} failed with error: ${err.message}`, err);
  });

  // Setup example queue to schedule test jobs in development
  testQueue = new Queue(QUEUE_NAME, {
    connection: testQueueRedisConnection,
  });

  // Schedule an example test job in development environment
  if (process.env.NODE_ENV !== "production") {
    testQueue
      .add(
        "test-job",
        { message: "Hello from development worker!" },
        {
          removeOnComplete: true,
          removeOnFail: true,
        },
      )
      .then((job) => {
        logger.info(`Scheduled development test job with ID: ${job.id}`);
      })
      .catch((err) => {
        logger.warn(
          "Failed to schedule development test job. Redis might be offline.",
          { error: err.message },
        );
      });
  }
} catch (error) {
  logger.error("Failed to initialize BullMQ worker/queue", error);
}

// 4. Express Health & Metrics Server on Port 4001
const app = express();

app.get("/health", (_req, res) => {
  res.json({
    status: "UP",
    timestamp: new Date().toISOString(),
  });
});

app.get("/readiness", async (_req, res) => {
  const status = {
    status: "UP",
    redis: "DOWN",
    bullmq: "DOWN",
  };

  let healthy = true;

  try {
    const ping = await workerRedisConnection.ping();
    if (ping === "PONG") {
      status.redis = "UP";
    } else {
      healthy = false;
    }
  } catch {
    healthy = false;
  }

  if (bullmqWorker && bullmqWorker.isRunning()) {
    status.bullmq = "UP";
  } else {
    healthy = false;
  }

  status.status = healthy ? "UP" : "DOWN";

  if (!healthy) {
    res.status(503).json(status);
  } else {
    res.json(status);
  }
});

app.get("/metrics", (_req, res) => {
  res.json({
    uptime: process.uptime(),
    memoryUsage: process.memoryUsage(),
    activeWorkers: bullmqWorker ? 1 : 0,
    queueName: QUEUE_NAME,
  });
});

const healthPort = process.env.WORKER_PORT || APP_PORTS.worker;
const healthServer = app.listen(healthPort, () => {
  logger.info(
    `Internal health & metrics server listening on port ${healthPort}`,
  );
});

// 5. Graceful Shutdown Handler
async function gracefulShutdown(signal: string) {
  logger.info(`Received ${signal}. Starting graceful shutdown...`);
  aiMusicBackCheck.stop();
  loudnessBackfill.stop();
  soundCheck.stop();

  healthServer.close(() => {
    logger.info("Internal health server closed");
  });

  if (bullmqWorker) {
    logger.info("Closing BullMQ worker...");
    await bullmqWorker.close();
    logger.info("BullMQ worker closed");
  }

  logger.info("Disconnecting Redis connections...");
  workerRedisConnection.disconnect();
  liveNotifyRedis.disconnect();
  testQueueRedisConnection.disconnect();
  logger.info("Redis connections disconnected");

  logger.info("Worker application shutdown complete. Exiting.");
  process.exit(0);
}

process.on("SIGTERM", () => gracefulShutdown("SIGTERM"));
process.on("SIGINT", () => gracefulShutdown("SIGINT"));
