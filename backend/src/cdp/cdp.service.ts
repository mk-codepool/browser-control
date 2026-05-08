import { Injectable } from '@nestjs/common';
import { BehaviorSubject, catchError, finalize, from, map, mergeMap, Observable, of } from 'rxjs';
import { CdpCommandPayload, CdpCommandRequest, CdpCommandResult } from './cdp-command.model';
import { CdpSocketCommand, CdpSocketMessage, CdpSocketMessagePayload } from './cdp-event.model';
import { CdpJsonObject, CdpJsonValue } from './cdp-json.model';
import { CdpStatus } from './cdp-status.model';
import { CdpTarget, CdpTargetPayload } from './cdp-target.model';
import { CdpVersion, CdpVersionPayload } from './cdp-version.model';

@Injectable()
export class CdpService {
  private commandId = 0;
  private readonly activePageTargetIdSubject = new BehaviorSubject<string | null>(null);
  readonly activePageTargetId$: Observable<string | null> = this.activePageTargetIdSubject.asObservable();
  private readonly host: string = process.env.CDP_HOST ?? '127.0.0.1';
  private readonly port: number = Number.parseInt(process.env.CDP_PORT ?? '9222', 10);
  private readonly connectTimeoutMs: number = Number.parseInt(process.env.CDP_CONNECT_TIMEOUT_MS ?? '1500', 10);
  private readonly commandTimeoutMs: number = Number.parseInt(process.env.CDP_COMMAND_TIMEOUT_MS ?? '30000', 10);
  private readonly versionUrl: string =
    process.env.CDP_VERSION_URL ?? `http://${this.host}:${String(this.port)}/json/version`;
  private readonly targetsUrl: string = process.env.CDP_TARGETS_URL ?? `http://${this.host}:${String(this.port)}/json/list`;

  getStatus(): Observable<CdpStatus> {
    return this.getVersion().pipe(
      map(
        (version: CdpVersion): CdpStatus => ({
          status: 'ok',
          endpoint: this.versionUrl,
          browser: version.browser,
          protocolVersion: version.protocolVersion,
          webSocketDebuggerUrl: version.webSocketDebuggerUrl
        })
      ),
      catchError(
        (error: Error): Observable<CdpStatus> =>
          of({
            status: 'down',
            endpoint: this.versionUrl,
            error: error.message
          })
      )
    );
  }

  getVersion(): Observable<CdpVersion> {
    return this.fetchText(this.versionUrl).pipe(map((text: string): CdpVersion => this.parseVersion(text)));
  }

  getPageTarget(): Observable<CdpTarget> {
    return this.getPageTargets().pipe(
      map((targets: CdpTarget[]): CdpTarget => {
        return this.resolveActivePageTarget(targets);
      })
    );
  }

  getPageTargets(): Observable<CdpTarget[]> {
    return this.fetchText(this.targetsUrl).pipe(map((text: string): CdpTarget[] => this.parsePageTargets(text)));
  }

  getActivePageTargetId(): string | null {
    return this.activePageTargetIdSubject.value;
  }

  activatePageTarget(targetId: string): Observable<CdpTarget> {
    const normalizedTargetId = targetId.trim();

    if (!normalizedTargetId) {
      throw new Error('Target id is required.');
    }

    return this.getPageTargets().pipe(
      mergeMap((targets: CdpTarget[]): Observable<CdpTarget> => {
        const target = targets.find((candidate: CdpTarget): boolean => candidate.id === normalizedTargetId);

        if (!target) {
          throw new Error(`Chrome page target "${normalizedTargetId}" was not found.`);
        }

        return this.sendCommand('Target.activateTarget', { targetId: target.id }).pipe(
          map((result: CdpCommandResult): CdpTarget => {
            this.throwIfCommandError(result, 'Target.activateTarget');
            this.activePageTargetIdSubject.next(target.id);
            return target;
          })
        );
      })
    );
  }

  createPageTarget(url: string): Observable<CdpTarget> {
    return this.sendCommand('Target.createTarget', { url }).pipe(
      mergeMap((result: CdpCommandResult): Observable<CdpTarget> => {
        this.throwIfCommandError(result, 'Target.createTarget');
        const targetId = this.readResultString(result, 'targetId');

        if (!targetId) {
          throw new Error('Target.createTarget response did not include a targetId.');
        }

        return this.activatePageTarget(targetId);
      })
    );
  }

