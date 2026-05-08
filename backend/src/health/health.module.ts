import { Module } from '@nestjs/common';
import { CdpModule } from '../cdp/cdp.module';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

@Module({
  imports: [CdpModule],
  controllers: [HealthController],
  providers: [HealthService]
})
export class HealthModule {}
