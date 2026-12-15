import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Injectable,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Req,
  UseGuards,
} from "@nestjs/common";
import { PrismaClient, generateUuidV7 } from "@platform/database";
import { AdminPermission, Role } from "@platform/types";
import type { AdminBadgeAward, AdminBadgePerson, AdminBuiltInBadge, AdminCustomBadge, BadgeAudience } from "@platform/types";
import { SessionGuard } from "../auth/guards/session.guard";
import { AuthorizationGuard } from "../auth/guards/authorization.guard";
import { RequiredPermissions, RequiredRoles } from "../auth/decorators/auth.decorators";
import { RequestWithUser } from "../auth/interfaces/request-with-user.interface";
import { ImagesService } from "../storage/images.service";
import { BadgesService, builtInBadgeCatalogue } from "./badges.service";

const AUDIENCES: BadgeAudience[] = ["ARTIST", "HOST", "ANY"];
const imageUrl = (key: string | null) => (key ? `/api/v1/media/image/${key}` : null);

/**
 * Admin badge management: upload artwork for any built-in badge level (the
 * default design shows otherwise), create custom badges, and award them by hand.
 */
@Injectable()
export class AdminBadgesService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly images: ImagesService,
    private readonly badges: BadgesService,
  ) {}

  async overview(): Promise<{ builtIn: AdminBuiltInBadge[]; custom: AdminCustomBadge[] }> {
    const [art, custom] = await Promise.all([
      this.prisma.badgeArtwork.findMany(),
      this.prisma.customBadge.findMany({
        orderBy: [{ archivedAt: "asc" }, { createdAt: "desc" }],
        include: { _count: { select: { awards: true } } },
      }),
    ]);
    const artBy = new Map(art.map((a) => [a.badgeKey, a.imageKey]));
    return {
      builtIn: builtInBadgeCatalogue().map((b) => ({
        ...b,
        imageUrl: imageUrl(artBy.get(b.id) ?? null),
        customArtwork: artBy.has(b.id),
      })),
      custom: custom.map((c) => ({
        id: c.id,
        name: c.name,
        description: c.description,
        imageUrl: imageUrl(c.imageKey),
        audience: c.audience as BadgeAudience,
        awardedCount: c._count.awards,
        createdAt: c.createdAt.toISOString(),
        archived: Boolean(c.archivedAt),
      })),
    };
  }

  /** New artwork for a built-in badge level, or null to go back to the default design */
  async setArtwork(adminId: string, badgeKey: string, image: string | null) {
    if (!builtInBadgeCatalogue().some((b) => b.id === badgeKey)) throw new NotFoundException("No such badge");
    if (!image) {
      await this.prisma.badgeArtwork.deleteMany({ where: { badgeKey } });
    } else {
      const key = await this.images.assertOwnedImage(adminId, "badge", image);
      await this.prisma.badgeArtwork.upsert({
        where: { badgeKey },
        create: { badgeKey, imageKey: key!, updatedById: adminId },
        update: { imageKey: key!, updatedById: adminId },
      });
    }
    this.badges.clearArtworkCache();
    return { success: true };
  }

  private clean(input: { name?: string; description?: string; audience?: string }) {
    const name = (input.name ?? "").trim();
    const description = (input.description ?? "").trim();
    if (name.length < 2 || name.length > 40) throw new BadRequestException("Badge names are 2 to 40 characters");
    if (description.length < 2 || description.length > 160) {
      throw new BadRequestException("Descriptions are 2 to 160 characters");
    }
    const audience = (input.audience ?? "ANY") as BadgeAudience;
    if (!AUDIENCES.includes(audience)) throw new BadRequestException("Choose artists, hosts or both");
    return { name, description, audience };
  }

  async create(adminId: string, input: { name?: string; description?: string; audience?: string; image?: string | null }) {
    const data = this.clean(input);
    const imageKey = input.image ? await this.images.assertOwnedImage(adminId, "badge", input.image) : null;
    const badge = await this.prisma.customBadge.create({
      data: { id: generateUuidV7(), ...data, imageKey, createdById: adminId },
    });
    return { success: true, id: badge.id };
  }

  async update(
    adminId: string,
    id: string,
    input: { name?: string; description?: string; audience?: string; image?: string | null; archived?: boolean },
  ) {
    const existing = await this.prisma.customBadge.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException("Badge not found");
    const data = this.clean({
      name: input.name ?? existing.name,
      description: input.description ?? existing.description,
      audience: input.audience ?? existing.audience,
    });
    let imageKey = existing.imageKey;
    if (input.image !== undefined) {
      imageKey = input.image ? await this.images.assertOwnedImage(adminId, "badge", input.image) : null;
    }
    await this.prisma.customBadge.update({
      where: { id },
      data: {
        ...data,
        imageKey,
        ...(input.archived !== undefined ? { archivedAt: input.archived ? new Date() : null } : {}),
      },
    });
    return { success: true };
  }

  async awards(id: string): Promise<AdminBadgeAward[]> {
    const rows = await this.prisma.customBadgeAward.findMany({
      where: { badgeId: id },
      orderBy: { awardedAt: "desc" },
      include: { user: { select: { id: true, username: true, displayName: true } } },
    });
    return rows.map((r) => ({
      userId: r.user.id,
      username: r.user.username,
      displayName: r.user.displayName,
      note: r.note,
      awardedAt: r.awardedAt.toISOString(),
    }));
  }

  /** Give a custom badge to someone by username (or user id) */
  async award(adminId: string, id: string, input: { username?: string; note?: string }) {
    const badge = await this.prisma.customBadge.findUnique({ where: { id } });
    if (!badge || badge.archivedAt) throw new NotFoundException("Badge not found");
    const handle = (input.username ?? "").trim().replace(/^@/, "").toLowerCase();
    if (!handle) throw new BadRequestException("Enter a username");
    const user = await this.prisma.user.findFirst({
      where: { normalizedUsername: handle, deletedAt: null },
      select: { id: true },
    });
    if (!user) throw new NotFoundException(`No one is called @${handle}`);
    const note = (input.note ?? "").trim().slice(0, 200) || null;
    await this.prisma.customBadgeAward.upsert({
      where: { badgeId_userId: { badgeId: id, userId: user.id } },
      create: { id: generateUuidV7(), badgeId: id, userId: user.id, note, awardedById: adminId },
      update: { note },
    });
    return { success: true };
  }

  /** Everyone who can be given a badge, A to Z by name (banned and deleted accounts left out) */
  async people(): Promise<AdminBadgePerson[]> {
    const users = await this.prisma.user.findMany({
      where: { deletedAt: null, accountStatus: { notIn: ["BANNED", "DELETION_PENDING"] } },
      select: {
        id: true,
        username: true,
        displayName: true,
        profile: { select: { avatarUrl: true } },
        hostProfile: { select: { id: true } },
      },
      take: 5000,
    });
    return users
      .map((u) => ({
        userId: u.id,
        username: u.username,
        displayName: u.displayName || u.username,
        avatarUrl: u.profile?.avatarUrl ?? null,
        isHost: Boolean(u.hostProfile),
      }))
      .sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { sensitivity: "base" }) || a.username.localeCompare(b.username));
  }

  /** Give a custom badge to several people at once (people who already have it keep it) */
  async awardMany(adminId: string, id: string, input: { userIds?: string[]; note?: string }) {
    const badge = await this.prisma.customBadge.findUnique({ where: { id } });
    if (!badge || badge.archivedAt) throw new NotFoundException("Badge not found");
    const ids = [...new Set((input.userIds ?? []).filter((x) => typeof x === "string"))].slice(0, 1000);
    if (!ids.length) throw new BadRequestException("Pick at least one person");
    const users = await this.prisma.user.findMany({ where: { id: { in: ids }, deletedAt: null }, select: { id: true } });
    const already = await this.prisma.customBadgeAward.findMany({
      where: { badgeId: id, userId: { in: users.map((u) => u.id) } },
      select: { userId: true },
    });
    const have = new Set(already.map((a) => a.userId));
    const note = (input.note ?? "").trim().slice(0, 200) || null;
    const fresh = users.filter((u) => !have.has(u.id));
    if (fresh.length) {
      await this.prisma.customBadgeAward.createMany({
        data: fresh.map((u) => ({ id: generateUuidV7(), badgeId: id, userId: u.id, note, awardedById: adminId })),
        skipDuplicates: true,
      });
    }
    return { success: true, awarded: fresh.length, alreadyHad: have.size };
  }

  /** One person's Top Host status and which custom badges they have */
  async recognitionFor(userId: string): Promise<import("@platform/types").AdminUserRecognition> {
    const [host, badges, awards] = await Promise.all([
      this.prisma.hostProfile.findUnique({ where: { userId }, select: { id: true } }),
      this.prisma.customBadge.findMany({ where: { archivedAt: null }, orderBy: { name: "asc" } }),
      this.prisma.customBadgeAward.findMany({ where: { userId }, select: { badgeId: true, note: true } }),
    ]);
    const mine = new Map(awards.map((a) => [a.badgeId, a.note]));
    return {
      hostProfileId: host?.id ?? null,
      trust: host ? await this.badges.trustForHost(host.id) : null,
      badges: badges.map((b) => ({
        id: b.id,
        name: b.name,
        description: b.description,
        imageUrl: imageUrl(b.imageKey),
        audience: b.audience as BadgeAudience,
        awarded: mine.has(b.id),
        note: mine.get(b.id) ?? null,
      })),
    };
  }

  async revoke(id: string, userId: string) {
    await this.prisma.customBadgeAward.deleteMany({ where: { badgeId: id, userId } });
    return { success: true };
  }
}

