export interface BackendHealthDto {
  status: 'ok';
}

export interface ChromeHealthDto {
  status: 'ok' | 'down';
  endpoint: string;
  browser?: string;
  protocolVersion?: string;
  webSocketDebuggerUrl?: string;
  error?: string;
}

export interface HealthResponseDto {
  status: 'ok' | 'degraded';
  timestamp: string;
  service: string;
  backend: BackendHealthDto;
  chrome: ChromeHealthDto;
}