  closePageTarget(targetId: string): Observable<CdpCommandResult> {
    const normalizedTargetId = targetId.trim();

    if (!normalizedTargetId) {
      throw new Error('Target id is required.');
    }

    return this.sendCommand('Target.closeTarget', { targetId: normalizedTargetId }).pipe(
      map((result: CdpCommandResult): CdpCommandResult => {
        this.throwIfCommandError(result, 'Target.closeTarget');

        if (this.activePageTargetIdSubject.value === normalizedTargetId) {
          this.activePageTargetIdSubject.next(null);
        }

        return result;
      })
    );
  }

  navigateActivePage(url: string): Observable<CdpTarget> {
    return this.getPageTarget().pipe(
      mergeMap((target: CdpTarget): Observable<CdpTarget> => {
        return this.sendCommand('Target.activateTarget', { targetId: target.id }).pipe(
          mergeMap((activationResult: CdpCommandResult): Observable<CdpTarget> => {
            this.throwIfCommandError(activationResult, 'Target.activateTarget');
            this.activePageTargetIdSubject.next(target.id);

            return this.sendCommandToTarget(target, 'Page.navigate', { url }).pipe(
              map((navigationResult: CdpCommandResult): CdpTarget => {
                this.throwIfCommandError(navigationResult, 'Page.navigate');

                return {
                  ...target,
                  url
                };
              })
            );
          })
        );
      })
    );
  }

  sendCommand(method: string, params: CdpJsonObject = {}): Observable<CdpCommandResult> {
    return this.getVersion().pipe(
      mergeMap((version: CdpVersion): Observable<CdpCommandResult> => {
        if (!version.webSocketDebuggerUrl) {
          throw new Error('CDP version response does not include a WebSocket debugger URL.');
        }

        return this.sendCommandToSocket(version.webSocketDebuggerUrl, method, params);
      })
    );
  }

  sendCommandToTarget(target: CdpTarget, method: string, params: CdpJsonObject = {}): Observable<CdpCommandResult> {
    return this.sendCommandToSocket(target.webSocketDebuggerUrl, method, params);
  }

