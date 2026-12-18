/**
 * Real-database test of the owner's AI music check panel: counts, the credit
 * estimate and the older-songs switch.
 * Runs only when TEST_DATABASE_URL points at a migrated Postgres database.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { AdminAiMusicService } from "../../admin/admin-ai-music.service";

const url = process.env.TEST_DATABASE_URL;
const run = url ? describe : describe.skip;

run("Admin AI music panel (real Postgres)", () => {
  let prisma: PrismaClient;
  let service: AdminAiMusicService;
  const artist = generateUuidV7();
  const checkedHash = "cd".repeat(32);

  async function song(durationSeconds: number, sha256Hash: string, opts: { deleted?: boolean } = {}) {
    const trackId = generateUuidV7();
    const versionId = generateUuidV7();
    await prisma.track.create({
      data: {
        id: trackId,
        userId: artist,
        songName: `Song ${trackId.slice(-6)}`,
        normalizedSongName: `song ${trackId.slice(-6)}`,
        sourceType: "UPLOADED_AUDIO",
        playbackCapability: "NATIVE_AUDIO",
        processingState: "READY",
        durationSeconds,
        ...(opts.deleted ? { deletedAt: new Date() } : {}),
      },
    });
    await prisma.trackMediaVersion.create({
      data: {
        id: versionId,
        trackId,
        originalObjectKey: `tracks/audio/${versionId}.mp3`,
        mimeType: "audio/mpeg",
        originalFilename: "song.mp3",
        fileSize: 1000,
        durationSeconds,
        processingState: "READY",
        isCurrent: true,
        sha256Hash,
      },
    });
    return { trackId, versionId };
  }

  beforeAll(async () => {
    prisma = new PrismaClient({ connectionString: url });
    service = new AdminAiMusicService(prisma);
    await prisma.user.create({
      data: {
        id: artist,
        email: `aim-${artist}@test.local`,
        normalizedEmail: `aim-${artist}@test.local`,
        username: `aim-${artist.slice(-8)}`,
        normalizedUsername: `aim-${artist.slice(-8)}`,
        displayName: "AIM Artist",
        passwordHash: "x",
        accountStatus: "ACTIVE",
      },
    });
  });

  afterAll(async () => {
    await prisma?.$disconnect();
  });

  it("counts waiting songs and estimates credits, reusing results for the same file", async () => {
    const before = await service.status();

    // A 6 minute song nobody has checked: 0.1 hours, 0.7 credits
    await song(360, "ef".repeat(32));
    // A song already checked
    const checked = await song(200, checkedHash);
    await (prisma as any).trackAiMusicCheck.create({
      data: {
        id: generateUuidV7(),
        mediaVersionId: checked.versionId,
        trackId: checked.trackId,
        sha256Hash: checkedHash,
        status: "CHECKED",
        flag: "HUMAN",
      },
    });
    // The same file as the checked one: waiting, but free
    await song(200, checkedHash);
    // A deleted song isn't counted
    await song(600, "12".repeat(32), { deleted: true });

    const after = await service.status();
    expect(after.totalSongs - before.totalSongs).toBe(3);
    expect(after.checkedSongs - before.checkedSongs).toBe(1);
    expect(after.flags.HUMAN - before.flags.HUMAN).toBe(1);
    expect(after.waitingSongs - before.waitingSongs).toBe(2);
    expect(after.waitingReused - before.waitingReused).toBe(1);
    expect(after.estimatedCredits - before.estimatedCredits).toBeCloseTo(0.7, 1);
    expect(after.lastCheckedAt).not.toBeNull();
  });

  it("turns checking older songs on and off, keeping the other platform switches", async () => {
    const configId = "00000000-0000-0000-0000-000000000002";
    await prisma.platformConfiguration.upsert({
      where: { id: configId },
      create: { id: configId, featureFlags: JSON.stringify({ maintenanceMode: false, allowPublicRegistrations: true }) },
      update: {},
    });
    const actor = artist;

    expect((await service.setBackCheck(actor, true)).backCheckOn).toBe(true);
    const flags = JSON.parse((await prisma.platformConfiguration.findUnique({ where: { id: configId } }))!.featureFlags);
    expect(flags.aiMusicBackCheck).toBe(true);
    expect(flags).toHaveProperty("allowPublicRegistrations");

    expect((await service.setBackCheck(actor, false)).backCheckOn).toBe(false);
  });
});
