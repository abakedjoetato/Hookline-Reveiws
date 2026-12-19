import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Injectable,
  Module,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { createHash, randomBytes } from "crypto";
import { LiveSessionStatus, PrismaClient, generateUuidV7 } from "@platform/database";
import type { ControlAction, ControlKeySummary, ControlStatus, NewControlKey } from "@platform/types";
import { PublicRoute } from "../auth/decorators/auth.decorators";
import { SessionGuard } from "../auth/guards/session.guard";
import { RequestWithUser } from "../auth/interfaces/request-with-user.interface";
import { HostModule } from "../host/host.module";
import { HostService } from "../host/host.service";
import { LiveSessionsModule } from "../live-sessions/live-sessions.module";
import { LiveSessionsService } from "../live-sessions/live-sessions.service";
import { SongAlertsService } from "../live-sessions/song-alerts.service";

const KEY_PREFIX = "tq_ctl_";
const MAX_KEYS = 5;
const ON_AIR = [LiveSessionStatus.LIVE, LiveSessionStatus.PAUSED];

export const hashControlKey = (key: string) => createHash("sha256").update(key).digest("hex");

/**
 * Control keys let a Stream Deck (or any button box) press the host's main
 * console buttons: Next, Played, Skip, and open or close submissions and the
 * free line. A key is shown once when made; only its hash is kept, and the
 * host can revoke it any time.
 */
@Injectable()
export class ControlService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly host: HostService,
    private readonly live: LiveSessionsService,
    private readonly alerts: SongAlertsService,
  ) {}

  async list(userId: string): Promise<ControlKeySummary[]> {
    const { station } = await this.host.requireApprovedHost(userId);
    const rows = await this.prisma.hostControlKey.findMany({
      where: { stationId: station.id, revokedAt: null },
      orderBy: { createdAt: "desc" },
    });
    return rows.map((r) => ({
      id: r.id,
      label: r.label,
      lastFour: r.lastFour,
      createdAt: r.createdAt.toISOString(),
      lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
    }));
  }

  async create(userId: string, label?: string): Promise<NewControlKey> {
    const { station } = await this.host.requireApprovedHost(userId);
    const count = await this.prisma.hostControlKey.count({ where: { stationId: station.id, revokedAt: null } });
    if (count >= MAX_KEYS) throw new BadRequestException(`You can have up to ${MAX_KEYS} keys. Remove one first.`);
    const key = `${KEY_PREFIX}${randomBytes(24).toString("base64url")}`;
    const row = await this.prisma.hostControlKey.create({
      data: {
        id: generateUuidV7(),
        stationId: station.id,
        userId,
        keyHash: hashControlKey(key),
        lastFour: key.slice(-4),
        label: (label ?? "").trim().slice(0, 40) || "Stream Deck",
      },
    });
    return { id: row.id, key, label: row.label };
  }

  async revoke(userId: string, id: string) {
    const { station } = await this.host.requireApprovedHost(userId);
    const res = await this.prisma.hostControlKey.updateMany({
      where: { id, stationId: station.id, revokedAt: null },
      data: { revokedAt: new Date() },
    });
    if (!res.count) throw new NotFoundException("Key not found");
    return { success: true };
  }

  /** The host and station a key belongs to, or 401 */
  private async byKey(authorization?: string) {
    const key = (authorization ?? "").replace(/^Bearer\s+/i, "").trim();
    if (!key.startsWith(KEY_PREFIX)) throw new UnauthorizedException("Add your control key");
    const row = await this.prisma.hostControlKey.findUnique({ where: { keyHash: hashControlKey(key) } });
    if (!row || row.revokedAt) throw new UnauthorizedException("This control key was removed or isn't right");
    await this.prisma.hostControlKey.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } });
    return row;
  }

  private onAir(stationId: string) {
    return this.prisma.liveSession.findFirst({
      where: { stationId, status: { in: ON_AIR } },
      orderBy: { startedAt: "desc" },
      select: {
        id: true,
        hostId: true,
        queueRevision: true,
        currentQueueEntryId: true,
        submissionsOpen: true,
        freeLineOpen: true,
        paidSubmissionsOpen: true,
      },
    });
  }

  async status(authorization?: string): Promise<ControlStatus> {
    const key = await this.byKey(authorization);
    const live = await this.onAir(key.stationId);
    if (!live) return { live: false, waiting: 0, nowPlaying: null, submissionsOpen: false, freeLineOpen: false };
    const [waiting, current] = await Promise.all([
      this.prisma.queueEntry.count({ where: { liveSessionId: live.id, status: { in: ["QUEUED", "NEXT"] } } }),
      live.currentQueueEntryId
        ? this.prisma.queueEntry.findUnique({
            where: { id: live.currentQueueEntryId },
            select: { submission: { select: { trackSnapshot: { select: { songName: true, artistName: true } } } } },
          })
        : null,
    ]);
    const snap = current?.submission.trackSnapshot;
    return {
      live: true,
      waiting,
      nowPlaying: snap ? `${snap.songName} · ${snap.artistName}` : null,
      submissionsOpen: live.submissionsOpen,
      freeLineOpen: live.freeLineOpen,
    };
  }

  async press(authorization: string | undefined, action: ControlAction): Promise<ControlStatus> {
    const key = await this.byKey(authorization);
    const live = await this.onAir(key.stationId);
    if (!live) throw new BadRequestException("You're not live");
    const before = live.currentQueueEntryId;
    switch (action) {
      case "next":
        await this.live.playNext(live.hostId, live.id, live.queueRevision);
        void this.alerts.afterChange(live.id, before);
        break;
      case "played":
      case "skip":
        if (!before) throw new BadRequestException("Nothing is playing");
        if (action === "played") await this.live.completeQueueEntry(live.hostId, live.id, before);
        else await this.live.skipQueueEntry(live.hostId, live.id, before);
        void this.alerts.afterChange(live.id, before);
        break;
      case "toggle-submissions":
        await this.live.updateConfiguration(live.hostId, live.id, { submissionsOpen: !live.submissionsOpen } as any);
        break;
      case "toggle-free-line":
        await this.live.updateConfiguration(live.hostId, live.id, { freeLineOpen: !live.freeLineOpen } as any);
        break;
      default:
        throw new BadRequestException("Unknown button");
    }
    return this.status(authorization);
  }
}

