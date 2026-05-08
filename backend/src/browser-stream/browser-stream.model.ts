import { CdpJsonObject } from '../cdp/cdp-json.model';

export type BrowserStreamFormat = 'jpeg' | 'png';

export interface BrowserStreamStartOptions {
  readonly format: BrowserStreamFormat;
  readonly quality: number;
  readonly everyNthFrame: number;
}

export interface BrowserViewportSize {
  readonly width: number;
  readonly height: number;
}

export type BrowserInputKind = 'mouse' | 'keyboard';

export type BrowserInputMouseEventType = 'mouseMoved' | 'mousePressed' | 'mouseReleased' | 'mouseWheel';

export type BrowserInputMouseButton = 'none' | 'left' | 'middle' | 'right' | 'back' | 'forward';

export type BrowserInputKeyEventType = 'keyDown' | 'keyUp';

export interface BrowserInputResult {
  readonly accepted: boolean;
  readonly dispatchedAt: string;
}

export interface BrowserStreamTargetSummary {
  readonly id: string;
  readonly title: string;
  readonly type: string;
  readonly url: string;
  readonly active: boolean;
}

export interface BrowserStreamFrameMetadata {
  readonly pageScaleFactor?: number;
  readonly offsetTop?: number;
  readonly deviceWidth?: number;
  readonly deviceHeight?: number;
  readonly scrollOffsetX?: number;
  readonly scrollOffsetY?: number;
  readonly timestamp?: number;
}

export interface BrowserStreamFrameMessage {
  readonly type: 'frame';
  readonly format: BrowserStreamFormat;
  readonly dataUrl: string;
  readonly metadata: BrowserStreamFrameMetadata;
  readonly receivedAt: string;
}

export interface BrowserStreamStatusMessage {
  readonly type: 'status';
  readonly state: 'connecting' | 'connected' | 'disconnected';
  readonly message: string;
  readonly targetId?: string;
  readonly targetTitle?: string;
  readonly targetUrl?: string;
  readonly targets?: BrowserStreamTargetSummary[];
}

export interface BrowserStreamErrorMessage {
  readonly type: 'error';
  readonly message: string;
}

export type BrowserStreamMessage = BrowserStreamFrameMessage | BrowserStreamStatusMessage | BrowserStreamErrorMessage;

export interface CdpSocketPayload {
  readonly id?: number;
  readonly method?: string;
  readonly params?: CdpJsonObject;
}