@Controller("admin/badges")
@UseGuards(SessionGuard, AuthorizationGuard)
@RequiredRoles(Role.OWNER_ADMIN, Role.MODERATOR)
export class AdminBadgesController {
  constructor(private readonly svc: AdminBadgesService) {}

  @Get()
  @RequiredPermissions(AdminPermission.USER_BAN_MANAGE)
  overview() {
    return this.svc.overview();
  }

  @Put("artwork/:badgeKey")
  @RequiredPermissions(AdminPermission.USER_BAN_MANAGE)
  setArtwork(@Req() req: RequestWithUser, @Param("badgeKey") badgeKey: string, @Body() body: { image?: string | null }) {
    return this.svc.setArtwork(req.user.id, badgeKey, body?.image ?? null);
  }

  @Post()
  @RequiredPermissions(AdminPermission.USER_BAN_MANAGE)
  create(@Req() req: RequestWithUser, @Body() body: any) {
    return this.svc.create(req.user.id, body ?? {});
  }

  @Patch(":id")
  @RequiredPermissions(AdminPermission.USER_BAN_MANAGE)
  update(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string, @Body() body: any) {
    return this.svc.update(req.user.id, id, body ?? {});
  }

  /** One person's Top Host status and badges (for the Users & Artists page) */
  @Get("users/:userId")
  @RequiredPermissions(AdminPermission.USER_BAN_MANAGE)
  recognition(@Param("userId", ParseUUIDPipe) userId: string) {
    return this.svc.recognitionFor(userId);
  }

