import { Global, Module } from "@nestjs/common";
import { S3StorageService } from "./s3-storage.service";
import { STORAGE_SERVICE } from "./storage.interface";
import { ImagesService } from "./images.service";

@Global()
@Module({
  providers: [
    {
      provide: STORAGE_SERVICE,
      useClass: S3StorageService,
    },
    ImagesService,
  ],
  exports: [STORAGE_SERVICE, ImagesService],
})
export class StorageModule {}