const ACTIONS: ControlAction[] = ["next", "played", "skip", "toggle-submissions", "toggle-free-line"];

/** The host's own key list (signed in) */
@Controller("host/control-keys")
@UseGuards(SessionGuard)
export class ControlKeysController {
  constructor(private readonly control: ControlService) {}

  @Get()
  list(@Req() req: RequestWithUser) {
    return this.control.list(req.user.id);
  }

  @Post()
  create(@Req() req: RequestWithUser, @Body() body: { label?: string }) {
    return this.control.create(req.user.id, typeof body?.label === "string" ? body.label : undefined);
  }

  @Delete(":id")
  revoke(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.control.revoke(req.user.id, id);
  }
}

/** What a Stream Deck calls, with "Authorization: Bearer <control key>" */
@Controller("control")
@UseGuards(ThrottlerGuard)
export class ControlController {
  constructor(private readonly control: ControlService) {}

  @PublicRoute()
  @Get("status")
  @Throttle({ default: { limit: 120, ttl: 60000 } })
  status(@Headers("authorization") authorization?: string) {
    return this.control.status(authorization);
  }

  @PublicRoute()
  @Post(":action")
  @HttpCode(200)
  @Throttle({ default: { limit: 60, ttl: 60000 } })
  press(@Headers("authorization") authorization: string | undefined, @Param("action") action: string) {
    if (!ACTIONS.includes(action as ControlAction)) throw new BadRequestException("Unknown button");
    return this.control.press(authorization, action as ControlAction);
  }
}

@Module({
  imports: [HostModule, LiveSessionsModule],
  controllers: [ControlKeysController, ControlController],
  providers: [ControlService],
})
export class ControlModule {}
