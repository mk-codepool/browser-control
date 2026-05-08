import { Module } from '@nestjs/common';
import { CdpModule } from '../cdp/cdp.module';
import { BrowserStreamController } from './browser-stream.controller';
import { BrowserStreamGateway } from './browser-stream.gateway';
import { BrowserStreamService } from './browser-stream.service';

@Module({
  imports: [CdpModule],
  controllers: [BrowserStreamController],
  providers: [BrowserStreamGateway, BrowserStreamService],
  exports: [BrowserStreamGateway, BrowserStreamService]
})
export class BrowserStreamModule {}
