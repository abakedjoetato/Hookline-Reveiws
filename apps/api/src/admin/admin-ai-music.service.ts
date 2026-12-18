import { Injectable } from "@nestjs/common";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import type { AdminAiMusicStatus } from "@platform/types";
import { AI_MUSIC_BACKCHECK_FLAG, estimateModulateCredits } from "@platform/validation";

/** Same row the platform switches live in (PlatformSettingsService) */
const CONFIG_ID = "00000000-0000-0000-0000-000000000002";

type FlagName = keyof AdminAiMusicStatus["flags"];

/**
 * Owner's view of the AI music checks: how many songs have a result, how many
 * are waiting and roughly what checking them costs in Modulate credits, plus
 * the switch that lets the worker check older songs in the background.
 */
@Injectable()
export class AdminAiMusicService {
  constructor(private readonly prisma: PrismaClient) {}

  async status(): Promise<AdminAiMusicStatus> {
    const versions = await this.prisma.trackMediaVersion.findMany({
      where: { isCurrent: true, processingState: "READY" as any, track: { deletedAt: null } },
      select: { id: true, durationSeconds: true, sha256Hash: true },
    });
    const checks: { mediaVersionId: string; status: string; flag: FlagName | null; sha256Hash: string | null; checkedAt: Date }[] =
      await (this.prisma as any).trackAiMusicCheck.findMany({
        select: { mediaVersionId: true, status: true, flag: true, sha256Hash: true, checkedAt: true },
      });

    const byVersion = new Map(checks.map((c) => [c.mediaVersionId, c]));
    const checkedHashes = new Set(checks.filter((c) => c.status === "CHECKED" && c.sha256Hash).map((c) => c.sha256Hash));
    const flags: AdminAiMusicStatus["flags"] = { HUMAN: 0, AI_GENERATED: 0, AI_VOCAL: 0, AI_INSTRUMENTAL: 0 };
    let checkedSongs = 0;
    let failedSongs = 0;
    let waitingSongs = 0;
    let waitingSeconds = 0;
    let waitingReused = 0;
    let estimatedCredits = 0;
    const costedHashes = new Set<string>();

    for (const v of versions) {
      const check = byVersion.get(v.id);
      if (check?.status === "CHECKED") {
        checkedSongs++;
        if (check.flag) flags[check.flag]++;
      } else if (check) {
        failedSongs++;
      } else {
        waitingSongs++;
        waitingSeconds += v.durationSeconds || 0;
        if (v.sha256Hash && (checkedHashes.has(v.sha256Hash) || costedHashes.has(v.sha256Hash))) {
          waitingReused++;
        } else {
          if (v.sha256Hash) costedHashes.add(v.sha256Hash);
          estimatedCredits += estimateModulateCredits(v.durationSeconds || 0);
        }
      }
    }

    const last = checks.reduce<Date | null>((max, c) => (!max || c.checkedAt > max ? c.checkedAt : max), null);
    return {
      totalSongs: versions.length,
      checkedSongs,
      failedSongs,
      waitingSongs,
      waitingHours: Math.round((waitingSeconds / 3600) * 100) / 100,
      waitingReused,
      estimatedCredits: Math.round(estimatedCredits * 10) / 10,
      flags,
      backCheckOn: (await this.flags())[AI_MUSIC_BACKCHECK_FLAG] === true,
      lastCheckedAt: last ? last.toISOString() : null,
    };
  }

  async setBackCheck(actorUserId: string, enabled: boolean): Promise<AdminAiMusicStatus> {
    const before = await this.flags();
    const after = { ...before, [AI_MUSIC_BACKCHECK_FLAG]: enabled };
    await this.prisma.$transaction([
      this.prisma.platformConfiguration.upsert({
        where: { id: CONFIG_ID },
        create: { id: CONFIG_ID, featureFlags: JSON.stringify(after) },
        update: { featureFlags: JSON.stringify(after) },
      }),
      this.prisma.adminAuditLog.create({
        data: {
          id: generateUuidV7(),
          actingAdminUserId: actorUserId,
          actionType: "PLATFORM_SETTINGS_UPDATED",
          targetEntityType: "PlatformConfiguration",
          targetEntityId: CONFIG_ID,
          beforeState: JSON.stringify(before),
          afterState: JSON.stringify(after),
          reason: enabled ? "Turned on AI music checks for older songs" : "Paused AI music checks for older songs",
        },
      }),
    ]);
    return this.status();
  }

  private async flags(): Promise<Record<string, unknown>> {
    const row = await this.prisma.platformConfiguration.findUnique({
      where: { id: CONFIG_ID },
      select: { featureFlags: true },
    });
    try {
      return row?.featureFlags ? JSON.parse(row.featureFlags) : {};
    } catch {
      return {};
    }
  }
}
