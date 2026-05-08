export interface CdpVersion {
  readonly browser: string;
  readonly protocolVersion: string;
  readonly webSocketDebuggerUrl: string;
}

export interface CdpVersionPayload {
  readonly Browser?: string;
  readonly 'Protocol-Version'?: string;
  readonly webSocketDebuggerUrl?: string;
}
