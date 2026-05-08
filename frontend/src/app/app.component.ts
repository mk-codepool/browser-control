import { AsyncPipe } from '@angular/common';
import { AfterViewInit, Component, ElementRef, OnDestroy, ViewChild } from '@angular/core';
import {
  BehaviorSubject,
  catchError,
  concatMap,
  debounceTime,
  distinctUntilChanged,
  EMPTY,
  finalize,
  map,
  Observable,
  Observer,
  retry,
  Subject,
  Subscription,
  switchMap,
  tap
} from 'rxjs';
import { BackendStatus } from './app.model';
import { AppService } from './app.service';
import {
  BrowserControlInputEvent,
  BrowserControlMouseButton,
  BrowserRenderedFrameRect,
  BrowserStreamFrameMetadata,
  BrowserStreamState,
  BrowserStreamTarget,
  BrowserViewportSize
} from './browser-stream.model';
import { WebwiseAgentComponent } from './webwise-agent/webwise-agent.component';
import {
  WebwisePageAnalysis,
  WebwiseAgentToolCall,
  WebwisePageElement
} from './webwise-agent/webwise-agent.model';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [AsyncPipe, WebwiseAgentComponent],
  providers: [AppService],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss'
})
export class AppComponent implements AfterViewInit, OnDestroy {
  @ViewChild('browserView')
  private readonly browserView?: ElementRef<HTMLElement>;

  readonly status$: Observable<BackendStatus>;
  readonly browserStream$: Observable<BrowserStreamState>;
  private readonly viewportResize$ = new Subject<DOMRectReadOnly>();
  private readonly browserInput$ = new Subject<BrowserControlInputEvent>();
  private readonly agentCursorAnimation$ = new Subject<AgentCursorAnimation>();
  private readonly pageAnalysisRequest$ = new Subject<void>();
  private readonly agentCursorSubject = new BehaviorSubject<AgentCursorState>({
    visible: false,
    clicking: false,
    x: 0,
    y: 0
  });
  private readonly pageAnalysisSubject = new BehaviorSubject<WebwisePageAnalysis | null>(null);
  private readonly pageAnalysisLoadingSubject = new BehaviorSubject<boolean>(false);
  private readonly pageAnalysisErrorSubject = new BehaviorSubject<string | null>(null);
  private readonly pageAnalysisModalOpenSubject = new BehaviorSubject<boolean>(false);
  private readonly viewportSubscription = this.viewportResize$
    .pipe(
      debounceTime(180),
      map((rect: DOMRectReadOnly): BrowserViewportSize => ({
        width: rect.width,
        height: rect.height
      })),
      map((size: BrowserViewportSize): BrowserViewportSize => ({
        width: Math.max(1, Math.round(size.width)),
        height: Math.max(1, Math.round(size.height))
      })),
      distinctUntilChanged(
        (previous: BrowserViewportSize, current: BrowserViewportSize): boolean =>
          previous.width === current.width && previous.height === current.height
      ),
      switchMap((size: BrowserViewportSize): Observable<BrowserViewportSize> => {
        return this.appService.resizeBrowserViewport(size).pipe(
          retry({ delay: 1000 }),
          catchError((): Observable<never> => EMPTY)
        );
      })
    )
    .subscribe();
  private readonly browserInputSubscription: Subscription = this.browserInput$
    .pipe(
      concatMap((input: BrowserControlInputEvent) => {
        return this.appService.dispatchBrowserInput(input).pipe(catchError((): Observable<never> => EMPTY));
      })
    )
    .subscribe();
  private readonly agentCursorSubscription: Subscription = this.agentCursorAnimation$
    .pipe(concatMap((animation: AgentCursorAnimation): Observable<void> => this.runAgentCursorAnimation(animation)))
    .subscribe();
  private readonly pageAnalysisSubscription: Subscription = this.pageAnalysisRequest$
    .pipe(
      concatMap((): Observable<WebwisePageAnalysis> => {
        this.pageAnalysisLoadingSubject.next(true);
        this.pageAnalysisErrorSubject.next(null);

        return this.appService.analyzeCurrentPage().pipe(
          tap((analysis: WebwisePageAnalysis): void => {
            this.pageAnalysisSubject.next(analysis);
          }),
          catchError((): Observable<never> => {
            this.pageAnalysisErrorSubject.next('Analyzer jest niedostepny.');
            return EMPTY;
          }),
          finalize((): void => {
            this.pageAnalysisLoadingSubject.next(false);
          })
        );
      })
    )
    .subscribe();
  private resizeObserver: ResizeObserver | null = null;
  private latestFrameMetadata: BrowserStreamFrameMetadata | null = null;
  readonly pageAnalysis$: Observable<WebwisePageAnalysis | null> = this.pageAnalysisSubject.asObservable();
  readonly agentCursor$: Observable<AgentCursorState> = this.agentCursorSubject.asObservable();
  readonly pageAnalysisLoading$: Observable<boolean> = this.pageAnalysisLoadingSubject.asObservable();
  readonly pageAnalysisError$: Observable<string | null> = this.pageAnalysisErrorSubject.asObservable();
  readonly pageAnalysisModalOpen$: Observable<boolean> = this.pageAnalysisModalOpenSubject.asObservable();

