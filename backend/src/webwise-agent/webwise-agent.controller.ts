import { Body, Controller, Post } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Observable } from 'rxjs';
import {
  WebwiseAgentRequestDto,
  WebwiseAgentResponseDto,
  WebwiseAgentScreenshotDto,
  WebwisePageAnalysisDto
} from './webwise-agent.dto';
import { WebwiseAgentService } from './webwise-agent.service';

@ApiTags('webwise-agent')
@Controller('webwise-agent')
export class WebwiseAgentController {
  constructor(private readonly webwiseAgentService: WebwiseAgentService) {}

  @Post('messages')
  @ApiOperation({ summary: 'Send a chat turn to the local Webwise Agent.' })
  @ApiOkResponse({ type: WebwiseAgentResponseDto })
  sendMessage(@Body() request: WebwiseAgentRequestDto): Observable<WebwiseAgentResponseDto> {
    return this.webwiseAgentService.sendMessage(request);
  }

  @Post('screenshot')
  @ApiOperation({ summary: 'Capture the full scrollable page for Webwise Agent context.' })
  @ApiOkResponse({ type: WebwiseAgentScreenshotDto })
  captureScreenshot(): Observable<WebwiseAgentScreenshotDto> {
    return this.webwiseAgentService.captureFullPageScreenshot();
  }

  @Post('page-analysis')
  @ApiOperation({ summary: 'Analyze the current page from CDP DOM, Accessibility, and viewport visual context.' })
  @ApiOkResponse({ type: WebwisePageAnalysisDto })
  analyzePage(): Observable<WebwisePageAnalysisDto> {
    return this.webwiseAgentService.analyzeCurrentPageFromScreenshot();
  }
}
