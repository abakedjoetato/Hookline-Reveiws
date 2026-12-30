import {
  Controller,
  Get,
  Post,
  Put,
  Param,
  Query,
  Body,
  UseGuards,
  Req,
  BadRequestException,
} from "@nestjs/common";
import { SessionGuard } from "../auth/guards/session.guard";
import { AuthorizationGuard } from "../auth/guards/authorization.guard";
import { RequiredRoles, RequiredPermissions } from "../auth/decorators/auth.decorators";
import { Role, AdminPermission, AdminHostFilterDto } from "@platform/types";
import { RequestWithUser } from "../auth/interfaces/request-with-user.interface";
import { AdminHostsService } from "./admin-hosts.service";

@Controller("admin")
@UseGuards(SessionGuard, AuthorizationGuard)
@RequiredRoles(Role.OWNER_ADMIN, Role.MODERATOR)
export class AdminHostsController {
  constructor(private readonly hostsService: AdminHostsService) {}

  @Get("hosts")
  @RequiredPermissions(AdminPermission.USER_BAN_MANAGE)
  async getHosts(@Query() query: AdminHostFilterDto) {
    return this.hostsService.getHosts(query);
  }

  // Approve / reject / suspend live in host/admin-host-applications.controller.ts
  // so there is a single approval path (role, station, Stripe checks).

  @Post("hosts/:id/reinstate")
  @RequiredPermissions(AdminPermission.USER_BAN_MANAGE)
  async reinstateHost(
    @Req() req: RequestWithUser,
    @Param("id") id: string,
    @Body() body: { reason?: string },
  ) {
    return this.hostsService.reinstateHost(
      id,
      req.user.id,
      body.reason || "Host reinstated by administrator",
    );
  }

  /** Sound check (beta): auto-marks audible defects in songs this host plays */
  @Put("hosts/:id/sound-check")
  @RequiredPermissions(AdminPermission.USER_BAN_MANAGE)
  async setSoundCheck(
    @Req() req: RequestWithUser,
    @Param("id") id: string,
    @Body() body: { enabled?: unknown; reason?: string },
  ) {
    if (typeof body?.enabled !== "boolean") throw new BadRequestException("Say whether sound check is on or off");
    return this.hostsService.setSoundCheck(id, req.user.id, body.enabled, body?.reason);
  }

  /** Streaming audio on TheQueue: block a host from it (every host can by default) */
  @Put("hosts/:id/on-site-streaming")
  @RequiredPermissions(AdminPermission.USER_BAN_MANAGE)
  async setOnSiteStreaming(
    @Req() req: RequestWithUser,
    @Param("id") id: string,
    @Body() body: { blocked?: unknown; reason?: string },
  ) {
    if (typeof body?.blocked !== "boolean") throw new BadRequestException("Say whether the host is blocked or allowed");
    return this.hostsService.setOnSiteStreaming(id, req.user.id, body.blocked, body?.reason);
  }

  /** Trusted ("Top Host"): AUTO = earned, ALWAYS = permanent (overrides requirements), NEVER */
  @Put("hosts/:id/trust")
  @RequiredPermissions(AdminPermission.USER_BAN_MANAGE)
  async setTrust(
    @Req() req: RequestWithUser,
    @Param("id") id: string,
    @Body() body: { override?: string; reason?: string },
  ) {
    return this.hostsService.setTrust(id, req.user.id, String(body?.override ?? ""), body?.reason);
  }
}