  constructor(private readonly appService: AppService) {
    this.status$ = this.appService.backendStatus$;
    this.browserStream$ = this.appService.browserStream$.pipe(
      tap((state: BrowserStreamState): void => {
        this.latestFrameMetadata = state.frame?.metadata ?? null;
      })
    );
  }

  ngAfterViewInit(): void {
    if (!this.browserView) {
      return;
    }

    this.resizeObserver = new ResizeObserver((entries: ResizeObserverEntry[]): void => {
      const entry = entries[0];

      if (entry) {
        this.viewportResize$.next(entry.contentRect);
      }
    });
    this.resizeObserver.observe(this.browserView.nativeElement);
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
    this.viewportSubscription.unsubscribe();
    this.browserInputSubscription.unsubscribe();
    this.agentCursorSubscription.unsubscribe();
    this.pageAnalysisSubscription.unsubscribe();
  }

  onPointerDown(event: PointerEvent): void {
    this.handlePointerEvent(event, 'mousePressed');
  }

  onPointerUp(event: PointerEvent): void {
    this.handlePointerEvent(event, 'mouseReleased');
  }

  onPointerMove(event: PointerEvent): void {
    if (event.buttons === 0) {
      return;
    }

    this.handlePointerEvent(event, 'mouseMoved');
  }

  onWheel(event: WheelEvent): void {
    const coordinates = this.getBrowserCoordinates(event);

    if (!coordinates) {
      return;
    }

    event.preventDefault();
    this.browserInput$.next({
      kind: 'mouse',
      type: 'mouseWheel',
      x: coordinates.x,
      y: coordinates.y,
      button: 'none',
      buttons: 0,
      deltaX: event.deltaX,
      deltaY: event.deltaY,
      modifiers: this.getModifiers(event)
    });
  }

  onKeyDown(event: KeyboardEvent): void {
    this.handleKeyboardEvent(event, 'keyDown');
  }

  onKeyUp(event: KeyboardEvent): void {
    this.handleKeyboardEvent(event, 'keyUp');
  }

  getSystemTone(stream: BrowserStreamState, status: BackendStatus): 'ready' | 'warning' | 'error' {
    if (stream.connection === 'error' || status.state === 'offline' || status.health?.status === 'degraded') {
      return 'error';
    }

    if (stream.connection === 'connected' && status.state === 'online' && status.health?.status === 'ok') {
      return 'ready';
    }

    return 'warning';
  }

  getSystemLabel(stream: BrowserStreamState, status: BackendStatus): string {
    const tone = this.getSystemTone(stream, status);

    if (tone === 'ready') {
      return 'Ready';
    }

    if (tone === 'error') {
      return 'Needs attention';
    }

    return 'Starting';
  }

  getSystemTooltip(stream: BrowserStreamState, status: BackendStatus): string {
    const service = status.health?.service ?? 'backend';
    const apiStatus = status.health?.status ?? status.state;
    const chromeStatus = status.health?.chrome.status ?? stream.connection;

    return `${service}: ${apiStatus}. Chrome: ${chromeStatus}. Stream: ${stream.connection}.`;
  }

  getTargetTooltip(stream: BrowserStreamState): string {
    return stream.targetTitle ? `Current target: ${stream.targetTitle}` : 'Waiting for a browser target';
  }

  getSiteLabel(stream: BrowserStreamState): string {
    if (!stream.targetUrl) {
      return 'Waiting';
    }

    try {
      return new URL(stream.targetUrl).host;
    } catch {
      return 'Current page';
    }
  }

  getSiteTooltip(stream: BrowserStreamState): string {
    const site = this.getSiteLabel(stream);

    return site === 'Waiting' ? 'Waiting for navigation data' : `Current site: ${site}`;
  }

