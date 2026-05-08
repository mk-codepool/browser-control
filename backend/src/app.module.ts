import { Module } from '@nestjs/common';
import { BrowserStreamModule } from './browser-stream/browser-stream.module';
import { CdpModule } from './cdp/cdp.module';
import { HealthModule } from './health/health.module';
import { WebwiseAgentModule } from './webwise-agent/webwise-agent.module';

@Module({
  imports: [BrowserStreamModule, CdpModule, HealthModule, WebwiseAgentModule]
})
export class AppModule {}
