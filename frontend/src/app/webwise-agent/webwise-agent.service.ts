import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  WebwiseAgentMessage,
  WebwiseAgentRequest,
  WebwiseAgentResponse,
  WebwiseAgentScreenshot,
  WebwisePageAnalysis
} from './webwise-agent.model';

@Injectable()
export class WebwiseAgentService {
  constructor(private readonly httpClient: HttpClient) {}

  sendMessages(messages: WebwiseAgentMessage[]): Observable<WebwiseAgentResponse> {
    const request: WebwiseAgentRequest = {
      messages: this.keepOnlyLatestScreenshot(messages)
    };

    return this.httpClient.post<WebwiseAgentResponse>('/api/webwise-agent/messages', request);
  }

  captureFullPageScreenshot(): Observable<WebwiseAgentScreenshot> {
    return this.httpClient.post<WebwiseAgentScreenshot>('/api/webwise-agent/screenshot', {});
  }

  analyzeCurrentPage(): Observable<WebwisePageAnalysis> {
    return this.httpClient.post<WebwisePageAnalysis>('/api/webwise-agent/page-analysis', {});
  }

  private keepOnlyLatestScreenshot(messages: WebwiseAgentMessage[]): WebwiseAgentMessage[] {
    const lastIndex = messages.length - 1;

    return messages.map((message: WebwiseAgentMessage, index: number): WebwiseAgentMessage => {
      if (index === lastIndex) {
        return message;
      }

      return {
        role: message.role,
        content: message.content
      };
    });
  }
}
