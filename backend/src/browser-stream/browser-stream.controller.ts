import { Body, Controller, Get, Post } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Observable } from 'rxjs';
import { BrowserInputEventDto, BrowserInputResultDto } from './browser-input.dto';
import { BrowserStreamStatusDto } from './browser-stream-status.dto';
import { BrowserStreamService } from './browser-stream.service';
import { BrowserViewportDto } from './browser-viewport.dto';

@ApiTags('browser-stream')
@Controller('browser-stream')
export class BrowserStreamController {
  constructor(private readonly browserStreamService: BrowserStreamService) {}

  @Get('status')
  @ApiOperation({ summary: 'Return browser stream availability and endpoint details.' })
  @ApiOkResponse({ type: BrowserStreamStatusDto })
  getStatus(): Observable<BrowserStreamStatusDto> {
    return this.browserStreamService.getStatus();
  }

  @Post('viewport')
  @ApiOperation({ summary: 'Resize the controlled browser viewport to match the web app container.' })
  @ApiOkResponse({ type: BrowserViewportDto })
  setViewport(@Body() viewport: BrowserViewportDto): Observable<BrowserViewportDto> {
    return this.browserStreamService.setViewport(viewport);
  }

  @Post('input')
  @ApiOperation({ summary: 'Dispatch mouse or keyboard input to the controlled browser viewport.' })
  @ApiOkResponse({ type: BrowserInputResultDto })
  dispatchInput(@Body() input: BrowserInputEventDto): Observable<BrowserInputResultDto> {
    return this.browserStreamService.dispatchInput(input);
  }
}
