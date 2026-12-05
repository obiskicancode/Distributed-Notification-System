import { Module } from "@nestjs/common"
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core"
import { GlobalFilter } from "./common/exceptions/filters/global-filter"
import { LoggingInterceptor } from "./common/interceptors/logging.interceptor"
import { RedisModule } from "./providers/redis.provider"
import { NotificationsModule } from "./modules/notifications/notifications.module"
import { SharedModule } from "./modules/shared.module"
import { TemplateController } from "./modules/template/template.controller"
import { SwaggerModule } from "./swagger/swaggerModule"
import { ApplicationsModule } from "./modules/applications/application.module"
import { ApplicationGuard } from "./modules/applications/application.guard"
/**
 * Root module wiring the gateway's feature modules and global providers.
 */
@Module({
  imports: [
    ApplicationsModule,
    RedisModule,
    NotificationsModule,
    SharedModule,
    SwaggerModule,
  ],
  controllers: [TemplateController],
  providers: [
    { provide: APP_INTERCEPTOR, useClass: LoggingInterceptor },
    { provide: APP_FILTER, useClass: GlobalFilter },
    { provide: APP_GUARD, useClass: ApplicationGuard },
  ],
})
export class AppModule {}
