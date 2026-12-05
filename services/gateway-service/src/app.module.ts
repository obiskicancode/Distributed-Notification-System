import { Module } from "@nestjs/common"
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core"
import { GlobalFilter } from "./common/exceptions/filters/global-filter"
import { LoggingInterceptor } from "./common/interceptors/logging.interceptor"
import { ApplicationGuard } from "./common/guards/application.guard"
import { DatabaseModule } from "./infrastructure/database/database.module"
import { RedisModule } from "./infrastructure/redis/redis.provider"
import { DiscoveryModule } from "./infrastructure/discovery/discovery.module"
import { ApplicationsModule } from "./modules/applications/applications.module"
import { ApiKeysModule } from "./modules/api-keys/api-keys.module"
import { NotificationsModule } from "./modules/notifications/notifications.module"
import { TemplatesModule } from "./modules/templates/templates.module"
import { SwaggerModule } from "./modules/documentation/documentation.module"
@Module({
  imports: [
    DatabaseModule,
    RedisModule,
    DiscoveryModule,
    ApplicationsModule,
    ApiKeysModule,
    NotificationsModule,
    TemplatesModule,
    SwaggerModule,
  ],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
    { provide: APP_FILTER, useClass: GlobalFilter },
    { provide: APP_GUARD, useClass: ApplicationGuard },
  ],
})
export class AppModule {}
