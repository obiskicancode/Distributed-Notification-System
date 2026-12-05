import { Module } from "@nestjs/common"
import { ApiKeysController } from "./api-keys.controller"
import { ApiKeysRepository } from "./api-keys.repository"
@Module({
  imports: [],
  controllers: [ApiKeysController],
  providers: [ApiKeysRepository],
  exports: [ApiKeysRepository],
})
export class ApiKeysModule {}
