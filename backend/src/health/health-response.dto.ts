import { ApiProperty } from '@nestjs/swagger';

export class BackendHealthDto {
  @ApiProperty({ example: 'ok' })
  status!: 'ok';
}

export class ChromeHealthDto {
  @ApiProperty({ enum: ['ok', 'down'], example: 'ok' })
  status!: 'ok' | 'down';

  @ApiProperty({ example: 'http://127.0.0.1:9222/json/version' })
  endpoint!: string;

  @ApiProperty({ example: 'Chrome/124.0.0.0', required: false })
  browser?: string;

  @ApiProperty({ example: '1.3', required: false })
  protocolVersion?: string;

  @ApiProperty({ example: 'ws://127.0.0.1:9222/devtools/browser/abc', required: false })
  webSocketDebuggerUrl?: string;

  @ApiProperty({ example: 'fetch failed', required: false })
  error?: string;
}

export class HealthResponseDto {
  @ApiProperty({ enum: ['ok', 'degraded'], example: 'ok' })
  status!: 'ok' | 'degraded';

  @ApiProperty({ example: '2026-04-30T19:00:00.000Z' })
  timestamp!: string;

  @ApiProperty({ example: 'browser-control-backend' })
  service!: string;

  @ApiProperty({ type: BackendHealthDto })
  backend!: BackendHealthDto;

  @ApiProperty({ type: ChromeHealthDto })
  chrome!: ChromeHealthDto;
}
