import { CdpCommandError } from './cdp-command.model';
import { CdpJsonObject, CdpJsonValue } from './cdp-json.model';

export interface CdpSocketCommand {
  readonly method: string;
  readonly params?: CdpJsonObject;
}

export interface CdpSocketMessage {
  readonly id?: number;
  readonly method?: string;
  readonly params?: CdpJsonObject;
  readonly result?: CdpJsonValue;
  readonly error?: CdpCommandError;
}

export interface CdpSocketMessagePayload {
  readonly id?: number;
  readonly method?: string;
  readonly params?: CdpJsonValue;
  readonly result?: CdpJsonValue;
  readonly error?: CdpCommandError;
}
