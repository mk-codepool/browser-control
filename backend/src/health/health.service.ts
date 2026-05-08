import { Injectable } from '@nestjs/common';
import { map, Observable } from 'rxjs';
import { CdpService } from '../cdp/cdp.service';
import { CdpStatus } from '../cdp/cdp-status.model';
import { HealthResponseDto } from './health-response.dto';

@Injectable()
export class HealthService {
  constructor(private readonly cdpService: CdpService) {}

  getHealth(): Observable<HealthResponseDto> {
    return this.cdpService.getStatus().pipe(
      map(
        (chromeStatus: CdpStatus): HealthResponseDto => ({
          status: chromeStatus.status === 'ok' ? 'ok' : 'degraded',
          timestamp: new Date().toISOString(),
          service: 'browser-control-backend',
          backend: {
            status: 'ok'
          },
          chrome: chromeStatus
        })
      )
    );
  }
}
