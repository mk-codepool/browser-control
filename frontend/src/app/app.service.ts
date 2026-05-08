import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { catchError, defer, map, Observable, of, scan, shareReplay, startWith, switchMap, timer } from 'rxjs';
import { HealthResponseDto } from './api/models/health-response-dto.model';
import { BackendStatus } from './app.model';
import {
  BrowserControlInputEvent,
  BrowserInputResult,
  BrowserStreamMessage,
  BrowserStreamState,
  BrowserViewportSize
} from './browser-stream.model';
import { WebwisePageAnalysis } from './webwise-agent/webwise-agent.model';

@Injectable()
export class AppService {
  private readonly initialBrowserStreamState: BrowserStreamState = {
    connection: 'connecting',
    message: 'Connecting to browser stream',
    frame: null,
    targetId: null,
    targetTitle: null,
    targetUrl: null,
    targets: []
  };

  readonly backendStatus$: Observable<BackendStatus> = timer(0, 5000).pipe(
    switchMap((): Observable<BackendStatus> => {
      const checkedAt: string = new Date().toISOString();
      const checkingStatus: BackendStatus = {
        state: 'checking',
        checkedAt,
        summary: 'Checking backend health endpoint',
        health: null
      };
      const offlineStatus: BackendStatus = {
        state: 'offline',
        checkedAt,
        summary: 'Backend health endpoint is not reachable',
        health: null
      };

      return this.httpClient.get<HealthResponseDto>('/api/health').pipe(
        map((health: HealthResponseDto): BackendStatus => ({
          state: 'online',
          checkedAt,
          summary: `${health.service} responded with ${health.status}`,
          health
        })),
        startWith(checkingStatus),
        catchError((): Observable<BackendStatus> => of(offlineStatus))
      );
    }),
    shareReplay({ bufferSize: 1, refCount: true })
  );

  readonly browserStream$: Observable<BrowserStreamState> = defer((): Observable<BrowserStreamState> => {
    return this.createBrowserStream().pipe(
      scan<BrowserStreamMessage, BrowserStreamState>(this.reduceBrowserStreamState, this.initialBrowserStreamState),
      startWith(this.initialBrowserStreamState),
      catchError((error: Error): Observable<BrowserStreamState> => {
        return of({
          ...this.initialBrowserStreamState,
          connection: 'error',
          message: error.message
        });
      })
    );
  }).pipe(
    shareReplay({ bufferSize: 1, refCount: true })
  );

  constructor(private readonly httpClient: HttpClient) {}

  resizeBrowserViewport(viewport: BrowserViewportSize): Observable<BrowserViewportSize> {
    return this.httpClient.post<BrowserViewportSize>('/api/browser-stream/viewport', viewport);
  }

  dispatchBrowserInput(input: BrowserControlInputEvent): Observable<BrowserInputResult> {
    return this.httpClient.post<BrowserInputResult>('/api/browser-stream/input', input);
  }

  analyzeCurrentPage(): Observable<WebwisePageAnalysis> {
    return this.httpClient.post<WebwisePageAnalysis>('/api/webwise-agent/page-analysis', {});
  }

  private readonly reduceBrowserStreamState = (
    state: BrowserStreamState,
    message: BrowserStreamMessage
  ): BrowserStreamState => {
    if (message.type === 'frame') {
      return {
        ...state,
        connection: 'connected',
        message: 'Receiving Chrome screencast frames',
        frame: message
      };
    }

    if (message.type === 'error') {
      return {
        ...state,
        connection: 'error',
        message: message.message
      };
    }

    return {
      ...state,
      connection: message.state,
      message: message.message,
      targetId: message.targetId ?? state.targetId,
      targetTitle: message.targetTitle ?? state.targetTitle,
      targetUrl: message.targetUrl ?? state.targetUrl,
      targets: message.targets ?? state.targets
    };
  };

  private createBrowserStream(): Observable<BrowserStreamMessage> {
    return new Observable<BrowserStreamMessage>((subscriber): (() => void) => {
      const socket = new WebSocket(this.getBrowserStreamUrl());
      let terminalError = false;

      socket.addEventListener('open', (): void => {
        subscriber.next({
          type: 'status',
          state: 'connected',
          message: 'Browser stream socket connected'
        });
      });

      socket.addEventListener('message', (event: MessageEvent): void => {
        const message = this.parseBrowserStreamMessage(String(event.data));

        if (!message) {
          terminalError = true;
          subscriber.next({
            type: 'error',
            message: 'Browser stream message was not valid JSON'
          });
          socket.close();
          return;
        }

        if (message.type === 'error') {
          terminalError = true;
        }

        subscriber.next(message);
      });

      socket.addEventListener('error', (): void => {
        terminalError = true;
        subscriber.next({
          type: 'error',
          message: 'Browser stream socket failed'
        });
      });

      socket.addEventListener('close', (): void => {
        if (!terminalError) {
          subscriber.next({
            type: 'status',
            state: 'disconnected',
            message: 'Browser stream socket closed'
          });
        }

        subscriber.complete();
      });

      return (): void => {
        if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) {
          socket.close();
        }
      };
    });
  }

  private getBrowserStreamUrl(): string {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/api/browser-stream/ws`;
  }

  private parseBrowserStreamMessage(text: string): BrowserStreamMessage | null {
    try {
      return JSON.parse(text) as BrowserStreamMessage;
    } catch {
      return null;
    }
  }
}