  /** Everyone, A to Z, for the award pick list */
  @Get("people")
  @RequiredPermissions(AdminPermission.USER_BAN_MANAGE)
  people() {
    return this.svc.people();
  }

  /** Give one badge to many people */
  @Post(":id/awards/bulk")
  @RequiredPermissions(AdminPermission.USER_BAN_MANAGE)
  awardMany(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: { userIds?: string[]; note?: string },
  ) {
    return this.svc.awardMany(req.user.id, id, body ?? {});
  }

  @Get(":id/awards")
  @RequiredPermissions(AdminPermission.USER_BAN_MANAGE)
  awards(@Param("id", ParseUUIDPipe) id: string) {
    return this.svc.awards(id);
  }

  @Post(":id/awards")
  @RequiredPermissions(AdminPermission.USER_BAN_MANAGE)
  award(@Req() req: RequestWithUser, @Param("id", ParseUUIDPipe) id: string, @Body() body: { username?: string; note?: string }) {
    return this.svc.award(req.user.id, id, body ?? {});
  }

  @Delete(":id/awards/:userId")
  @RequiredPermissions(AdminPermission.USER_BAN_MANAGE)
  revoke(@Param("id", ParseUUIDPipe) id: string, @Param("userId", ParseUUIDPipe) userId: string) {
    return this.svc.revoke(id, userId);
  }
}
