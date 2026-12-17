import { Controller, Get, Query, UseGuards } from "@nestjs/common";
import { SessionGuard } from "../auth/guards/session.guard";
import { AuthorizationGuard } from "../auth/guards/authorization.guard";
import { RequiredRoles, RequiredPermissions } from "../auth/decorators/auth.decorators";
import { Role, AdminPermission } from "@platform/types";
import { AdminIncomeService } from "./admin-income.service";
import { safeTimeZone } from "./income-report";

/** The site's income after Stripe fees. Owner only (moderators can't see it). */
@Controller("admin/income")
@UseGuards(SessionGuard, AuthorizationGuard)
@RequiredRoles(Role.OWNER_ADMIN)
export class AdminIncomeController {
  constructor(private readonly incomeService: AdminIncomeService) {}

  @Get()
  @RequiredPermissions(AdminPermission.ADMIN_PLATFORM_FULL)
  async getIncome(@Query("tz") tz?: string) {
    return this.incomeService.getIncomeReport(safeTimeZone(tz));
  }
}
