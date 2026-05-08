import { ApiProperty } from '@nestjs/swagger';

export class BrowserViewportDto {
  @ApiProperty({
    description: 'Browser viewport width in CSS pixels.',
    example: 1280,
    minimum: 320,
    maximum: 3840
  })
  readonly width!: number;

  @ApiProperty({
    description: 'Browser viewport height in CSS pixels.',
    example: 720,
    minimum: 240,
    maximum: 2160
  })
  readonly height!: number;
}
