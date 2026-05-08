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

export interface WebwiseAgentRequest {
  readonly messages: WebwiseAgentMessage[];
}

export interface WebwiseAgentResponse {
  readonly message: WebwiseAgentMessage;
  readonly model: string;
  readonly respondedAt: string;
}

export interface WebwiseAgentScreenshot {
  readonly imageBase64: string;
}

export interface WebwisePageAnalysis {
  readonly analyzedAt: string;
  readonly pageKey: string;
  readonly url: string;
  readonly title: string;
  readonly source: WebwisePageAnalysisSource;
  readonly viewport: WebwisePageViewport;
  readonly elements: WebwisePageElement[];
  readonly structure: WebwisePageStructureNode[];
  readonly rawTextLines: string[];
  readonly uncoveredTextLines: string[];
  readonly textHash: string;
  readonly textTruncated: boolean;
  readonly domNodeCount: number;
  readonly accessibilityNodeCount: number;
  readonly visibleElementCount: number;
  readonly clickableElementCount: number;
  readonly memory: WebwisePageAnalysisMemory;
}

export type WebwisePageAnalysisSource = 'dom-accessibility' | 'screenshot-ocr';

export interface WebwisePageViewport {
  readonly width: number;
  readonly height: number;
  readonly scrollX?: number;
  readonly scrollY?: number;
}

export interface WebwisePageAnalysisMemory {
  readonly pageKey: string;
  readonly title: string;
  readonly url: string;
  readonly seenCount: number;
  readonly lastAnalyzedAt: string;
  readonly lastTextHash: string;
  readonly previousTextHash?: string;
  readonly changedSinceLastAnalysis: boolean;
  readonly rawTextLineCount: number;
  readonly elementCount: number;
  readonly embeddedElementCount: number;
}

export interface WebwisePageElement {
  readonly index: number;
  readonly key: string;
  readonly nodeId?: number;
  readonly backendNodeId?: number;
  readonly tagName: string;
  readonly role?: string;
  readonly label?: string;
  readonly heading?: string;
  readonly href?: string;
  readonly depth?: number;
  readonly isVisible?: boolean;
  readonly isClickable?: boolean;
  readonly isInViewport?: boolean;
  readonly rect?: WebwisePageRect;
  readonly attributes?: WebwisePageAttribute[];
  readonly textLines: string[];
  readonly semanticText: string;
  readonly screenshotImageBase64?: string;
  readonly vector?: number[];
}

export interface WebwisePageAttribute {
  readonly name: string;
  readonly value: string;
}

export interface WebwisePageRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface WebwisePageStructureNode {
  readonly index: number;
  readonly key: string;
  readonly nodeId?: number;
  readonly backendNodeId?: number;
  readonly tagName: string;
  readonly role?: string;
  readonly label?: string;
  readonly heading?: string;
  readonly href?: string;
  readonly depth: number;
  readonly isVisible: boolean;
  readonly isClickable: boolean;
  readonly isInViewport: boolean;
  readonly rect?: WebwisePageRect;
  readonly attributes: WebwisePageAttribute[];
  readonly textLines: string[];
  readonly children: WebwisePageStructureNode[];
}
