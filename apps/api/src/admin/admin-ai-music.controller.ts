import { Body, Controller, Get, Put, Req, UseGuards } from "@nestjs/common";
import { IsBoolean } from "class-validator";
import { SessionGuard } from "../auth/guards/session.guard";
import { AuthorizationGuard } from "../auth/guards/authorization.guard";
import { RequiredRoles, RequiredPermissions } from "../auth/decorators/auth.decorators";
import { Role, AdminPermission } from "@platform/types";
import { RequestWithUser } from "../auth/interfaces/request-with-user.interface";
import { AdminAiMusicService } from "./admin-ai-music.service";

class SetBackCheckDto {
  @IsBoolean()
  enabled!: boolean;
}

/** AI music checks: progress, credit estimate and the older-songs switch. Owner only. */
@Controller("admin/ai-music")
@UseGuards(SessionGuard, AuthorizationGuard)
@RequiredRoles(Role.OWNER_ADMIN)
export class AdminAiMusicController {
  constructor(private readonly service: AdminAiMusicService) {}

  @Get()
  @RequiredPermissions(AdminPermission.ADMIN_PLATFORM_FULL)
  async status() {
    return this.service.status();
  }

  @Put("back-check")
  @RequiredPermissions(AdminPermission.ADMIN_PLATFORM_FULL)
  async setBackCheck(@Req() req: RequestWithUser, @Body() body: SetBackCheckDto) {
    return this.service.setBackCheck(req.user.id, body.enabled);
  }
}
