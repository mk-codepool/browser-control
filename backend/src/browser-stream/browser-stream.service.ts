import { BadRequestException, Injectable } from '@nestjs/common';
import { catchError, distinctUntilChanged, map, mergeMap, Observable, of, Subscription, switchMap } from 'rxjs';
import { CdpCommandRequest, CdpCommandResult } from '../cdp/cdp-command.model';
import { CdpJsonObject, CdpJsonValue } from '../cdp/cdp-json.model';
import { CdpService } from '../cdp/cdp.service';
import { CdpTarget } from '../cdp/cdp-target.model';
import {
  BrowserInputKeyEventType,
  BrowserInputMouseButton,
  BrowserInputMouseEventType,
  BrowserInputResult,
  BrowserStreamFrameMetadata,
  BrowserStreamMessage,
  BrowserStreamStartOptions,
  BrowserStreamTargetSummary,
  BrowserViewportSize,
  CdpSocketPayload
} from './browser-stream.model';
import { BrowserInputEventDto } from './browser-input.dto';
import { BrowserStreamStatusDto } from './browser-stream-status.dto';
import { BrowserViewportDto } from './browser-viewport.dto';

@Injectable()
export class BrowserStreamService {
  private commandId = 0;
  private readonly endpoint = '/api/browser-stream/ws';
  private readonly options: BrowserStreamStartOptions = {
    format: 'jpeg',
    quality: 70,
    everyNthFrame: 1
  };
  private readonly minimumViewport: BrowserViewportSize = { width: 320, height: 240 };
  private readonly maximumViewport: BrowserViewportSize = { width: 3840, height: 2160 };
  private readonly browserWindowPadding: BrowserViewportSize = { width: 96, height: 168 };
  private readonly viewportCorrectionCooldownMs = 750;
  private readonly targetMetadataRefreshMs = 1500;
  private requestedViewport: BrowserViewportSize | null = null;
  private lastViewportCorrectionAt = 0;
  private viewportCorrectionPauseCount = 0;

  constructor(private readonly cdpService: CdpService) {}

  getStatus(): Observable<BrowserStreamStatusDto> {
    return this.cdpService.getPageTargets().pipe(
      map(
        (targets: CdpTarget[]): BrowserStreamStatusDto => {
          const target = this.resolveActiveTarget(targets);

          return {
            available: true,
            endpoint: this.endpoint,
            target: {
              id: target.id,
              title: target.title,
              type: target.type,
              url: target.url,
              active: true
            },
            targets: this.toTargetSummaries(targets, target.id)
          };
        }
      ),
      catchError(
        (error: Error): Observable<BrowserStreamStatusDto> =>
          of({
            available: false,
            endpoint: this.endpoint,
            targets: [],
            error: error.message
          })
      )
    );
  }

  streamFrames(): Observable<BrowserStreamMessage> {
    return new Observable<BrowserStreamMessage>((subscriber): (() => void) => {
      subscriber.next({
        type: 'status',
        state: 'connecting',
        message: 'Connecting to Chrome page target'
      });

      const subscription = this.cdpService.activePageTargetId$
        .pipe(
          distinctUntilChanged(),
          switchMap((): Observable<BrowserStreamMessage> => {
            return this.cdpService
              .getPageTarget()
              .pipe(mergeMap((target: CdpTarget): Observable<BrowserStreamMessage> => this.openScreencast(target)));
          })
        )
        .subscribe(subscriber);

      return (): void => {
        subscription.unsubscribe();
      };
    });
  }

  setViewport(viewport: BrowserViewportDto): Observable<BrowserViewportSize> {
    const size = this.normalizeViewport(viewport);
    this.requestedViewport = size;

    if (this.isViewportCorrectionPaused()) {
      return of(size);
    }

    return this.applyRequestedViewport(size);
  }

  pauseViewportCorrection(): void {
    this.viewportCorrectionPauseCount += 1;
  }

