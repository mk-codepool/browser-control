import { Injectable, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { catchError, EMPTY, map, Observable, of, Subscription, switchMap, timer } from 'rxjs';
import { CdpSocketCommand, CdpSocketMessage } from '../cdp/cdp-event.model';
import { CdpTarget } from '../cdp/cdp-target.model';
import { CdpService } from '../cdp/cdp.service';
import { WebwisePageAnalyzerService } from './webwise-page-analyzer.service';

@Injectable()
export class WebwisePageMemoryWatcherService implements OnModuleInit, OnApplicationShutdown {
  private readonly targetPollMs = Number.parseInt(process.env.WEBWISE_PAGE_TARGET_POLL_MS ?? '3000', 10);
  private readonly initialCommands: CdpSocketCommand[] = [
    { method: 'Page.enable' },
    { method: 'DOM.enable' },
    { method: 'Runtime.enable' },
    { method: 'Accessibility.enable' }
  ];
  private readonly pageChangeEvents = new Set<string>([
    'Page.frameNavigated',
    'Page.navigatedWithinDocument',
    'Page.loadEventFired',
    'Page.domContentEventFired',
    'DOM.documentUpdated',
    'DOM.childNodeInserted',
    'DOM.childNodeRemoved',
    'DOM.attributeModified',
    'DOM.attributeRemoved',
    'DOM.characterDataModified'
  ]);
  private readonly subscriptions = new Map<string, Subscription>();
  private targetPollSubscription: Subscription | undefined;
  private targetPollFailureMessage: string | undefined;

  constructor(
    private readonly cdpService: CdpService,
    private readonly webwisePageAnalyzerService: WebwisePageAnalyzerService
  ) {}

  onModuleInit(): void {
    this.targetPollSubscription = timer(0, Math.max(1000, this.targetPollMs))
      .pipe(
        switchMap((): Observable<CdpTarget[]> => {
          return this.cdpService.getPageTargets().pipe(
            map((targets: CdpTarget[]): CdpTarget[] => {
              this.targetPollFailureMessage = undefined;
              return targets;
            }),
            catchError((error: Error): Observable<CdpTarget[]> => {
              this.warnTargetPollingFailure(error.message);
              return of([]);
            })
          );
        })
      )
      .subscribe((targets: CdpTarget[]): void => {
        this.syncTargets(targets);
      });
  }

  onApplicationShutdown(): void {
    this.targetPollSubscription?.unsubscribe();
    this.subscriptions.forEach((subscription: Subscription): void => {
      subscription.unsubscribe();
    });
    this.subscriptions.clear();
  }

  private syncTargets(targets: CdpTarget[]): void {
    const activeTargetIds = new Set<string>();

    targets.forEach((target: CdpTarget): void => {
      if (!target.id) {
        return;
      }

      activeTargetIds.add(target.id);

      if (!this.subscriptions.has(target.id)) {
        this.watchTarget(target);
      }
    });

    this.subscriptions.forEach((subscription: Subscription, targetId: string): void => {
      if (activeTargetIds.has(targetId)) {
        return;
      }

      subscription.unsubscribe();
      this.subscriptions.delete(targetId);
    });
  }

  private watchTarget(target: CdpTarget): void {
    this.webwisePageAnalyzerService.scheduleAnalysisForTarget(target, 'target-attached');

    const subscription = this.cdpService
      .observeTargetEvents(target, this.initialCommands)
      .pipe(
        catchError((error: Error): Observable<never> => {
          console.warn(`Webwise CDP watcher disconnected for target "${target.id}": ${error.message}`);
          return EMPTY;
        })
      )
      .subscribe({
        next: (message: CdpSocketMessage): void => {
          this.handleTargetMessage(target, message);
        },
        complete: (): void => {
          this.subscriptions.delete(target.id);
        }
      });

    this.subscriptions.set(target.id, subscription);
  }

  private handleTargetMessage(target: CdpTarget, message: CdpSocketMessage): void {
    if (!message.method || !this.pageChangeEvents.has(message.method)) {
      return;
    }

    this.webwisePageAnalyzerService.scheduleAnalysisForTarget(target, message.method);
  }

  private warnTargetPollingFailure(message: string): void {
    if (this.targetPollFailureMessage === message) {
      return;
    }

    this.targetPollFailureMessage = message;
    console.warn(`Webwise page target polling failed: ${message}`);
  }
}
