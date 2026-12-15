import { Controller, Get, HttpCode, Post, Req, ServiceUnavailableException, UseGuards } from "@nestjs/common";
import { AdminPermission, Role } from "@platform/types";
import type { AdminEmailStatus } from "@platform/types";
import { SessionGuard } from "../auth/guards/session.guard";
import { AuthorizationGuard } from "../auth/guards/authorization.guard";
import { RequiredPermissions, RequiredRoles } from "../auth/decorators/auth.decorators";
import { RequestWithUser } from "../auth/interfaces/request-with-user.interface";
import { NodemailerMailDeliveryService } from "./mail.service";

/** Admin: is email set up, and does it actually send? */
@Controller("admin/system/email")
@UseGuards(SessionGuard, AuthorizationGuard)
@RequiredRoles(Role.OWNER_ADMIN, Role.MODERATOR)
export class AdminEmailController {
  constructor(private readonly mail: NodemailerMailDeliveryService) {}

  @Get()
  @RequiredPermissions(AdminPermission.USER_BAN_MANAGE)
  status(): AdminEmailStatus {
    return this.mail.status();
  }

  /** Sends a test email to the signed-in admin */
  @Post("test")
  @HttpCode(200)
  @RequiredPermissions(AdminPermission.USER_BAN_MANAGE)
  async test(@Req() req: RequestWithUser) {
    if (!this.mail.status().configured) {
      throw new ServiceUnavailableException("Email isn't set up yet: add the SMTP settings on Railway first");
    }
    try {
      await this.mail.sendTestEmail(req.user.email);
    } catch (e) {
      throw new ServiceUnavailableException(
        `The mail server refused it: ${e instanceof Error ? e.message.replace(/^Failed to deliver email: /, "") : String(e)}`,
      );
    }
    return { success: true, sentTo: req.user.email };
  }
}
