export type WebwiseAgentRole = 'user' | 'assistant';

export type WebwiseAgentToolCallStatus = 'completed' | 'failed';

export interface WebwiseAgentMessage {
  readonly role: WebwiseAgentRole;
  readonly content: string;
  readonly images?: string[];
  readonly tokenUsage?: WebwiseAgentTokenUsage;
  readonly toolCalls?: WebwiseAgentToolCall[];
}

export interface WebwiseAgentToolCall {
  readonly name: string;
  readonly label: string;
  readonly status: WebwiseAgentToolCallStatus;
  readonly input?: string;
}

export interface WebwiseAgentTokenUsage {
  readonly promptTokens: number;
  readonly responseTokens: number;
  readonly totalTokens: number;
}

export type OllamaChatRole = 'system' | 'tool' | WebwiseAgentRole;

export interface OllamaChatMessage {
  readonly role: OllamaChatRole;
  readonly content: string;
  readonly images?: string[];
  readonly tool_calls?: OllamaToolCall[];
}

export interface OllamaChatRequest {
  readonly model: string;
  readonly stream: false;
  readonly keep_alive: number;
  readonly messages: OllamaChatMessage[];
  readonly tools?: OllamaTool[];
  readonly options?: OllamaChatOptions;
}

export interface OllamaChatOptions {
  readonly temperature?: number;
  readonly num_predict?: number;
}

export interface OllamaTool {
  readonly type: 'function';
  readonly function: OllamaToolDefinition;
}

export interface OllamaToolDefinition {
  readonly name: string;
  readonly description: string;
  readonly parameters: WebwiseAgentJsonObject;
}

export interface OllamaToolCall {
  readonly function: OllamaToolCallFunction;
}

export interface OllamaToolCallFunction {
  readonly name: string;
  readonly arguments: WebwiseAgentJsonObject;
}

export interface OllamaGenerateRequest {
  readonly model: string;
  readonly stream: false;
  readonly keep_alive: number;
}

export interface OllamaChatResponse {
  readonly model?: string;
  readonly created_at?: string;
  readonly message?: OllamaChatMessage;
  readonly done?: boolean;
  readonly prompt_eval_count?: number;
  readonly eval_count?: number;
  readonly error?: string;
}

export interface OllamaEmbedRequest {
  readonly model: string;
  readonly input: string[];
  readonly keep_alive?: number;
}

export interface OllamaEmbedResponse {
  readonly model?: string;
  readonly embeddings?: number[][];
  readonly error?: string;
}

export type WebwiseAgentJsonPrimitive = string | number | boolean | null;

export type WebwiseAgentJsonValue = WebwiseAgentJsonPrimitive | WebwiseAgentJsonObject | WebwiseAgentJsonValue[];

export interface WebwiseAgentJsonObject {
  readonly [key: string]: WebwiseAgentJsonValue;
}