  resumeViewportCorrection(): void {
    this.viewportCorrectionPauseCount = Math.max(0, this.viewportCorrectionPauseCount - 1);

    if (this.isViewportCorrectionPaused() || !this.requestedViewport) {
      return;
    }

    this.applyRequestedViewport(this.requestedViewport).subscribe({
      error: (): void => undefined
    });
  }

  private applyRequestedViewport(size: BrowserViewportSize): Observable<BrowserViewportSize> {
    return this.cdpService.getPageTarget().pipe(
      mergeMap((target: CdpTarget): Observable<BrowserViewportSize> => {
        return this.ensureBrowserWindowForViewport(target, size)
          .pipe(
            mergeMap(
              (): Observable<CdpCommandResult> =>
                this.cdpService.sendCommandToTarget(target, 'Emulation.setDeviceMetricsOverride', this.getDeviceMetricsParams(size))
            )
          )
          .pipe(map((): BrowserViewportSize => size));
      })
    );
  }

  dispatchInput(input: BrowserInputEventDto): Observable<BrowserInputResult> {
    const command = this.getInputCommand(input);

    return this.cdpService.getPageTarget().pipe(
      mergeMap((target: CdpTarget): Observable<CdpCommandResult> => {
        return this.cdpService.sendCommandToTarget(target, command.method, command.params);
      }),
      map(
        (): BrowserInputResult => ({
          accepted: true,
          dispatchedAt: new Date().toISOString()
        })
      )
    );
  }

  private openScreencast(target: CdpTarget): Observable<BrowserStreamMessage> {
    return new Observable<BrowserStreamMessage>((subscriber): (() => void) => {
      const socket = new WebSocket(target.webSocketDebuggerUrl);
      const metadataSubscriptions = new Subscription();
      let started = false;
      let closed = false;
      let metadataTimer: ReturnType<typeof setInterval> | null = null;

      const sendCommand = (method: string, params: CdpJsonObject = {}): void => {
        const command: CdpCommandRequest = {
          id: this.nextCommandId(),
          method,
          params
        };
        socket.send(JSON.stringify(command));
      };

      const emitTargetStatus = (message: string): void => {
        const statusSubscription = this.cdpService.getPageTargets().subscribe({
          next: (targets: CdpTarget[]): void => {
            const activeTarget = targets.find((candidate: CdpTarget): boolean => candidate.id === target.id) ?? target;

            subscriber.next({
              type: 'status',
              state: 'connected',
              message,
              targetId: activeTarget.id,
              targetTitle: activeTarget.title,
              targetUrl: activeTarget.url,
              targets: this.toTargetSummaries(targets, activeTarget.id)
            });
          },
          error: (): void => {
            subscriber.next({
              type: 'status',
              state: 'connected',
              message,
              targetId: target.id,
              targetTitle: target.title,
              targetUrl: target.url,
              targets: this.toTargetSummaries([target], target.id)
            });
          }
        });

        metadataSubscriptions.add(statusSubscription);
      };

      const closeSocket = (): void => {
        if (closed) {
          return;
        }

        closed = true;
        metadataSubscriptions.unsubscribe();

        if (metadataTimer !== null) {
          clearInterval(metadataTimer);
          metadataTimer = null;
        }

        if (socket.readyState === WebSocket.OPEN) {
          if (started) {
            sendCommand('Page.stopScreencast');
          }

          socket.close();
        }
      };

      socket.addEventListener('open', (): void => {
        socket.send(
          JSON.stringify({
            id: this.nextCommandId(),
            method: 'Page.enable',
            params: {}
          } satisfies CdpCommandRequest)
        );
        this.correctRequestedViewport(target, sendCommand);
        sendCommand('Page.startScreencast', this.getStartParams());
        started = true;
        emitTargetStatus('Receiving Chrome screencast frames');
        metadataTimer = setInterval((): void => {
          emitTargetStatus('Receiving Chrome screencast frames');
        }, this.targetMetadataRefreshMs);
      });

      socket.addEventListener('message', (event: MessageEvent): void => {
        const message = this.safeParseSocketMessage(String(event.data));

        if (!message) {
          subscriber.error(new Error('Chrome screencast message was not valid JSON.'));
          closeSocket();
          return;
        }

        if (message.method === 'Page.frameNavigated' || message.method === 'Page.loadEventFired') {
          emitTargetStatus('Receiving Chrome screencast frames');
        }

        if (message.method !== 'Page.screencastFrame' || !message.params) {
          return;
        }

        const data = this.readString(message.params, 'data');
        const sessionId = this.readNumber(message.params, 'sessionId');

        if (!data || sessionId === null) {
          return;
        }

        const metadata = this.readMetadata(message.params);

        sendCommand('Page.screencastFrameAck', { sessionId });
        this.reapplyRequestedViewportWhenNeeded(target, metadata, sendCommand);
        subscriber.next({
          type: 'frame',
          format: this.options.format,
          dataUrl: `data:image/${this.options.format};base64,${data}`,
          metadata,
          receivedAt: new Date().toISOString()
        });
      });

      socket.addEventListener('error', (): void => {
        subscriber.error(new Error('Chrome screencast WebSocket failed.'));
        closeSocket();
      });

      socket.addEventListener('close', (): void => {
        if (!closed) {
          subscriber.next({
            type: 'status',
            state: 'disconnected',
            message: 'Chrome screencast connection closed'
          });
          subscriber.complete();
        }
      });

      return closeSocket;
    });
  }

