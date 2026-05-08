import { Injectable } from '@nestjs/common';
import {
  OllamaChatMessage,
  WebwiseAgentMessage,
  WebwiseAgentTokenUsage,
  WebwiseAgentToolCall
} from './webwise-agent.model';

@Injectable()
export class WebwiseAgentMessagesService {
  buildOllamaMessages(systemPrompt: string, messages: WebwiseAgentMessage[]): OllamaChatMessage[] {
    return [
      {
        role: 'system',
        content: systemPrompt
      },
      ...this.toConversationMessages(messages).map(
        (message: WebwiseAgentMessage): OllamaChatMessage => ({
          role: message.role,
          content: message.content,
          images: message.images?.length ? message.images : undefined
        })
      )
    ];
  }

  toConversationMessages(messages: WebwiseAgentMessage[]): WebwiseAgentMessage[] {
    const latestScreenshotIndex = this.findLatestScreenshotIndex(messages);
    const conversationMessages: WebwiseAgentMessage[] = [];

    messages.forEach((message: WebwiseAgentMessage, index: number): void => {
      if (!this.isConversationRole(message.role)) {
        return;
      }

      const content = message.content.trim();
      const latestImage = index === latestScreenshotIndex && message.role === 'user' ? this.getLatestImage(message) : undefined;
      const conversationMessage: WebwiseAgentMessage = {
        role: message.role,
        content,
        images: latestImage ? [latestImage] : undefined,
        tokenUsage: message.tokenUsage,
        toolCalls: message.toolCalls
      };

      if (conversationMessage.content.length > 0 || conversationMessage.images?.length) {
        conversationMessages.push(conversationMessage);
      }
    });

    return conversationMessages;
  }

  toAssistantMessage(
    content: string,
    tokenUsage?: WebwiseAgentTokenUsage,
    toolCalls?: WebwiseAgentToolCall[]
  ): WebwiseAgentMessage {
    return {
      role: 'assistant',
      content,
      tokenUsage,
      toolCalls: toolCalls?.length ? toolCalls : undefined
    };
  }

  private findLatestScreenshotIndex(messages: WebwiseAgentMessage[]): number {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];

      if (message.role === 'user' && this.getLatestImage(message)) {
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

  private isConversationRole(role: string): boolean {
    return role === 'user' || role === 'assistant';
  }
}
