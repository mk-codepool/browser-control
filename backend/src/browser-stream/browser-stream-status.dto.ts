import { ApiProperty } from '@nestjs/swagger';

export class BrowserStreamTargetDto {
  @ApiProperty({ example: 'A3D4C9EF' })
  id!: string;

  @ApiProperty({ example: 'Browser Control' })
  title!: string;

  @ApiProperty({ example: 'page' })
  type!: string;

  @ApiProperty({ example: 'http://localhost:4200/' })
  url!: string;

  @ApiProperty({ example: true })
  active!: boolean;
}

export class BrowserStreamStatusDto {
  @ApiProperty({ example: true })
  available!: boolean;

  @ApiProperty({ example: '/api/browser-stream/ws' })
  endpoint!: string;

  @ApiProperty({ type: BrowserStreamTargetDto, required: false })
  target?: BrowserStreamTargetDto;

  @ApiProperty({ type: () => [BrowserStreamTargetDto] })
  targets!: BrowserStreamTargetDto[];

  @ApiProperty({ example: 'No debuggable page target is available.', required: false })
  error?: string;
}
