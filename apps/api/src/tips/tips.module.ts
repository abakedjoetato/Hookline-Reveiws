import { Module } from "@nestjs/common";
import { PaymentsModule } from "../payments/payments.module";
import { TipsController } from "./tips.controller";
import { TipsService } from "./tips.service";

@Module({
  imports: [PaymentsModule],
  controllers: [TipsController],
  providers: [TipsService],
})
export class TipsModule {}
