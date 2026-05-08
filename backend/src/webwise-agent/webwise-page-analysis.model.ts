export interface WebwisePageAnalysis {
  readonly analyzedAt: string;
  readonly pageKey: string;
  readonly url: string;
  readonly title: string;
  readonly source: WebwisePageAnalysisSource;
  readonly viewport: WebwisePageViewport;
  readonly rawTextLines: string[];
  readonly elements: WebwisePageElement[];
  readonly structure: WebwisePageStructureNode[];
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
  vector?: number[];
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

export interface WebwisePageViewport {
  readonly width: number;
  readonly height: number;
  readonly scrollX?: number;
  readonly scrollY?: number;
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

export interface WebwisePageSnapshot {
  readonly url: string;
  readonly title: string;
  readonly viewport: WebwisePageViewport;
  readonly rawTextLines: string[];
  readonly elements: WebwisePageSnapshotElement[];
  readonly structure: WebwisePageStructureNode[];
  readonly domNodeCount: number;
  readonly accessibilityNodeCount: number;
}

export interface WebwisePageSnapshotElement {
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
}
