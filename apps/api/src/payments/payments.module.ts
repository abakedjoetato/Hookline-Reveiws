import { Module } from "@nestjs/common";
import { StripeService } from "./stripe.service";
import { WebhooksService } from "./webhooks.service";
import { StripeFeesService } from "./stripe-fees.service";
import { PaymentsController } from "./payments.controller";
import { LiveSessionsModule } from "../live-sessions/live-sessions.module";

@Module({
  imports: [LiveSessionsModule],
  controllers: [PaymentsController],
  providers: [
    StripeService,
    WebhooksService,
    StripeFeesService,
  ],
  exports: [StripeService, StripeFeesService],
})
export class PaymentsModule {}
