import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from "@nestjs/common";
import { Throttle, ThrottlerGuard } from "@nestjs/throttler";
import { AdminPermission, Role } from "@platform/types";
import type { ReportAction, ReportReason, ReportTargetType } from "@platform/types";
import { SessionGuard } from "../auth/guards/session.guard";
import { AuthorizationGuard } from "../auth/guards/authorization.guard";
import { RequiredPermissions, RequiredRoles } from "../auth/decorators/auth.decorators";
import { RequestWithUser } from "../auth/interfaces/request-with-user.interface";
import { ReportsService } from "./reports.service";

/** Signed-in people report a song or a host: POST /api/v1/reports */
@Controller("reports")
@UseGuards(SessionGuard, ThrottlerGuard)
export class ReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Post()
  @Throttle({ default: { limit: 10, ttl: 10 * 60 * 1000 } })
  create(
    @Req() req: RequestWithUser,
    @Body() body: { targetType?: ReportTargetType; targetId?: string; reason?: ReportReason; details?: string },
  ) {
    return this.reports.create(req.user.id, {
      targetType: body?.targetType as ReportTargetType,
      targetId: String(body?.targetId ?? ""),
      reason: body?.reason as ReportReason,
      details: body?.details,
    });
  }
}

/** Admin review queue: GET /api/v1/admin/reports, POST /api/v1/admin/reports/:id/resolve */
@Controller("admin/reports")
@UseGuards(SessionGuard, AuthorizationGuard)
@RequiredRoles(Role.OWNER_ADMIN, Role.MODERATOR)
export class AdminReportsController {
  constructor(private readonly reports: ReportsService) {}

  @Get()
  @RequiredPermissions(AdminPermission.USER_BAN_MANAGE)
  list(@Query("status") status?: string) {
    return this.reports.list({ status: status === "closed" ? "closed" : "open" });
  }

  @Post(":id/resolve")
  @RequiredPermissions(AdminPermission.USER_BAN_MANAGE)
  resolve(
    @Req() req: RequestWithUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() body: { action?: ReportAction; notes?: string },
  ) {
    return this.reports.resolve(req.user.id, id, { action: body?.action as ReportAction, notes: body?.notes });
  }
}