  getFrameLabel(stream: BrowserStreamState): string {
    const width = stream.frame?.metadata.deviceWidth;
    const height = stream.frame?.metadata.deviceHeight;

    if (!width || !height) {
      return stream.frame ? 'Receiving' : 'Waiting';
    }

    return `${Math.round(width)} x ${Math.round(height)}`;
  }

  getFrameTooltip(stream: BrowserStreamState): string {
    if (!stream.frame) {
      return 'Waiting for the first screencast frame';
    }

    return `Last frame: ${stream.frame.receivedAt}`;
  }

  openPageAnalysis(): void {
    if (this.pageAnalysisLoadingSubject.value) {
      return;
    }

    this.pageAnalysisSubject.next(null);
    this.pageAnalysisErrorSubject.next(null);
    this.pageAnalysisModalOpenSubject.next(true);
    this.pageAnalysisRequest$.next();
  }

  closePageAnalysis(): void {
    this.pageAnalysisModalOpenSubject.next(false);
    this.pageAnalysisSubject.next(null);
    this.pageAnalysisErrorSubject.next(null);
  }

  onPageAnalysisKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape') {
      return;
    }

    event.preventDefault();
    this.closePageAnalysis();
  }

  trackTextLine(index: number): number {
    return index;
  }

  trackPageElement(index: number, element: WebwisePageElement): string {
    return `${String(index)}:${String(element.index)}:${element.key}`;
  }

  onAgentToolCallsCompleted(toolCalls: WebwiseAgentToolCall[]): void {
    toolCalls
      .map((toolCall: WebwiseAgentToolCall): AgentCursorAnimation | null => this.toAgentCursorAnimation(toolCall))
      .filter((animation: AgentCursorAnimation | null): animation is AgentCursorAnimation => animation !== null)
      .forEach((animation: AgentCursorAnimation): void => {
        this.agentCursorAnimation$.next(animation);
      });
  }

  trackBrowserTab(index: number, target: BrowserStreamTarget): string {
    return `${String(index)}:${target.id}`;
  }

  getBrowserTabTitle(target: BrowserStreamTarget): string {
    const title = target.title.trim();

    if (title) {
      return title;
    }

    return this.getBrowserLocationHost(target.url) || 'New tab';
  }

  getBrowserTabSubtitle(target: BrowserStreamTarget): string {
    return this.getBrowserLocationHost(target.url) || 'about:blank';
  }

  getBrowserTabTooltip(target: BrowserStreamTarget): string {
    const title = this.getBrowserTabTitle(target);
    const url = target.url.trim() || 'about:blank';

    return `${title} - ${url}`;
  }

  getAddressLabel(stream: BrowserStreamState): string {
    return stream.targetUrl?.trim() || 'about:blank';
  }

  getAddressTooltip(stream: BrowserStreamState): string {
    const title = stream.targetTitle?.trim() || 'Untitled tab';
    const url = this.getAddressLabel(stream);

    return `${title} - ${url}`;
  }

  getPageElementScreenshotDataUrl(element: WebwisePageElement): string | undefined {
    const imageBase64 = element.screenshotImageBase64?.trim();

    return imageBase64 ? `data:image/png;base64,${imageBase64}` : undefined;
  }

  formatAnalysisJson(analysis: WebwisePageAnalysis): string {
    const redactedAnalysis: WebwisePageAnalysisForJson = {
      ...analysis,
      elements: analysis.elements.map(
        (element: WebwisePageElement): WebwisePageElementForJson => ({
          ...element,
          screenshotImageBase64: element.screenshotImageBase64
            ? `[base64 png ${String(element.screenshotImageBase64.length)} chars]`
            : undefined
        })
      )
    };

    return JSON.stringify(redactedAnalysis, null, 2);
  }

  private handlePointerEvent(event: PointerEvent, type: 'mouseMoved' | 'mousePressed' | 'mouseReleased'): void {
    const coordinates = this.getBrowserCoordinates(event);

    if (!coordinates) {
      return;
    }

    event.preventDefault();

    if (type === 'mousePressed' && this.browserView) {
      this.browserView.nativeElement.focus();
      this.browserView.nativeElement.setPointerCapture(event.pointerId);
    }

    if (type === 'mouseReleased' && this.browserView?.nativeElement.hasPointerCapture(event.pointerId)) {
      this.browserView.nativeElement.releasePointerCapture(event.pointerId);
    }

    this.browserInput$.next({
      kind: 'mouse',
      type,
      x: coordinates.x,
      y: coordinates.y,
      button: this.getMouseButton(event),
      buttons: event.buttons,
      clickCount: type === 'mouseMoved' ? 0 : event.detail || 1,
      modifiers: this.getModifiers(event)
    });
  }

  private handleKeyboardEvent(event: KeyboardEvent, type: 'keyDown' | 'keyUp'): void {
    event.preventDefault();
    this.browserInput$.next({
      kind: 'keyboard',
      type,
      key: event.key,
      code: event.code,
      text: this.getKeyboardText(event, type),
      windowsVirtualKeyCode: event.keyCode,
      modifiers: this.getModifiers(event)
    });
  }

  private getBrowserCoordinates(event: MouseEvent): BrowserViewportCoordinate | null {
    const renderedFrame = this.getRenderedFrameRect();

    if (!renderedFrame) {
      return null;
    }

    const localX = event.clientX - renderedFrame.left;
    const localY = event.clientY - renderedFrame.top;

    if (localX < 0 || localY < 0 || localX > renderedFrame.width || localY > renderedFrame.height) {
      return null;
    }

    return {
      x: (localX / renderedFrame.width) * renderedFrame.frameWidth,
      y: (localY / renderedFrame.height) * renderedFrame.frameHeight
    };
  }

  private getRenderedFrameRect(): BrowserRenderedFrameRect | null {
    if (!this.browserView || !this.latestFrameMetadata?.deviceWidth || !this.latestFrameMetadata.deviceHeight) {
      return null;
    }

    const viewRect = this.browserView.nativeElement.getBoundingClientRect();
    const frameWidth = this.latestFrameMetadata.deviceWidth;
    const frameHeight = this.latestFrameMetadata.deviceHeight;
    const frameAspect = frameWidth / frameHeight;
    const viewAspect = viewRect.width / viewRect.height;

    if (viewAspect > frameAspect) {
      const height = viewRect.height;
      const width = height * frameAspect;

      return {
        left: viewRect.left + (viewRect.width - width) / 2,
        top: viewRect.top,
        width,
        height,
        frameWidth,
        frameHeight
      };
    }

    const width = viewRect.width;
    const height = width / frameAspect;

    return {
      left: viewRect.left,
      top: viewRect.top + (viewRect.height - height) / 2,
      width,
      height,
      frameWidth,
      frameHeight
    };
  }

  private getMouseButton(event: PointerEvent): BrowserControlMouseButton {
    if (event.button === 0) {
      return 'left';
    }

    if (event.button === 1) {
      return 'middle';
    }

    if (event.button === 2) {
      return 'right';
    }

    if (event.button === 3) {
      return 'back';
    }

    if (event.button === 4) {
      return 'forward';
    }

    return 'none';
  }

  private getKeyboardText(event: KeyboardEvent, type: 'keyDown' | 'keyUp'): string {
    if (type === 'keyUp' || event.ctrlKey || event.metaKey || event.altKey || event.key.length !== 1) {
      return '';
    }

    return event.key;
  }

  private getModifiers(event: MouseEvent | KeyboardEvent): number {
    return (event.altKey ? 1 : 0) + (event.ctrlKey ? 2 : 0) + (event.metaKey ? 4 : 0) + (event.shiftKey ? 8 : 0);
  }

  private toAgentCursorAnimation(toolCall: WebwiseAgentToolCall): AgentCursorAnimation | null {
    if (toolCall.status !== 'completed' || !toolCall.input) {
      return null;
    }

    if (
      toolCall.name !== 'click_browser_mouse' &&
      toolCall.name !== 'move_browser_mouse' &&
      toolCall.name !== 'scroll_browser'
    ) {
      return null;
    }

    const coordinates = this.getToolInputCoordinates(toolCall.input);

    if (!coordinates) {
      return null;
    }

    return {
      type: this.getAgentCursorAnimationType(toolCall.name),
      x: coordinates.x,
      y: coordinates.y
    };
  }

  private getAgentCursorAnimationType(toolCallName: string): AgentCursorAnimation['type'] {
    if (toolCallName === 'click_browser_mouse') {
      return 'click';
    }

    if (toolCallName === 'scroll_browser') {
      return 'scroll';
    }

    return 'move';
  }

  private getToolInputCoordinates(input: string): BrowserViewportCoordinate | null {
    const match = /x=(-?\d+(?:\.\d+)?), y=(-?\d+(?:\.\d+)?)/.exec(input);

    if (!match) {
      return null;
    }

    return {
      x: Number.parseFloat(match[1] ?? '0'),
      y: Number.parseFloat(match[2] ?? '0')
    };
  }

  private runAgentCursorAnimation(animation: AgentCursorAnimation): Observable<void> {
    return new Observable((observer: Observer<void>): (() => void) => {
      const target = this.toBrowserViewPoint(animation);

      if (!target) {
        observer.next();
        observer.complete();
        return (): void => {};
      }

      const start = this.agentCursorSubject.value.visible
        ? this.agentCursorSubject.value
        : this.getDefaultAgentCursorStart();
      const timers: number[] = [];

      this.agentCursorSubject.next({
        visible: true,
        clicking: false,
        x: start.x,
        y: start.y
      });

      timers.push(
        window.setTimeout((): void => {
          this.agentCursorSubject.next({
            visible: true,
            clicking: false,
            x: target.x,
            y: target.y
          });
        }, 16)
      );

      if (animation.type === 'click') {
        timers.push(
          window.setTimeout((): void => {
            this.agentCursorSubject.next({
              visible: true,
              clicking: true,
              x: target.x,
              y: target.y
            });
          }, 390)
        );
        timers.push(
          window.setTimeout((): void => {
            this.agentCursorSubject.next({
              visible: true,
              clicking: false,
              x: target.x,
              y: target.y
            });
            observer.next();
            observer.complete();
          }, 660)
        );
      } else if (animation.type === 'scroll') {
        timers.push(
          window.setTimeout((): void => {
            this.agentCursorSubject.next({
              visible: true,
              clicking: true,
              x: target.x,
              y: target.y
            });
          }, 390)
        );
        timers.push(
          window.setTimeout((): void => {
            this.agentCursorSubject.next({
              visible: true,
              clicking: false,
              x: target.x,
              y: target.y
            });
            observer.next();
            observer.complete();
          }, 620)
        );
      } else {
        timers.push(
          window.setTimeout((): void => {
            observer.next();
            observer.complete();
          }, 430)
        );
      }

      return (): void => {
        timers.forEach((timer: number): void => window.clearTimeout(timer));
      };
    });
  }

  private toBrowserViewPoint(coordinates: BrowserViewportCoordinate): BrowserViewportCoordinate | null {
    const renderedFrame = this.getRenderedFrameRect();

    if (!renderedFrame || !this.browserView) {
      return null;
    }

    const viewRect = this.browserView.nativeElement.getBoundingClientRect();

    return {
      x: renderedFrame.left - viewRect.left + (coordinates.x / renderedFrame.frameWidth) * renderedFrame.width,
      y: renderedFrame.top - viewRect.top + (coordinates.y / renderedFrame.frameHeight) * renderedFrame.height
    };
  }

  private getDefaultAgentCursorStart(): AgentCursorState {
    const renderedFrame = this.getRenderedFrameRect();

    if (!renderedFrame || !this.browserView) {
      return {
        visible: true,
        clicking: false,
        x: 0,
        y: 0
      };
    }

    const viewRect = this.browserView.nativeElement.getBoundingClientRect();

    return {
      visible: true,
      clicking: false,
      x: renderedFrame.left - viewRect.left + renderedFrame.width / 2,
      y: renderedFrame.top - viewRect.top + renderedFrame.height / 2
    };
  }

  private getBrowserLocationHost(url: string): string {
    const trimmedUrl = url.trim();

    if (!trimmedUrl) {
      return '';
    }

    try {
      const parsedUrl = new URL(trimmedUrl);
      return parsedUrl.host || parsedUrl.protocol.replace(':', '');
    } catch {
      return trimmedUrl;
    }
  }
}

interface BrowserViewportCoordinate {
  readonly x: number;
  readonly y: number;
}

interface AgentCursorAnimation extends BrowserViewportCoordinate {
  readonly type: 'move' | 'click' | 'scroll';
}

interface AgentCursorState extends BrowserViewportCoordinate {
  readonly visible: boolean;
  readonly clicking: boolean;
}

interface WebwisePageAnalysisForJson extends Omit<WebwisePageAnalysis, 'elements'> {
  readonly elements: WebwisePageElementForJson[];
}

interface WebwisePageElementForJson extends Omit<WebwisePageElement, 'screenshotImageBase64'> {
  readonly screenshotImageBase64?: string;
}
