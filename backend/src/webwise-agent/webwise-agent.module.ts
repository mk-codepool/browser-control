import { Module } from '@nestjs/common';
import { BrowserStreamModule } from '../browser-stream/browser-stream.module';
import { CdpModule } from '../cdp/cdp.module';
import { WebwiseAgentController } from './webwise-agent.controller';
import { WebwiseAgentMessagesService } from './webwise-agent-messages.service';
import { WebwiseAgentService } from './webwise-agent.service';
import { WebwisePageAnalyzerService } from './webwise-page-analyzer.service';
import { WebwisePageMemoryWatcherService } from './webwise-page-memory-watcher.service';

@Module({
  imports: [BrowserStreamModule, CdpModule],
  controllers: [WebwiseAgentController],
  providers: [
    WebwiseAgentMessagesService,
    WebwiseAgentService,
    WebwisePageAnalyzerService,
    WebwisePageMemoryWatcherService
  ],
  exports: [WebwiseAgentMessagesService, WebwiseAgentService, WebwisePageAnalyzerService]
})
export class WebwiseAgentModule {}
