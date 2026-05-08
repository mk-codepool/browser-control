import { CdpJsonObject, CdpJsonValue } from './cdp-json.model';

export interface CdpCommandRequest {
  readonly id: number;
  readonly method: string;
  readonly params: CdpJsonObject;
}

export interface CdpCommandError {
  readonly code: number;
  readonly message: string;
}

export interface CdpCommandResult {
  readonly id: number;
  readonly result?: CdpJsonValue;
  readonly error?: CdpCommandError;
}

export interface CdpCommandPayload {
  readonly id?: number;
  readonly result?: CdpJsonValue;
  readonly error?: CdpCommandError;
}