  private safeParseSocketMessage(text: string): CdpSocketPayload | null {
    try {
      return JSON.parse(text) as CdpSocketPayload;
    } catch {
      return null;
    }
  }

  private getStartParams(): CdpJsonObject {
    return {
      format: this.options.format,
      quality: this.options.quality,
      everyNthFrame: this.options.everyNthFrame
    };
  }

  private resolveActiveTarget(targets: CdpTarget[]): CdpTarget {
    if (targets.length < 1) {
      throw new Error('No debuggable Chrome page target is available.');
    }

    const activeTargetId = this.cdpService.getActivePageTargetId();
    const activeTarget = activeTargetId
      ? targets.find((target: CdpTarget): boolean => target.id === activeTargetId)
      : undefined;

    return activeTarget ?? targets[0];
  }

  private toTargetSummaries(targets: CdpTarget[], activeTargetId: string): BrowserStreamTargetSummary[] {
    return targets.map(
      (target: CdpTarget): BrowserStreamTargetSummary => ({
        id: target.id,
        title: target.title,
        type: target.type,
        url: target.url,
        active: target.id === activeTargetId
      })
    );
  }

  private normalizeViewport(viewport: BrowserViewportDto): BrowserViewportSize {
    return {
      width: this.clampDimension(viewport.width, this.minimumViewport.width, this.maximumViewport.width),
      height: this.clampDimension(viewport.height, this.minimumViewport.height, this.maximumViewport.height)
    };
  }

  private getDeviceMetricsParams(size: BrowserViewportSize): CdpJsonObject {
    return {
      width: size.width,
      height: size.height,
      deviceScaleFactor: 1,
      mobile: false,
      screenWidth: size.width,
      screenHeight: size.height
    };
  }

  private ensureBrowserWindowForViewport(target: CdpTarget, size: BrowserViewportSize): Observable<CdpCommandResult> {
    return this.cdpService.sendCommand('Browser.getWindowForTarget', { targetId: target.id }).pipe(
      mergeMap((result: CdpCommandResult): Observable<CdpCommandResult> => {
        const windowId = this.readWindowId(result);

        if (windowId === null) {
          return of(this.createEmptyCommandResult());
        }

        return this.cdpService.sendCommand('Browser.setWindowBounds', {
          windowId,
          bounds: this.getWindowBoundsParams(size)
        });
      }),
      catchError((): Observable<CdpCommandResult> => of(this.createEmptyCommandResult()))
    );
  }

