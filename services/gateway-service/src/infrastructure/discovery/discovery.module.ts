import { Global, Module } from "@nestjs/common"
import { ConsulProvider } from "./consul.provider"
@Global()
@Module({ providers: [ConsulProvider], exports: [ConsulProvider] })
export class DiscoveryModule {}
