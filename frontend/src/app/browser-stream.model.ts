export type BrowserStreamConnectionState = 'connecting' | 'connected' | 'disconnected' | 'error';

export type BrowserStreamFrameFormat = 'jpeg' | 'png';

export interface BrowserStreamFrameMetadata {
  pageScaleFactor?: number;
  offsetTop?: number;
  deviceWidth?: number;
  deviceHeight?: number;
  scrollOffsetX?: number;
  scrollOffsetY?: number;
  timestamp?: number;
}

export interface BrowserStreamFrame {
  type: 'frame';
  format: BrowserStreamFrameFormat;
  dataUrl: string;
  metadata: BrowserStreamFrameMetadata;
  receivedAt: string;
}

export interface BrowserStreamTarget {
  readonly id: string;
  readonly title: string;
  readonly type: string;
  readonly url: string;
  readonly active: boolean;
}

export interface BrowserStreamStatusMessage {
  type: 'status';
  state: 'connecting' | 'connected' | 'disconnected';
  message: string;
  targetId?: string;
  targetTitle?: string;
  targetUrl?: string;
  targets?: BrowserStreamTarget[];
}

export interface BrowserStreamErrorMessage {
  type: 'error';
  message: string;
}

export type BrowserStreamMessage = BrowserStreamFrame | BrowserStreamStatusMessage | BrowserStreamErrorMessage;

export interface BrowserStreamState {
  connection: BrowserStreamConnectionState;
  message: string;
  frame: BrowserStreamFrame | null;
  targetId: string | null;
  targetTitle: string | null;
  targetUrl: string | null;
  targets: BrowserStreamTarget[];
}

export interface BrowserViewportSize {
  readonly width: number;
  readonly height: number;
}

export type BrowserControlInputKind = 'mouse' | 'keyboard';

export type BrowserControlMouseEventType = 'mouseMoved' | 'mousePressed' | 'mouseReleased' | 'mouseWheel';

export type BrowserControlMouseButton = 'none' | 'left' | 'middle' | 'right' | 'back' | 'forward';

export type BrowserControlKeyEventType = 'keyDown' | 'keyUp';

export interface BrowserControlInputEvent {
  readonly kind: BrowserControlInputKind;
  readonly type: BrowserControlMouseEventType | BrowserControlKeyEventType;
  readonly x?: number;
  readonly y?: number;
  readonly button?: BrowserControlMouseButton;
  readonly buttons?: number;
  readonly clickCount?: number;
  readonly deltaX?: number;
  readonly deltaY?: number;
  readonly key?: string;
  readonly code?: string;
  readonly text?: string;
  readonly windowsVirtualKeyCode?: number;
  readonly modifiers?: number;
}

export interface BrowserInputResult {
  readonly accepted: boolean;
  readonly dispatchedAt: string;
}

export interface BrowserRenderedFrameRect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
  readonly frameWidth: number;
  readonly frameHeight: number;
}
