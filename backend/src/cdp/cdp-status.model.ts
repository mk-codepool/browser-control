export interface CdpStatus {
  readonly status: 'ok' | 'down';
  readonly endpoint: string;
  readonly browser?: string;
  readonly protocolVersion?: string;
  readonly webSocketDebuggerUrl?: string;
  readonly error?: string;
}
