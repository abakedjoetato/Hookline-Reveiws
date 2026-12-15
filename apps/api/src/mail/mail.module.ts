import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import {
  NodemailerMailDeliveryService,
  InMemoryMailDeliveryService,
} from "./mail.service";
import { AdminEmailController } from "./admin-email.controller";

@Module({
  imports: [ConfigModule],
  controllers: [AdminEmailController],
  providers: [
    InMemoryMailDeliveryService,
    NodemailerMailDeliveryService,
    {
      provide: "MailDeliveryService",
      useFactory: (
        configService: ConfigService,
        inMemory: InMemoryMailDeliveryService,
        nodeMailer: NodemailerMailDeliveryService,
      ) => {
        const isTest = configService.get<string>("NODE_ENV") === "test";
        return isTest ? inMemory : nodeMailer;
      },
      inject: [
        ConfigService,
        InMemoryMailDeliveryService,
        NodemailerMailDeliveryService,
      ],
    },
  ],
  exports: ["MailDeliveryService", InMemoryMailDeliveryService, NodemailerMailDeliveryService],
})
export class MailModule {}
