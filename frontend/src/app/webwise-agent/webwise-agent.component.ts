import { AsyncPipe } from '@angular/common';
import { AfterViewInit, Component, ElementRef, EventEmitter, Input, OnDestroy, Output, ViewChild } from '@angular/core';
import { FormControl, ReactiveFormsModule, Validators } from '@angular/forms';
import {
  BehaviorSubject,
  catchError,
  concatMap,
  EMPTY,
  finalize,
  Observable,
  Subject,
  Subscription,
  tap
} from 'rxjs';
import { BrowserStreamFrame } from '../browser-stream.model';
import {
  WebwiseAgentMessage,
  WebwiseAgentResponse,
  WebwiseAgentToolCall
} from './webwise-agent.model';
import { WebwiseAgentService } from './webwise-agent.service';

@Component({
  selector: 'app-webwise-agent',
  standalone: true,
  imports: [AsyncPipe, ReactiveFormsModule],
  providers: [WebwiseAgentService],
  templateUrl: './webwise-agent.component.html',
  styleUrl: './webwise-agent.component.scss'
})
export class WebwiseAgentComponent implements AfterViewInit, OnDestroy {
  @Input()
  currentFrame: BrowserStreamFrame | null = null;

  @Output()
  readonly toolCallsCompleted = new EventEmitter<WebwiseAgentToolCall[]>();

  @ViewChild('messageLog')
  private readonly messageLog?: ElementRef<HTMLElement>;

  readonly messageControl = new FormControl<string>('', {
    nonNullable: true,
    validators: [Validators.required]
  });

  private readonly messagesSubject = new BehaviorSubject<WebwiseAgentMessage[]>([]);
  private readonly sendingSubject = new BehaviorSubject<boolean>(false);
  private readonly errorSubject = new BehaviorSubject<string | null>(null);
  private readonly showScrollToBottomSubject = new BehaviorSubject<boolean>(false);
  private readonly sendMessageSubject = new Subject<WebwisePendingMessage>();
  private autoScrollEnabled = true;
  private programmaticScrollInProgress = false;
  private scheduledScrollFrame: number | null = null;
  private scheduledScrollTimeout: number | null = null;
  private screenshotObjectUrl: string | null = null;
  private readonly sendSubscription: Subscription = this.sendMessageSubject
    .pipe(
      concatMap((pendingMessage: WebwisePendingMessage): Observable<WebwiseAgentResponse> => {
        this.enableAutoScroll();
        this.sendingSubject.next(true);
        this.errorSubject.next(null);

        const userMessage: WebwiseAgentMessage = {
          role: 'user',
          content: pendingMessage.content
        };
        const nextMessages: WebwiseAgentMessage[] = this.keepOnlyLatestScreenshot([
          ...this.messagesSubject.value,
          userMessage
        ]);

        this.messagesSubject.next(nextMessages);

        return this.webwiseAgentService.sendMessages(nextMessages).pipe(
          tap((response: WebwiseAgentResponse): void => {
            this.messagesSubject.next(this.keepOnlyLatestScreenshot([...this.messagesSubject.value, response.message]));
            this.toolCallsCompleted.emit(response.message.toolCalls ?? []);
          }),
          catchError((): Observable<never> => {
            this.errorSubject.next('Usluga Webwise Agent jest niedostepna.');
            return EMPTY;
          }),
          finalize((): void => {
            this.sendingSubject.next(false);
          })
        );
      })
    )
    .subscribe();
  private readonly messagesSubscription: Subscription = this.messagesSubject.subscribe((): void => {
    this.scheduleMessageScroll();
  });

  readonly messages$: Observable<WebwiseAgentMessage[]> = this.messagesSubject.asObservable();
  readonly sending$: Observable<boolean> = this.sendingSubject.asObservable();
  readonly error$: Observable<string | null> = this.errorSubject.asObservable();
  readonly showScrollToBottom$: Observable<boolean> = this.showScrollToBottomSubject.asObservable();

  constructor(private readonly webwiseAgentService: WebwiseAgentService) {}

  ngAfterViewInit(): void {
    this.scheduleMessageScroll();
    this.updateScrollState();
  }

  ngOnDestroy(): void {
    this.clearScheduledMessageScroll();
    this.revokeScreenshotObjectUrl();
    this.sendSubscription.unsubscribe();
    this.messagesSubscription.unsubscribe();
  }

  sendMessage(): void {
    const content = this.messageControl.value.trim();

    if (!content || this.sendingSubject.value) {
      return;
    }

    this.messageControl.reset('');
    this.sendMessageSubject.next({
      content
    });
  }

  clearMessages(): void {
    this.enableAutoScroll();
    this.messagesSubject.next([]);
    this.errorSubject.next(null);
    this.revokeScreenshotObjectUrl();
  }

  onMessageKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Enter' || event.shiftKey) {
      return;
    }

    event.preventDefault();
    this.sendMessage();
  }

  trackMessage(index: number): number {
    return index;
  }

  trackToolCall(index: number): number {
    return index;
  }

  getToolCallStatusLabel(toolCall: WebwiseAgentToolCall): string {
    return toolCall.status === 'completed' ? 'done' : 'failed';
  }

  onMessageLogScroll(): void {
    if (this.programmaticScrollInProgress) {
      return;
    }

    this.updateScrollState();
  }

  scrollToBottom(): void {
    this.enableAutoScroll();
    this.scheduleMessageScroll();
  }

  isLatestAssistantMessage(messages: WebwiseAgentMessage[], index: number): boolean {
    for (let currentIndex = messages.length - 1; currentIndex >= 0; currentIndex -= 1) {
      if (messages[currentIndex]?.role === 'assistant') {
        return currentIndex === index;
      }
    }

    return false;
  }

  hasLatestScreenshot(messages: WebwiseAgentMessage[]): boolean {
    return this.getLatestScreenshotDataUrl(messages) !== undefined;
  }

  openLatestScreenshot(messages: WebwiseAgentMessage[]): void {
    const screenshotIndex = this.findLatestScreenshotIndex(messages);

    if (screenshotIndex < 0) {
      return;
    }

    const imageBase64 = this.getLatestImage(messages[screenshotIndex]);

    if (!imageBase64) {
      return;
    }

    this.revokeScreenshotObjectUrl();
    this.screenshotObjectUrl = URL.createObjectURL(this.toPngBlob(imageBase64));
    window.open(this.screenshotObjectUrl, '_blank', 'noopener');
  }

  private scheduleMessageScroll(): void {
    this.clearScheduledMessageScroll();

    this.scheduledScrollTimeout = window.setTimeout((): void => {
      this.scheduledScrollTimeout = null;
      this.syncMessageScroll();

      this.scheduledScrollFrame = window.requestAnimationFrame((): void => {
        this.scheduledScrollFrame = null;
        this.syncMessageScroll();
      });
    }, 0);
  }

  private scrollToLatestMessage(): void {
    if (!this.messageLog) {
      return;
    }

    const element = this.messageLog.nativeElement;
    this.programmaticScrollInProgress = true;
    element.scrollTop = element.scrollHeight;
    this.showScrollToBottomSubject.next(false);

    window.setTimeout((): void => {
      this.programmaticScrollInProgress = false;
    }, 0);
  }

  private syncMessageScroll(): void {
    if (this.autoScrollEnabled) {
      this.scrollToLatestMessage();
      return;
    }

    this.updateScrollState();
  }

  private clearScheduledMessageScroll(): void {
    if (this.scheduledScrollTimeout !== null) {
      window.clearTimeout(this.scheduledScrollTimeout);
      this.scheduledScrollTimeout = null;
    }

    if (this.scheduledScrollFrame !== null) {
      window.cancelAnimationFrame(this.scheduledScrollFrame);
      this.scheduledScrollFrame = null;
    }
  }

  private updateScrollState(): void {
    if (!this.messageLog) {
      this.showScrollToBottomSubject.next(false);
      return;
    }

    const element = this.messageLog.nativeElement;
    const scrollBottomDistance = element.scrollHeight - element.scrollTop - element.clientHeight;
    const hasHiddenBottomContent = scrollBottomDistance > 12;

    this.autoScrollEnabled = !hasHiddenBottomContent;
    this.showScrollToBottomSubject.next(hasHiddenBottomContent);
  }

  private enableAutoScroll(): void {
    this.autoScrollEnabled = true;
    this.showScrollToBottomSubject.next(false);
  }

  private keepOnlyLatestScreenshot(messages: WebwiseAgentMessage[]): WebwiseAgentMessage[] {
    const latestScreenshotIndex = this.findLatestScreenshotIndex(messages);

    return messages.map((message: WebwiseAgentMessage, index: number): WebwiseAgentMessage => {
      if (index !== latestScreenshotIndex) {
        return {
          role: message.role,
          content: message.content,
          tokenUsage: message.tokenUsage,
          toolCalls: message.toolCalls
        };
      }

      const latestImage = this.getLatestImage(message);

      return {
        role: message.role,
        content: message.content,
        images: latestImage ? [latestImage] : undefined,
        tokenUsage: message.tokenUsage,
        toolCalls: message.toolCalls
      };
    });
  }

  private findLatestScreenshotIndex(messages: WebwiseAgentMessage[]): number {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];

      if (this.getLatestImage(message)) {
        return index;
      }
    }

    return -1;
  }

  private getLatestImage(message: WebwiseAgentMessage): string | undefined {
    const images = message.images;

    if (!images?.length) {
      return undefined;
    }

    const latestImage = images[images.length - 1]?.trim();

    return latestImage ? latestImage : undefined;
  }

  private getLatestScreenshotDataUrl(messages: WebwiseAgentMessage[]): string | undefined {
    const screenshotIndex = this.findLatestScreenshotIndex(messages);

    if (screenshotIndex < 0) {
      return undefined;
    }

    const imageBase64 = this.getLatestImage(messages[screenshotIndex]);

    return imageBase64 ? `data:image/png;base64,${imageBase64}` : undefined;
  }

  private toPngBlob(imageBase64: string): Blob {
    const binary = window.atob(imageBase64);
    const bytes = new Uint8Array(binary.length);

    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }

    return new Blob([bytes], { type: 'image/png' });
  }

  private revokeScreenshotObjectUrl(): void {
    if (!this.screenshotObjectUrl) {
      return;
    }

    URL.revokeObjectURL(this.screenshotObjectUrl);
    this.screenshotObjectUrl = null;
  }
}

interface WebwisePendingMessage {
  readonly content: string;
}
