import { Module } from "@nestjs/common";
import { AdminTracksController } from "./admin-tracks.controller";
import { AdminTracksService } from "./admin-tracks.service";
import { AdminUsersController } from "./admin-users.controller";
import { AdminUsersService } from "./admin-users.service";
import { AdminDashboardController } from "./admin-dashboard.controller";
import { AdminDashboardService } from "./admin-dashboard.service";
import { AdminSubmissionsController } from "./admin-submissions.controller";
import { AdminSubmissionsService } from "./admin-submissions.service";
import { AdminHostsController } from "./admin-hosts.controller";
import { AdminHostsService } from "./admin-hosts.service";
import { AdminStationsController } from "./admin-stations.controller";
import { AdminStationsService } from "./admin-stations.service";
import { AdminLiveSessionsController } from "./admin-live-sessions.controller";
import { AdminLiveSessionsService } from "./admin-live-sessions.service";
import { AdminLedgerController } from "./admin-ledger.controller";
import { AdminLedgerService } from "./admin-ledger.service";
import { AdminIncomeController } from "./admin-income.controller";
import { AdminIncomeService } from "./admin-income.service";
import { AdminAiMusicController } from "./admin-ai-music.controller";
import { AdminAiMusicService } from "./admin-ai-music.service";
import { PaymentsModule } from "../payments/payments.module";
import { AdminPaymentsController } from "./admin-payments.controller";
import { AdminPaymentsService } from "./admin-payments.service";
import { AdminReconciliationController } from "./admin-reconciliation.controller";
import { AdminReconciliationService } from "./admin-reconciliation.service";
import { AdminReservationsController } from "./admin-reservations.controller";
import { AdminReservationsService } from "./admin-reservations.service";
import { AdminAuditLogsController } from "./admin-audit-logs.controller";
import { AdminAuditLogsService } from "./admin-audit-logs.service";
import { AdminMediaController } from "./admin-media.controller";
import { AdminReportsController, ReportsController } from "../reports/reports.controller";
import { ReportsService } from "../reports/reports.service";
import { LiveSessionsModule } from "../live-sessions/live-sessions.module";
import { AdminBadgesController, AdminBadgesService } from "../badges/admin-badges.controller";
import { TracksModule } from "../tracks/tracks.module";
import { AuthModule } from "../auth/auth.module";
import { MediaProcessingQueueService } from "../tracks/media-processing-queue.service";
import { BullModule } from "@nestjs/bullmq";
import { MEDIA_PROCESSING_QUEUE } from "../tracks/media-processing-queue.service";

@Module({
  imports: [
    AuthModule,
    TracksModule,
    PaymentsModule,
    LiveSessionsModule,
    BullModule.registerQueue({
      name: MEDIA_PROCESSING_QUEUE,
    }),
  ],
  controllers: [
    ReportsController,
    AdminReportsController,
    AdminBadgesController,
    AdminTracksController,
    AdminUsersController,
    AdminDashboardController,
    AdminSubmissionsController,
    AdminHostsController,
    AdminStationsController,
    AdminLiveSessionsController,
    AdminLedgerController,
    AdminIncomeController,
    AdminAiMusicController,
    AdminPaymentsController,
    AdminReconciliationController,
    AdminReservationsController,
    AdminAuditLogsController,
    AdminMediaController,
  ],
  providers: [
    ReportsService,
    AdminBadgesService,
    AdminTracksService,
    AdminUsersService,
    AdminDashboardService,
    AdminSubmissionsService,
    AdminHostsService,
    AdminStationsService,
    AdminLiveSessionsService,
    AdminLedgerService,
    AdminIncomeService,
    AdminAiMusicService,
    AdminPaymentsService,
    AdminReconciliationService,
    AdminReservationsService,
    AdminAuditLogsService,
    MediaProcessingQueueService,
  ],
  exports: [
    AdminTracksService,
    AdminUsersService,
    AdminDashboardService,
    AdminSubmissionsService,
    AdminHostsService,
    AdminStationsService,
    AdminLiveSessionsService,
    AdminLedgerService,
    AdminPaymentsService,
    AdminReconciliationService,
    AdminReservationsService,
    AdminAuditLogsService,
  ],
})
export class AdminTracksModule {}