  observeTargetEvents(target: CdpTarget, initialCommands: CdpSocketCommand[]): Observable<CdpSocketMessage> {
    return new Observable<CdpSocketMessage>((subscriber): (() => void) => {
      const socket = new WebSocket(target.webSocketDebuggerUrl);
      let closed = false;

      const sendCommand = (command: CdpSocketCommand): void => {
        const request: CdpCommandRequest = {
          id: this.nextCommandId(),
          method: command.method,
          params: command.params ?? {}
        };
        socket.send(JSON.stringify(request));
      };

      const closeSocket = (): void => {
        if (closed) {
          return;
        }

        closed = true;

        if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) {
          socket.close();
        }
      };

      socket.addEventListener('open', (): void => {
        initialCommands.forEach((command: CdpSocketCommand): void => {
          sendCommand(command);
        });
      });

      socket.addEventListener('message', (event: MessageEvent): void => {
        try {
          subscriber.next(this.parseSocketMessage(String(event.data)));
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Unknown CDP socket parse error';
          subscriber.error(new Error(message, { cause: error }));
          closeSocket();
        }
      });

      socket.addEventListener('error', (): void => {
        subscriber.error(new Error(`CDP WebSocket observer for target "${target.id}" failed.`));
        closeSocket();
      });

      socket.addEventListener('close', (): void => {
        if (!closed) {
          subscriber.complete();
        }
      });

      return closeSocket;
    });
  }

  private fetchText(url: string): Observable<string> {
    const controller = new AbortController();
    const timeout = setTimeout((): void => {
      controller.abort();
    }, this.connectTimeoutMs);

    return from(fetch(url, { signal: controller.signal })).pipe(
      mergeMap((response: Response): Observable<string> => {
        if (!response.ok) {
          throw new Error(`CDP endpoint returned HTTP ${String(response.status)}.`);
        }

        return from(response.text());
      }),
      finalize((): void => {
        clearTimeout(timeout);
      })
    );
  }

  private parseVersion(text: string): CdpVersion {
    let payload: CdpVersionPayload;

    try {
      payload = JSON.parse(text) as CdpVersionPayload;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown parse error';
      throw new Error(`CDP version response is not valid JSON: ${message}`, { cause: error });
    }

    return {
      browser: payload.Browser ?? '',
      protocolVersion: payload['Protocol-Version'] ?? '',
      webSocketDebuggerUrl: payload.webSocketDebuggerUrl ?? ''
    };
  }

  private parsePageTargets(text: string): CdpTarget[] {
    let payload: CdpTargetPayload[];

    try {
      payload = JSON.parse(text) as CdpTargetPayload[];
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown parse error';
      throw new Error(`CDP target list response is not valid JSON: ${message}`, { cause: error });
    }

    if (!Array.isArray(payload)) {
      throw new Error('CDP target list response is not an array.');
    }

    return payload
      .filter(
        (item: CdpTargetPayload): item is CdpTargetPayload & { readonly webSocketDebuggerUrl: string } =>
          item.type === 'page' && typeof item.webSocketDebuggerUrl === 'string'
      )
      .map(
        (target: CdpTargetPayload & { readonly webSocketDebuggerUrl: string }): CdpTarget => ({
          id: target.id ?? '',
          title: target.title ?? '',
          type: target.type ?? '',
          url: target.url ?? '',
          webSocketDebuggerUrl: target.webSocketDebuggerUrl
        })
      );
  }

  private sendCommandToSocket(
    webSocketDebuggerUrl: string,
    method: string,
    params: CdpJsonObject
  ): Observable<CdpCommandResult> {
    return new Observable<CdpCommandResult>((subscriber): (() => void) => {
      const socket = new WebSocket(webSocketDebuggerUrl);
      const id = this.nextCommandId();
      const timeout = setTimeout((): void => {
        subscriber.error(new Error(`CDP command "${method}" timed out after ${String(this.commandTimeoutMs)}ms.`));
        socket.close();
      }, this.commandTimeoutMs);

      const closeSocket = (): void => {
        clearTimeout(timeout);

        if (socket.readyState === WebSocket.CONNECTING || socket.readyState === WebSocket.OPEN) {
          socket.close();
        }
      };

      socket.addEventListener('open', (): void => {
        const command: CdpCommandRequest = { id, method, params };
        socket.send(JSON.stringify(command));
      });

      socket.addEventListener('message', (event: MessageEvent): void => {
        const result = this.parseCommandMessage(String(event.data));

        if (result.id !== id) {
          return;
        }

        subscriber.next(result);
        subscriber.complete();
        closeSocket();
      });

      socket.addEventListener('error', (): void => {
        subscriber.error(new Error(`CDP WebSocket command "${method}" failed.`));
        closeSocket();
      });

      socket.addEventListener('close', (): void => {
        clearTimeout(timeout);
      });

      return closeSocket;
    });
  }

  private parseCommandMessage(text: string): CdpCommandResult {
    let payload: CdpCommandPayload;

    try {
      payload = JSON.parse(text) as CdpCommandPayload;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown parse error';
      throw new Error(`CDP command response is not valid JSON: ${message}`, { cause: error });
    }

    if (typeof payload.id !== 'number') {
      throw new Error('CDP command response does not include a numeric id.');
    }

    return {
      id: payload.id,
      result: payload.result,
      error: payload.error
    };
  }

  private parseSocketMessage(text: string): CdpSocketMessage {
    let payload: CdpSocketMessagePayload;

    try {
      payload = JSON.parse(text) as CdpSocketMessagePayload;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown parse error';
      throw new Error(`CDP socket message is not valid JSON: ${message}`, { cause: error });
    }

    return {
      id: typeof payload.id === 'number' ? payload.id : undefined,
      method: typeof payload.method === 'string' ? payload.method : undefined,
      params: this.isCdpJsonObject(payload.params) ? payload.params : undefined,
      result: payload.result,
      error: payload.error
    };
  }

  private resolveActivePageTarget(targets: CdpTarget[]): CdpTarget {
    if (targets.length < 1) {
      throw new Error('No debuggable Chrome page target is available.');
    }

    const activeTargetId = this.activePageTargetIdSubject.value;
    const activeTarget = activeTargetId
      ? targets.find((target: CdpTarget): boolean => target.id === activeTargetId)
      : undefined;

    if (activeTarget) {
      return activeTarget;
    }

    return targets[0];
  }

  private throwIfCommandError(result: CdpCommandResult, method: string): void {
    if (!result.error) {
      return;
    }

    throw new Error(`CDP command "${method}" failed: ${result.error.message}`);
  }

  private readResultString(result: CdpCommandResult, key: string): string | undefined {
    if (!this.isCdpJsonObject(result.result)) {
      return undefined;
    }

    const value = result.result[key];
    return typeof value === 'string' ? value : undefined;
  }

  private isCdpJsonObject(value: CdpJsonValue | undefined): value is CdpJsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private nextCommandId(): number {
    this.commandId += 1;
    return this.commandId;
  }

}