  private getWindowBoundsParams(size: BrowserViewportSize): CdpJsonObject {
    return {
      windowState: 'normal',
      width: size.width + this.browserWindowPadding.width,
      height: size.height + this.browserWindowPadding.height
    };
  }

  private getInputCommand(input: BrowserInputEventDto): CdpCommandRequestWithoutId {
    const kind: string = input.kind;

    if (kind === 'mouse') {
      return {
        method: 'Input.dispatchMouseEvent',
        params: this.getMouseInputParams(input)
      };
    }

    if (kind === 'keyboard') {
      return {
        method: 'Input.dispatchKeyEvent',
        params: this.getKeyboardInputParams(input)
      };
    }

    throw new BadRequestException('Unsupported browser input kind.');
  }

  private getMouseInputParams(input: BrowserInputEventDto): CdpJsonObject {
    if (!this.isMouseEventType(input.type)) {
      throw new BadRequestException('Unsupported mouse input event type.');
    }

    const x = this.getRequiredFiniteNumber(input.x, 'x');
    const y = this.getRequiredFiniteNumber(input.y, 'y');
    const params: CdpJsonObject = {
      type: input.type,
      x: Math.max(0, x),
      y: Math.max(0, y),
      button: this.normalizeMouseButton(input.button),
      buttons: this.clampInteger(input.buttons ?? 0, 0, 31),
      modifiers: this.clampInteger(input.modifiers ?? 0, 0, 15),
      clickCount: this.clampInteger(input.clickCount ?? 0, 0, 3)
    };

    if (input.type === 'mouseWheel') {
      return {
        ...params,
        deltaX: this.getOptionalFiniteNumber(input.deltaX, 0),
        deltaY: this.getOptionalFiniteNumber(input.deltaY, 0)
      };
    }

    return params;
  }

  private getKeyboardInputParams(input: BrowserInputEventDto): CdpJsonObject {
    if (!this.isKeyEventType(input.type)) {
      throw new BadRequestException('Unsupported keyboard input event type.');
    }

    return {
      type: input.type,
      key: input.key ?? '',
      code: input.code ?? '',
      text: input.type === 'keyDown' ? input.text ?? '' : '',
      unmodifiedText: input.type === 'keyDown' ? input.text ?? '' : '',
      windowsVirtualKeyCode: this.clampInteger(input.windowsVirtualKeyCode ?? 0, 0, 255),
      nativeVirtualKeyCode: this.clampInteger(input.windowsVirtualKeyCode ?? 0, 0, 255),
      modifiers: this.clampInteger(input.modifiers ?? 0, 0, 15)
    };
  }

  private isMouseEventType(value: BrowserInputMouseEventType | BrowserInputKeyEventType): value is BrowserInputMouseEventType {
    return value === 'mouseMoved' || value === 'mousePressed' || value === 'mouseReleased' || value === 'mouseWheel';
  }

  private isKeyEventType(value: BrowserInputMouseEventType | BrowserInputKeyEventType): value is BrowserInputKeyEventType {
    return value === 'keyDown' || value === 'keyUp';
  }

  private normalizeMouseButton(button: BrowserInputMouseButton | undefined): BrowserInputMouseButton {
    if (
      button === 'left' ||
      button === 'middle' ||
      button === 'right' ||
      button === 'back' ||
      button === 'forward' ||
      button === 'none'
    ) {
      return button;
    }

    return 'none';
  }

  private sendRequestedViewport(sendCommand: (method: string, params?: CdpJsonObject) => void): void {
    if (!this.requestedViewport) {
      return;
    }

    sendCommand('Emulation.setDeviceMetricsOverride', this.getDeviceMetricsParams(this.requestedViewport));
  }

  private correctRequestedViewport(target: CdpTarget, sendCommand: (method: string, params?: CdpJsonObject) => void): void {
    if (this.isViewportCorrectionPaused()) {
      return;
    }

    const requestedViewport = this.requestedViewport;

    if (!requestedViewport || !this.canCorrectViewportNow()) {
      this.sendRequestedViewport(sendCommand);
      return;
    }

    this.lastViewportCorrectionAt = Date.now();
    this.ensureBrowserWindowForViewport(target, requestedViewport).subscribe({
      next: (): void => {
        this.sendRequestedViewport(sendCommand);
      },
      error: (): void => {
        this.sendRequestedViewport(sendCommand);
      }
    });
  }

