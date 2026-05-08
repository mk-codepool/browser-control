import { HealthResponseDto } from './api/models/health-response-dto.model';

export type BackendConnectionState = 'checking' | 'online' | 'offline';

export interface BackendStatus {
  state: BackendConnectionState;
  checkedAt: string;
  summary: string;
  health: HealthResponseDto | null;
}
