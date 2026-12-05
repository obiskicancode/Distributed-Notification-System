import {
  Injectable,
  type OnModuleInit,
  type OnApplicationShutdown,
} from "@nestjs/common"
import { NotificationStore } from "@dns/shared/application/store"

/**
 * Nest lifecycle wrapper around the shared notification store.
 */
@Injectable()
export class ApplicationStore
  extends NotificationStore
  implements OnModuleInit, OnApplicationShutdown
{
  async onModuleInit() {
    await this.initialize()
  }
  async onApplicationShutdown() {
    await this.close()
  }
}