  private reapplyRequestedViewportWhenNeeded(
    target: CdpTarget,
    metadata: BrowserStreamFrameMetadata,
    sendCommand: (method: string, params?: CdpJsonObject) => void
  ): void {
    if (this.isViewportCorrectionPaused()) {
      return;
    }

    if (!this.requestedViewport || !metadata.deviceWidth || !metadata.deviceHeight) {
      return;
    }

    const widthDrift = Math.abs(Math.round(metadata.deviceWidth) - this.requestedViewport.width);
    const heightDrift = Math.abs(Math.round(metadata.deviceHeight) - this.requestedViewport.height);

    if (widthDrift > 1 || heightDrift > 1) {
      this.correctRequestedViewport(target, sendCommand);
    }
  }

  private canCorrectViewportNow(): boolean {
    return Date.now() - this.lastViewportCorrectionAt >= this.viewportCorrectionCooldownMs;
  }

  private isViewportCorrectionPaused(): boolean {
    return this.viewportCorrectionPauseCount > 0;
  }

  private clampDimension(value: number, minimum: number, maximum: number): number {
    if (!Number.isFinite(value)) {
      return minimum;
    }

    return Math.min(Math.max(Math.round(value), minimum), maximum);
  }

  private clampInteger(value: number, minimum: number, maximum: number): number {
    if (!Number.isFinite(value)) {
      return minimum;
    }

    return Math.min(Math.max(Math.round(value), minimum), maximum);
  }

  private getRequiredFiniteNumber(value: number | undefined, name: string): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      throw new BadRequestException(`Browser input "${name}" must be a finite number.`);
    }

    return value;
  }

  private getOptionalFiniteNumber(value: number | undefined, fallback: number): number {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      return fallback;
    }

    return value;
  }

  private readMetadata(params: CdpJsonObject): BrowserStreamFrameMetadata {
    const metadata = params['metadata'];

    if (!this.isCdpJsonObject(metadata)) {
      return {};
    }

    return {
      pageScaleFactor: this.readOptionalNumber(metadata, 'pageScaleFactor'),
      offsetTop: this.readOptionalNumber(metadata, 'offsetTop'),
      deviceWidth: this.readOptionalNumber(metadata, 'deviceWidth'),
      deviceHeight: this.readOptionalNumber(metadata, 'deviceHeight'),
      scrollOffsetX: this.readOptionalNumber(metadata, 'scrollOffsetX'),
      scrollOffsetY: this.readOptionalNumber(metadata, 'scrollOffsetY'),
      timestamp: this.readOptionalNumber(metadata, 'timestamp')
    };
  }

  private readString(source: CdpJsonObject, key: string): string | null {
    const value = source[key];
    return typeof value === 'string' ? value : null;
  }

  private readNumber(source: CdpJsonObject, key: string): number | null {
    const value = source[key];
    return typeof value === 'number' ? value : null;
  }

  private readOptionalNumber(source: CdpJsonObject, key: string): number | undefined {
    const value = this.readNumber(source, key);
    return value === null ? undefined : value;
  }

  private isCdpJsonObject(value: CdpJsonValue | undefined): value is CdpJsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private readWindowId(result: CdpCommandResult): number | null {
    if (!this.isCdpJsonObject(result.result)) {
      return null;
    }

    return this.readNumber(result.result, 'windowId');
  }

  private createEmptyCommandResult(): CdpCommandResult {
    return {
      id: 0,
      result: {}
    };
  }

  private nextCommandId(): number {
    this.commandId += 1;
    return this.commandId;
  }
}

interface CdpCommandRequestWithoutId {
  readonly method: string;
  readonly params: CdpJsonObject;
}
