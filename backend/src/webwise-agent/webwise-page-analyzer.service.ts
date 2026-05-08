import { Injectable } from '@nestjs/common';
import { catchError, forkJoin, map, mergeMap, Observable } from 'rxjs';
import { CdpCommandResult } from '../cdp/cdp-command.model';
import { CdpJsonObject, CdpJsonValue } from '../cdp/cdp-json.model';
import { CdpTarget } from '../cdp/cdp-target.model';
import { CdpService } from '../cdp/cdp.service';
import {
  WebwisePageAnalysis,
  WebwisePageAnalysisMemory,
  WebwisePageAttribute,
  WebwisePageElement,
  WebwisePageRect,
  WebwisePageSnapshot,
  WebwisePageSnapshotElement,
  WebwisePageStructureNode,
  WebwisePageViewport
} from './webwise-page-analysis.model';

@Injectable()
export class WebwisePageAnalyzerService {
  private readonly maximumRawTextLines = Number.parseInt(process.env.WEBWISE_PAGE_ANALYZER_MAX_LINES ?? '900', 10);
  private readonly maximumRawTextCharacters = Number.parseInt(process.env.WEBWISE_PAGE_ANALYZER_MAX_CHARS ?? '50000', 10);
  private readonly maximumElementCount = Number.parseInt(process.env.WEBWISE_PAGE_ANALYZER_MAX_ELEMENTS ?? '500', 10);
  private readonly maximumStructureDepth = Number.parseInt(process.env.WEBWISE_PAGE_ANALYZER_MAX_DEPTH ?? '8', 10);
  private readonly maximumStructureNodes = Number.parseInt(process.env.WEBWISE_PAGE_ANALYZER_MAX_STRUCTURE ?? '700', 10);
  private readonly maximumPromptTextLines = Number.parseInt(
    process.env.WEBWISE_PAGE_ANALYZER_PROMPT_MAX_LINES ?? '260',
    10
  );
  private readonly maximumPromptElements = Number.parseInt(
    process.env.WEBWISE_PAGE_ANALYZER_PROMPT_MAX_ELEMENTS ?? '180',
    10
  );
  private readonly maximumPromptTreeNodes = Number.parseInt(
    process.env.WEBWISE_PAGE_ANALYZER_PROMPT_MAX_TREE_NODES ?? '180',
    10
  );
  private readonly targetRefreshDebounceMs = Number.parseInt(
    process.env.WEBWISE_PAGE_MEMORY_REFRESH_DEBOUNCE_MS ?? '650',
    10
  );
  private readonly pageMemory = new Map<string, WebwisePageAnalysisMemory>();
  private readonly fullAnalysisCache = new Map<string, WebwisePageAnalysis>();
  private readonly targetRefreshTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly targetRefreshReasons = new Map<string, string>();
  private readonly targetRefreshInFlight = new Set<string>();
  private latestAnalysisPageKey: string | undefined;

  constructor(private readonly cdpService: CdpService) {}

  analyzeCurrentPage(): Observable<WebwisePageAnalysis> {
    return this.cdpService
      .getPageTarget()
      .pipe(mergeMap((target: CdpTarget): Observable<WebwisePageAnalysis> => this.analyzeTargetPage(target, 'manual')));
  }

  analyzeTargetPage(target: CdpTarget, reason: string): Observable<WebwisePageAnalysis> {
    return this.capturePageSnapshot(target).pipe(
      map((snapshot: WebwisePageSnapshot): WebwisePageAnalysis => this.toAnalysis(snapshot)),
      map((analysis: WebwisePageAnalysis): WebwisePageAnalysis => {
        const cachedAnalysis = this.cacheAnalysis(analysis);
        this.targetRefreshReasons.delete(target.id);
        return cachedAnalysis;
      }),
      catchError((error: Error): Observable<WebwisePageAnalysis> => {
        throw new Error(`Failed to analyze CDP page target "${target.id}" after ${reason}: ${error.message}`, {
          cause: error
        });
      })
    );
  }

  scheduleAnalysisForTarget(target: CdpTarget, reason: string): void {
    if (!target.id) {
      return;
    }

    this.targetRefreshReasons.set(target.id, reason);

    const existingTimer = this.targetRefreshTimers.get(target.id);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    const timer = setTimeout((): void => {
      this.targetRefreshTimers.delete(target.id);
      this.refreshTarget(target);
    }, Math.max(100, this.targetRefreshDebounceMs));

    this.targetRefreshTimers.set(target.id, timer);
  }

  formatForPrompt(analysis: WebwisePageAnalysis): string {
    const rawTextLines = analysis.rawTextLines.slice(0, this.maximumPromptTextLines);
    const elements = analysis.elements.slice(0, this.maximumPromptElements);
    const treeLines = this.formatStructureTreeForPrompt(analysis.structure);
    const textTruncationNote =
      analysis.textTruncated || rawTextLines.length < analysis.rawTextLines.length
        ? 'Full-page rendered text is truncated in this prompt; use the structured elements as the searchable map.'
        : 'Full-page rendered text is complete within analyzer limits.';
    const elementTruncationNote =
      elements.length < analysis.elements.length
        ? `Only the first ${String(elements.length)} retained elements are listed here.`
        : 'All retained structural elements are listed here.';

    return [
      '[WEBWISE_PAGE_MAP]',
      'Attached image: current viewport screenshot only. Use it for visual state, colors, spacing, and UI changes that require looking.',
      'Whole-page awareness: backend CDP DOM tree merged with Chrome Accessibility nodes. This includes off-viewport rendered text and architecture.',
      `Page title: ${analysis.title || '(untitled)'}`,
      `Page URL: ${analysis.url || '(unknown)'}`,
      `Viewport: ${String(analysis.viewport.width)}x${String(analysis.viewport.height)} scroll=${String(
        analysis.viewport.scrollX ?? 0
      )},${String(analysis.viewport.scrollY ?? 0)}`,
      `Source: ${analysis.source}`,
      `Page text/structure hash: ${analysis.textHash}`,
      `DOM nodes: ${String(analysis.domNodeCount)} | AX nodes: ${String(
        analysis.accessibilityNodeCount
      )} | retained elements: ${String(analysis.elements.length)} | visible: ${String(
        analysis.visibleElementCount
      )} | clickable: ${String(analysis.clickableElementCount)}`,
      textTruncationNote,
      elementTruncationNote,
      '',
      '[WHOLE_PAGE_TEXT]',
      ...rawTextLines.map((line: string, index: number): string => `${String(index + 1)}. ${line}`),
      '[/WHOLE_PAGE_TEXT]',
      '',
      '[PAGE_STRUCTURE_TREE]',
      ...treeLines,
      '[/PAGE_STRUCTURE_TREE]',
      '',
      '[RETAINED_ELEMENTS]',
      ...elements.map((element: WebwisePageElement): string => this.formatElementForPrompt(element)),
      '[/RETAINED_ELEMENTS]',
      '[/WEBWISE_PAGE_MAP]'
    ].join('\n');
  }

  updateMemory(memory: WebwisePageAnalysisMemory): void {
    this.pageMemory.set(memory.pageKey, memory);
  }

  cacheAnalysis(analysis: WebwisePageAnalysis): WebwisePageAnalysis {
    const previousAnalysis = this.fullAnalysisCache.get(analysis.pageKey);
    const cachedAnalysis = previousAnalysis ? this.withRetainedVectors(analysis, previousAnalysis) : analysis;

    this.fullAnalysisCache.set(cachedAnalysis.pageKey, cachedAnalysis);
    this.latestAnalysisPageKey = cachedAnalysis.pageKey;
    this.updateMemory(cachedAnalysis.memory);

    return cachedAnalysis;
  }

  getCachedAnalysis(pageKey: string): WebwisePageAnalysis | undefined {
    return this.fullAnalysisCache.get(pageKey);
  }

  getLatestCachedAnalysis(): WebwisePageAnalysis | undefined {
    return this.latestAnalysisPageKey ? this.fullAnalysisCache.get(this.latestAnalysisPageKey) : undefined;
  }

  private capturePageSnapshot(target: CdpTarget): Observable<WebwisePageSnapshot> {
    return forkJoin({
      dom: this.cdpService.sendCommandToTarget(target, 'DOM.getDocument', {
        depth: -1,
        pierce: true
      }),
      accessibility: this.cdpService.sendCommandToTarget(target, 'Accessibility.getFullAXTree'),
      layout: this.cdpService.sendCommandToTarget(target, 'Runtime.evaluate', {
        expression: this.getPageLayoutFactsExpression(),
        returnByValue: true
      })
    }).pipe(
      map(
        (results: {
          readonly dom: CdpCommandResult;
          readonly accessibility: CdpCommandResult;
          readonly layout: CdpCommandResult;
        }): WebwisePageSnapshot => this.toSnapshot(target, results.dom, results.accessibility, results.layout)
      )
    );
  }

  private toSnapshot(
    target: CdpTarget,
    domResult: CdpCommandResult,
    accessibilityResult: CdpCommandResult,
    layoutResult: CdpCommandResult
  ): WebwisePageSnapshot {
    const root = this.toDomRoot(domResult);
    const accessibilityNodes = this.toAccessibilityNodes(accessibilityResult);
    const layoutSnapshot = this.toLayoutSnapshot(layoutResult, target);
    const accessibilityByBackendNodeId = this.toAccessibilityByBackendNodeId(accessibilityNodes);
    const layoutByKey = this.toLayoutByKey(layoutSnapshot.elements);
    const context: WebwiseStructureBuildContext = {
      accessibilityByBackendNodeId,
      layoutByKey,
      nextStructureIndex: 1,
      retainedStructureNodeCount: 0
    };
    const structure = this.collectStructureChildren(root, '', 0, context);
    const retainedNodes = this.flattenStructure(structure);
    const elements = this.getPrioritizedSnapshotElements(retainedNodes, layoutSnapshot.elements);

    return {
      url: layoutSnapshot.url || target.url,
      title: layoutSnapshot.title || target.title,
      viewport: layoutSnapshot.viewport,
      rawTextLines: layoutSnapshot.rawTextLines,
      elements,
      structure,
      domNodeCount: this.countDomNodes(root),
      accessibilityNodeCount: accessibilityNodes.length
    };
  }

  private toAnalysis(snapshot: WebwisePageSnapshot): WebwisePageAnalysis {
    const analyzedAt = new Date().toISOString();
    const pageKey = this.getPageKey(snapshot.url, snapshot.title);
    const rawTextResult = this.limitTextLines(snapshot.rawTextLines);
    const rawTextLines = rawTextResult.lines;
    const elements = snapshot.elements.map(
      (element: WebwisePageSnapshotElement, index: number): WebwisePageElement => {
        const limitedLines = this.limitTextLines(element.textLines).lines;

        return {
          index: index + 1,
          key: element.key,
          nodeId: element.nodeId,
          backendNodeId: element.backendNodeId,
          tagName: element.tagName,
          role: element.role,
          label: element.label,
          heading: element.heading,
          href: element.href,
          depth: element.depth,
          isVisible: element.isVisible,
          isClickable: element.isClickable,
          isInViewport: element.isInViewport,
          rect: element.rect,
          attributes: element.attributes,
          textLines: limitedLines,
          semanticText: this.buildSemanticText(element, limitedLines)
        };
      }
    );
    const visibleElementCount = this.flattenStructure(snapshot.structure).filter(
      (node: WebwisePageStructureNode): boolean => node.isVisible
    ).length;
    const clickableElementCount = this.flattenStructure(snapshot.structure).filter(
      (node: WebwisePageStructureNode): boolean => node.isClickable
    ).length;
    const textHash = this.hashLines([
      ...rawTextLines,
      ...elements.map((element: WebwisePageElement): string => this.buildElementHashLine(element))
    ]);
    const previousMemory = this.pageMemory.get(pageKey);
    const memory: WebwisePageAnalysisMemory = {
      pageKey,
      title: snapshot.title,
      url: snapshot.url,
      seenCount: (previousMemory?.seenCount ?? 0) + 1,
      lastAnalyzedAt: analyzedAt,
      lastTextHash: textHash,
      previousTextHash: previousMemory?.lastTextHash,
      changedSinceLastAnalysis: previousMemory ? previousMemory.lastTextHash !== textHash : true,
      rawTextLineCount: rawTextLines.length,
      elementCount: elements.length,
      embeddedElementCount: previousMemory?.embeddedElementCount ?? 0
    };

    this.pageMemory.set(pageKey, memory);

    return {
      analyzedAt,
      pageKey,
      url: snapshot.url,
      title: snapshot.title,
      source: 'dom-accessibility',
      viewport: snapshot.viewport,
      rawTextLines,
      elements,
      structure: snapshot.structure,
      uncoveredTextLines: this.getUncoveredTextLines(rawTextLines, elements),
      textHash,
      textTruncated: rawTextResult.truncated,
      domNodeCount: snapshot.domNodeCount,
      accessibilityNodeCount: snapshot.accessibilityNodeCount,
      visibleElementCount,
      clickableElementCount,
      memory
    };
  }

  private getPrioritizedSnapshotElements(
    retainedNodes: WebwisePageStructureNode[],
    layoutFacts: WebwisePageLayoutFact[]
  ): WebwisePageSnapshotElement[] {
    const byKey = new Map<string, WebwisePageSnapshotElement>();

    retainedNodes
      .filter((node: WebwisePageStructureNode): boolean => this.isElementRelevantForMemory(node))
      .map((node: WebwisePageStructureNode): WebwisePageSnapshotElement => this.toSnapshotElement(node))
      .forEach((element: WebwisePageSnapshotElement): void => {
        byKey.set(element.key, element);
      });

    layoutFacts
      .filter((fact: WebwisePageLayoutFact): boolean => Boolean(fact.href))
      .map((fact: WebwisePageLayoutFact): WebwisePageSnapshotElement => this.toSnapshotElementFromLayoutFact(fact))
      .forEach((element: WebwisePageSnapshotElement): void => {
        byKey.set(element.key, {
          ...byKey.get(element.key),
          ...element
        });
      });

    return Array.from(byKey.values())
      .sort(
        (left: WebwisePageSnapshotElement, right: WebwisePageSnapshotElement): number =>
          this.getSnapshotElementPriority(right) - this.getSnapshotElementPriority(left)
      )
      .slice(0, this.maximumElementCount);
  }

  private toSnapshotElementFromLayoutFact(fact: WebwisePageLayoutFact): WebwisePageSnapshotElement {
    return {
      key: fact.key,
      tagName: fact.tagName,
      role: fact.role,
      label: fact.label,
      heading: fact.heading,
      href: fact.href,
      isVisible: fact.visible,
      isClickable: fact.clickable,
      isInViewport: fact.inViewport,
      rect: fact.rect,
      attributes: [],
      textLines: fact.textLines
    };
  }

  private getSnapshotElementPriority(element: WebwisePageSnapshotElement): number {
    return (
      (element.href ? 1000 : 0) +
      (element.isClickable ? 200 : 0) +
      (element.isVisible ? 100 : 0) +
      (element.heading ? 50 : 0) +
      (element.label ? 25 : 0) +
      Math.min(20, element.textLines.length)
    );
  }

  private refreshTarget(target: CdpTarget): void {
    if (this.targetRefreshInFlight.has(target.id)) {
      return;
    }

    const reason = this.targetRefreshReasons.get(target.id) ?? 'cdp-change';
    this.targetRefreshReasons.delete(target.id);
    this.targetRefreshInFlight.add(target.id);

    this.analyzeTargetPage(target, reason).subscribe({
      next: (): void => undefined,
      error: (error: Error): void => {
        console.warn(`Webwise page memory refresh failed for target "${target.id}": ${error.message}`);
        this.finishTargetRefresh(target);
      },
      complete: (): void => {
        this.finishTargetRefresh(target);
      }
    });
  }

  private finishTargetRefresh(target: CdpTarget): void {
    this.targetRefreshInFlight.delete(target.id);

    if (this.targetRefreshReasons.has(target.id)) {
      this.scheduleAnalysisForTarget(target, this.targetRefreshReasons.get(target.id) ?? 'cdp-change');
    }
  }

  private buildSemanticText(element: WebwisePageSnapshotElement, textLines: string[]): string {
    const parts: string[] = [
      `key=${element.key}`,
      `[${element.tagName || 'element'}]`,
      element.depth === undefined ? '' : `depth=${String(element.depth)}`,
      element.isVisible === undefined ? '' : `visible=${String(element.isVisible)}`,
      element.isClickable === undefined ? '' : `clickable=${String(element.isClickable)}`,
      element.isInViewport === undefined ? '' : `viewport=${String(element.isInViewport)}`
    ].filter((part: string): boolean => part.length > 0);

    if (element.role) {
      parts.push(`Role: ${element.role}`);
    }

    if (element.heading) {
      parts.push(`Heading: ${element.heading}`);
    } else if (element.label) {
      parts.push(`Label: ${element.label}`);
    }

    if (element.href) {
      parts.push(`Link target: ${element.href}`);
    }

    if (element.rect) {
      parts.push(
        `Rect: ${String(Math.round(element.rect.x))},${String(Math.round(element.rect.y))} ${String(
          Math.round(element.rect.width)
        )}x${String(Math.round(element.rect.height))}`
      );
    }

    const text = textLines.join(' ');
    if (text) {
      parts.push(`Text: ${text}`);
    }

    return parts.join(' | ');
  }

  private toDomRoot(result: CdpCommandResult): WebwiseCdpDomNode {
    const value = this.getCommandResultObject(result, 'CDP DOM.getDocument');
    const root = value['root'];

    if (!this.isCdpJsonObject(root)) {
      throw new Error('CDP DOM.getDocument response did not include a root node.');
    }

    return this.toDomNode(root);
  }

  private toDomNode(source: CdpJsonObject): WebwiseCdpDomNode {
    return {
      nodeId: this.getNumberProperty(source, 'nodeId'),
      backendNodeId: this.getNumberProperty(source, 'backendNodeId'),
      nodeType: this.getNumberProperty(source, 'nodeType') ?? 0,
      nodeName: this.getStringProperty(source, 'nodeName') ?? '',
      localName: this.getStringProperty(source, 'localName') ?? '',
      nodeValue: this.getStringProperty(source, 'nodeValue') ?? '',
      attributes: this.toAttributes(this.getStringArrayProperty(source, 'attributes')),
      children: this.getObjectArrayProperty(source, 'children').map(
        (child: CdpJsonObject): WebwiseCdpDomNode => this.toDomNode(child)
      )
    };
  }

  private toAccessibilityNodes(result: CdpCommandResult): WebwiseCdpAccessibilityNode[] {
    const value = this.getCommandResultObject(result, 'CDP Accessibility.getFullAXTree');

    return this.getObjectArrayProperty(value, 'nodes').map(
      (node: CdpJsonObject): WebwiseCdpAccessibilityNode => this.toAccessibilityNode(node)
    );
  }

  private toAccessibilityNode(source: CdpJsonObject): WebwiseCdpAccessibilityNode {
    return {
      nodeId: this.getStringProperty(source, 'nodeId') ?? '',
      backendDOMNodeId: this.getNumberProperty(source, 'backendDOMNodeId'),
      ignored: this.getBooleanProperty(source, 'ignored') ?? false,
      role: this.getAxValue(source['role']),
      name: this.getAxValue(source['name']),
      description: this.getAxValue(source['description']),
      value: this.getAxValue(source['value'])
    };
  }

  private toLayoutSnapshot(result: CdpCommandResult, target: CdpTarget): WebwisePageLayoutSnapshot {
    const value = this.getRuntimeResultValue(result);

    if (!value) {
      throw new Error('CDP layout facts response did not include a result value.');
    }

    const viewportValue = value['viewport'];
    const viewport = this.isCdpJsonObject(viewportValue)
      ? {
          width: this.getFiniteNumberProperty(viewportValue, 'width') ?? 0,
          height: this.getFiniteNumberProperty(viewportValue, 'height') ?? 0,
          scrollX: this.getFiniteNumberProperty(viewportValue, 'scrollX') ?? 0,
          scrollY: this.getFiniteNumberProperty(viewportValue, 'scrollY') ?? 0
        }
      : { width: 0, height: 0, scrollX: 0, scrollY: 0 };

    return {
      url: this.getStringProperty(value, 'url') ?? target.url,
      title: this.getStringProperty(value, 'title') ?? target.title,
      viewport,
      rawTextLines: this.getStringArrayProperty(value, 'rawTextLines'),
      elements: this.getObjectArrayProperty(value, 'elements').map(
        (element: CdpJsonObject): WebwisePageLayoutFact => this.toLayoutFact(element)
      )
    };
  }

  private toLayoutFact(source: CdpJsonObject): WebwisePageLayoutFact {
    const rectValue = source['rect'];
    const rect = this.isCdpJsonObject(rectValue) ? this.toRect(rectValue) : undefined;

    return {
      key: this.getStringProperty(source, 'key') ?? '',
      tagName: this.getStringProperty(source, 'tagName') ?? '',
      role: this.getStringProperty(source, 'role'),
      label: this.getStringProperty(source, 'label'),
      heading: this.getStringProperty(source, 'heading'),
      href: this.getStringProperty(source, 'href'),
      textLines: this.getStringArrayProperty(source, 'textLines'),
      ownTextLines: this.getStringArrayProperty(source, 'ownTextLines'),
      visible: this.getBooleanProperty(source, 'visible') ?? false,
      clickable: this.getBooleanProperty(source, 'clickable') ?? false,
      inViewport: this.getBooleanProperty(source, 'inViewport') ?? false,
      rect
    };
  }

  private toRect(source: CdpJsonObject): WebwisePageRect {
    return {
      x: this.getFiniteNumberProperty(source, 'x') ?? 0,
      y: this.getFiniteNumberProperty(source, 'y') ?? 0,
      width: this.getFiniteNumberProperty(source, 'width') ?? 0,
      height: this.getFiniteNumberProperty(source, 'height') ?? 0
    };
  }

  private collectStructureChildren(
    parent: WebwiseCdpDomNode,
    parentKey: string,
    depth: number,
    context: WebwiseStructureBuildContext
  ): WebwisePageStructureNode[] {
    const siblingsByTagName = new Map<string, number>();
    const nodes: WebwisePageStructureNode[] = [];

    parent.children.forEach((child: WebwiseCdpDomNode): void => {
      if (child.nodeType !== 1) {
        this.collectStructureChildren(child, parentKey, depth, context).forEach(
          (node: WebwisePageStructureNode): void => {
            nodes.push(node);
          }
        );
        return;
      }

      const tagName = this.getDomTagName(child);

      if (this.shouldStripTag(tagName)) {
        return;
      }

      const siblingIndex = siblingsByTagName.get(tagName) ?? 0;
      siblingsByTagName.set(tagName, siblingIndex + 1);

      this.collectStructureNode(child, this.getChildKey(parentKey, tagName, siblingIndex), depth, context).forEach(
        (node: WebwisePageStructureNode): void => {
          nodes.push(node);
        }
      );
    });

    return nodes;
  }

  private collectStructureNode(
    domNode: WebwiseCdpDomNode,
    key: string,
    depth: number,
    context: WebwiseStructureBuildContext
  ): WebwisePageStructureNode[] {
    if (context.retainedStructureNodeCount >= this.maximumStructureNodes || depth > this.maximumStructureDepth) {
      return [];
    }

    const tagName = this.getDomTagName(domNode);
    const layout = context.layoutByKey.get(key);
    const accessibility = domNode.backendNodeId
      ? context.accessibilityByBackendNodeId.get(domNode.backendNodeId)
      : undefined;
    const role = this.firstText([accessibility?.role, layout?.role, this.getAttributeValue(domNode.attributes, 'role')]);
    const label = this.firstText([
      accessibility?.name,
      accessibility?.description,
      accessibility?.value,
      layout?.label,
      this.getAttributeValue(domNode.attributes, 'aria-label'),
      this.getAttributeValue(domNode.attributes, 'title'),
      this.getAttributeValue(domNode.attributes, 'placeholder'),
      this.getAttributeValue(domNode.attributes, 'alt')
    ]);
    const visible = layout?.visible ?? (accessibility ? !accessibility.ignored : false);
    const clickable = (layout?.clickable ?? false) || this.isInteractiveNode(tagName, domNode.attributes, role);
    const inViewport = layout?.inViewport ?? false;
    const textLines = this.getNodeTextLines(tagName, clickable, layout, domNode);
    const children = this.collectStructureChildren(domNode, key, depth + 1, context);
    const heading = this.getHeading(tagName, role, label, textLines, children, layout);
    const href = this.firstText([layout?.href, this.getAttributeValue(domNode.attributes, 'href')]);
    const attributes = this.getLightAttributes(domNode.attributes);

    if (!this.shouldRetainNode(tagName, role, label, heading, textLines, clickable, children)) {
      return children;
    }

    context.retainedStructureNodeCount += 1;

    return [
      {
        index: context.nextStructureIndex++,
        key,
        nodeId: domNode.nodeId,
        backendNodeId: domNode.backendNodeId,
        tagName,
        role,
        label,
        heading,
        href,
        depth,
        isVisible: visible,
        isClickable: clickable,
        isInViewport: inViewport,
        rect: layout?.rect,
        attributes,
        textLines,
        children
      }
    ];
  }

  private shouldRetainNode(
    tagName: string,
    role: string | undefined,
    label: string | undefined,
    heading: string | undefined,
    textLines: string[],
    clickable: boolean,
    children: WebwisePageStructureNode[]
  ): boolean {
    if (tagName === 'html' || tagName === 'body') {
      return true;
    }

    return (
      clickable ||
      textLines.length > 0 ||
      Boolean(label) ||
      Boolean(heading) ||
      this.isStructuralTag(tagName) ||
      this.isHeadingTag(tagName) ||
      this.isFormControlTag(tagName) ||
      this.isMeaningfulRole(role) ||
      (children.length > 0 && this.isContainerTag(tagName))
    );
  }

  private getNodeTextLines(
    tagName: string,
    clickable: boolean,
    layout: WebwisePageLayoutFact | undefined,
    domNode: WebwiseCdpDomNode
  ): string[] {
    const ownTextLines = layout?.ownTextLines ?? [];

    if (ownTextLines.length > 0) {
      return this.limitTextLines(ownTextLines).lines;
    }

    if (clickable || this.isTextBearingTag(tagName) || this.isHeadingTag(tagName) || this.isFormControlTag(tagName)) {
      const lines = layout?.textLines.length ? layout.textLines : this.getDomTextLines(domNode);
      return this.limitTextLines(lines.slice(0, 8)).lines;
    }

    return [];
  }

  private toSnapshotElement(node: WebwisePageStructureNode): WebwisePageSnapshotElement {
    return {
      key: node.key,
      nodeId: node.nodeId,
      backendNodeId: node.backendNodeId,
      tagName: node.tagName,
      role: node.role,
      label: node.label,
      heading: node.heading,
      href: node.href,
      depth: node.depth,
      isVisible: node.isVisible,
      isClickable: node.isClickable,
      isInViewport: node.isInViewport,
      rect: node.rect,
      attributes: node.attributes,
      textLines: node.textLines
    };
  }

  private isElementRelevantForMemory(node: WebwisePageStructureNode): boolean {
    return (
      node.isClickable ||
      node.textLines.length > 0 ||
      Boolean(node.label) ||
      Boolean(node.heading) ||
      this.isHeadingTag(node.tagName) ||
      this.isFormControlTag(node.tagName) ||
      this.isMeaningfulRole(node.role)
    );
  }

  private getUncoveredTextLines(rawTextLines: string[], elements: WebwisePageElement[]): string[] {
    const coveredLines = new Set<string>();

    elements.forEach((element: WebwisePageElement): void => {
      element.textLines.forEach((line: string): void => {
        coveredLines.add(this.normalizeComparableText(line));
      });
    });

    return rawTextLines.filter((line: string): boolean => !coveredLines.has(this.normalizeComparableText(line)));
  }

  private limitTextLines(lines: string[]): LimitedTextLines {
    const limitedLines: string[] = [];
    let characterCount = 0;

    for (const line of lines) {
      const normalizedLine = this.normalizeTextLine(line);

      if (!normalizedLine) {
        continue;
      }

      if (
        limitedLines.length >= this.maximumRawTextLines ||
        characterCount + normalizedLine.length > this.maximumRawTextCharacters
      ) {
        return {
          lines: limitedLines,
          truncated: true
        };
      }

      limitedLines.push(normalizedLine);
      characterCount += normalizedLine.length;
    }

    return {
      lines: limitedLines,
      truncated: false
    };
  }

  private withRetainedVectors(analysis: WebwisePageAnalysis, previousAnalysis: WebwisePageAnalysis): WebwisePageAnalysis {
    if (analysis.textHash !== previousAnalysis.textHash) {
      return analysis;
    }

    const vectorByKey = new Map<string, number[]>();

    previousAnalysis.elements.forEach((element: WebwisePageElement): void => {
      if (Array.isArray(element.vector)) {
        vectorByKey.set(element.key, element.vector);
      }
    });

    if (!vectorByKey.size) {
      return analysis;
    }

    let embeddedElementCount = 0;
    const elements = analysis.elements.map((element: WebwisePageElement): WebwisePageElement => {
      const vector = vectorByKey.get(element.key);

      if (!vector) {
        return element;
      }

      embeddedElementCount += 1;

      return {
        ...element,
        vector
      };
    });

    return {
      ...analysis,
      elements,
      memory: {
        ...analysis.memory,
        embeddedElementCount
      }
    };
  }

  private formatStructureTreeForPrompt(nodes: WebwisePageStructureNode[]): string[] {
    const lines: string[] = [];

    this.appendStructureTreeLines(nodes, lines);

    return lines.length ? lines : ['(no retained DOM structure)'];
  }

  private appendStructureTreeLines(nodes: WebwisePageStructureNode[], lines: string[]): void {
    nodes.forEach((node: WebwisePageStructureNode): void => {
      if (lines.length >= this.maximumPromptTreeNodes) {
        return;
      }

      const indent = '  '.repeat(Math.min(node.depth, 8));
      const parts = [
        `${indent}- #${String(node.index)} <${node.tagName}>`,
        node.role ? `role=${node.role}` : '',
        node.isClickable ? 'clickable' : '',
        node.isVisible ? 'visible' : 'hidden',
        node.isInViewport ? 'in-viewport' : 'off-viewport',
        node.label ? `label="${this.truncateForPrompt(node.label, 120)}"` : '',
        node.heading ? `heading="${this.truncateForPrompt(node.heading, 120)}"` : '',
        node.textLines.length ? `text="${this.truncateForPrompt(node.textLines.join(' '), 160)}"` : ''
      ].filter((part: string): boolean => part.length > 0);

      lines.push(parts.join(' | '));
      this.appendStructureTreeLines(node.children, lines);
    });
  }

  private formatElementForPrompt(element: WebwisePageElement): string {
    const parts = [
      `#${String(element.index)}`,
      `<${element.tagName}>`,
      element.role ? `role=${element.role}` : '',
      element.isClickable ? 'clickable' : '',
      element.isVisible === false ? 'hidden' : 'visible',
      element.isInViewport ? 'in-viewport' : 'off-viewport',
      element.label ? `label="${this.truncateForPrompt(element.label, 140)}"` : '',
      element.heading ? `heading="${this.truncateForPrompt(element.heading, 140)}"` : '',
      element.href ? `href="${this.truncateForPrompt(element.href, 180)}"` : '',
      element.rect
        ? `rect=${String(Math.round(element.rect.x))},${String(Math.round(element.rect.y))},${String(
            Math.round(element.rect.width)
          )}x${String(Math.round(element.rect.height))}`
        : ''
    ].filter((part: string): boolean => part.length > 0);
    const text = element.textLines.length
      ? ` | text="${this.truncateForPrompt(element.textLines.join(' '), 220)}"`
      : '';

    return `- ${parts.join(' | ')}${text}`;
  }

  private buildElementHashLine(element: WebwisePageElement): string {
    return [
      element.key,
      element.tagName,
      element.role ?? '',
      element.label ?? '',
      element.heading ?? '',
      element.href ?? '',
      String(element.isVisible ?? false),
      String(element.isClickable ?? false),
      element.textLines.join(' ')
    ].join('|');
  }

  private flattenStructure(nodes: WebwisePageStructureNode[]): WebwisePageStructureNode[] {
    return nodes.flatMap((node: WebwisePageStructureNode): WebwisePageStructureNode[] => [
      node,
      ...this.flattenStructure(node.children)
    ]);
  }

  private toAccessibilityByBackendNodeId(
    accessibilityNodes: WebwiseCdpAccessibilityNode[]
  ): Map<number, WebwiseCdpAccessibilityNode> {
    const nodesByBackendNodeId = new Map<number, WebwiseCdpAccessibilityNode>();

    accessibilityNodes.forEach((node: WebwiseCdpAccessibilityNode): void => {
      if (typeof node.backendDOMNodeId === 'number') {
        nodesByBackendNodeId.set(node.backendDOMNodeId, node);
      }
    });

    return nodesByBackendNodeId;
  }

  private toLayoutByKey(layoutFacts: WebwisePageLayoutFact[]): Map<string, WebwisePageLayoutFact> {
    const factsByKey = new Map<string, WebwisePageLayoutFact>();

    layoutFacts.forEach((fact: WebwisePageLayoutFact): void => {
      factsByKey.set(fact.key, fact);
    });

    return factsByKey;
  }

  private countDomNodes(node: WebwiseCdpDomNode): number {
    return 1 + node.children.reduce((count: number, child: WebwiseCdpDomNode): number => count + this.countDomNodes(child), 0);
  }

  private getHeading(
    tagName: string,
    role: string | undefined,
    label: string | undefined,
    textLines: string[],
    children: WebwisePageStructureNode[],
    layout: WebwisePageLayoutFact | undefined
  ): string | undefined {
    if (layout?.heading) {
      return layout.heading;
    }

    if (this.isHeadingTag(tagName) || role === 'heading') {
      return this.firstText([label, textLines[0]]);
    }

    const childHeading = children.find((child: WebwisePageStructureNode): boolean => Boolean(child.heading));

    return childHeading?.heading;
  }

  private getDomTextLines(node: WebwiseCdpDomNode): string[] {
    if (node.nodeType === 3) {
      return this.splitLines(node.nodeValue);
    }

    return node.children.flatMap((child: WebwiseCdpDomNode): string[] => this.getDomTextLines(child));
  }

  private getDomTagName(node: WebwiseCdpDomNode): string {
    return (node.localName || node.nodeName || '').toLocaleLowerCase();
  }

  private getChildKey(parentKey: string, tagName: string, siblingIndex: number): string {
    if (tagName === 'html') {
      return 'html';
    }

    if (tagName === 'body') {
      return 'body';
    }

    return parentKey ? `${parentKey}/${tagName}:${String(siblingIndex)}` : `${tagName}:${String(siblingIndex)}`;
  }

  private shouldStripTag(tagName: string): boolean {
    return (
      tagName === 'head' ||
      tagName === 'script' ||
      tagName === 'style' ||
      tagName === 'meta' ||
      tagName === 'link' ||
      tagName === 'noscript' ||
      tagName === 'template' ||
      tagName === 'path' ||
      tagName === 'circle' ||
      tagName === 'line' ||
      tagName === 'polyline' ||
      tagName === 'polygon' ||
      tagName === 'defs' ||
      tagName === 'clippath' ||
      tagName === 'mask'
    );
  }

  private isInteractiveNode(tagName: string, attributes: WebwisePageAttribute[], role: string | undefined): boolean {
    const interactiveRoles = new Set<string>([
      'button',
      'link',
      'menuitem',
      'tab',
      'checkbox',
      'radio',
      'switch',
      'combobox',
      'textbox',
      'searchbox',
      'slider',
      'spinbutton',
      'option'
    ]);

    return (
      tagName === 'button' ||
      tagName === 'select' ||
      tagName === 'textarea' ||
      tagName === 'summary' ||
      (tagName === 'a' && Boolean(this.getAttributeValue(attributes, 'href'))) ||
      (tagName === 'input' && this.getAttributeValue(attributes, 'type') !== 'hidden') ||
      Boolean(this.getAttributeValue(attributes, 'onclick')) ||
      Boolean(this.getAttributeValue(attributes, 'tabindex')) ||
      Boolean(role && interactiveRoles.has(role))
    );
  }

  private isStructuralTag(tagName: string): boolean {
    return (
      tagName === 'main' ||
      tagName === 'nav' ||
      tagName === 'header' ||
      tagName === 'footer' ||
      tagName === 'section' ||
      tagName === 'article' ||
      tagName === 'aside' ||
      tagName === 'form' ||
      tagName === 'table' ||
      tagName === 'thead' ||
      tagName === 'tbody' ||
      tagName === 'tr' ||
      tagName === 'ul' ||
      tagName === 'ol' ||
      tagName === 'li' ||
      tagName === 'dialog'
    );
  }

  private isContainerTag(tagName: string): boolean {
    return tagName === 'div' || tagName === 'span' || tagName === 'label' || tagName === 'fieldset';
  }

  private isTextBearingTag(tagName: string): boolean {
    return (
      tagName === 'p' ||
      tagName === 'a' ||
      tagName === 'button' ||
      tagName === 'label' ||
      tagName === 'legend' ||
      tagName === 'figcaption' ||
      tagName === 'td' ||
      tagName === 'th'
    );
  }

  private isHeadingTag(tagName: string): boolean {
    return tagName === 'h1' || tagName === 'h2' || tagName === 'h3' || tagName === 'h4' || tagName === 'h5' || tagName === 'h6';
  }

  private isFormControlTag(tagName: string): boolean {
    return tagName === 'input' || tagName === 'select' || tagName === 'textarea' || tagName === 'option';
  }

  private isMeaningfulRole(role: string | undefined): boolean {
    return Boolean(
      role &&
        role !== 'generic' &&
        role !== 'none' &&
        role !== 'presentation' &&
        role !== 'text' &&
        role !== 'InlineTextBox'
    );
  }

  private toAttributes(values: string[]): WebwisePageAttribute[] {
    const attributes: WebwisePageAttribute[] = [];

    for (let index = 0; index < values.length; index += 2) {
      attributes.push({
        name: values[index] ?? '',
        value: values[index + 1] ?? ''
      });
    }

    return attributes.filter((attribute: WebwisePageAttribute): boolean => attribute.name.length > 0);
  }

  private getLightAttributes(attributes: WebwisePageAttribute[]): WebwisePageAttribute[] {
    const retainedNames = new Set<string>([
      'id',
      'class',
      'name',
      'type',
      'role',
      'href',
      'title',
      'alt',
      'placeholder',
      'aria-label',
      'aria-labelledby',
      'aria-describedby',
      'aria-expanded',
      'aria-selected',
      'aria-checked',
      'aria-disabled',
      'disabled',
      'tabindex',
      'contenteditable'
    ]);

    return attributes
      .filter((attribute: WebwisePageAttribute): boolean => retainedNames.has(attribute.name))
      .map((attribute: WebwisePageAttribute): WebwisePageAttribute => ({
        name: attribute.name,
        value: this.truncateForPrompt(attribute.value, 180)
      }));
  }

  private getAttributeValue(attributes: WebwisePageAttribute[], name: string): string | undefined {
    return attributes.find((attribute: WebwisePageAttribute): boolean => attribute.name === name)?.value;
  }

  private getPageKey(url: string, title: string): string {
    const hashIndex = url.indexOf('#');
    const normalizedUrl = hashIndex >= 0 ? url.slice(0, hashIndex) : url;

    return normalizedUrl || title || 'unknown-page';
  }

  private hashLines(lines: string[]): string {
    const text = lines.join('\n');
    let hash = 5381;

    for (let index = 0; index < text.length; index += 1) {
      hash = (hash * 33) ^ text.charCodeAt(index);
    }

    return (hash >>> 0).toString(16);
  }

  private normalizeTextLine(line: string): string {
    return line.replace(/\s+/g, ' ').trim();
  }

  private normalizeComparableText(line: string): string {
    return this.normalizeTextLine(line).toLocaleLowerCase();
  }

  private splitLines(text: string): string[] {
    return text
      .split(/\n+/)
      .map((line: string): string => this.normalizeTextLine(line))
      .filter((line: string): boolean => line.length > 0);
  }

  private firstText(values: Array<string | undefined>): string | undefined {
    return values.map((value: string | undefined): string => this.normalizeTextLine(value ?? '')).find(Boolean);
  }

  private truncateForPrompt(text: string, maximumLength: number): string {
    const normalizedText = this.normalizeTextLine(text);

    if (normalizedText.length <= maximumLength) {
      return normalizedText;
    }

    return `${normalizedText.slice(0, Math.max(0, maximumLength - 3))}...`;
  }

  private getCommandResultObject(result: CdpCommandResult, commandLabel: string): CdpJsonObject {
    if (result.error) {
      throw new Error(`${commandLabel} failed: ${result.error.message}`);
    }

    if (!this.isCdpJsonObject(result.result)) {
      throw new Error(`${commandLabel} response did not include a result object.`);
    }

    return result.result;
  }

  private getRuntimeResultValue(result: CdpCommandResult): CdpJsonObject | undefined {
    const commandResult = this.getCommandResultObject(result, 'CDP Runtime.evaluate');
    const runtimeResult = commandResult['result'];

    if (!this.isCdpJsonObject(runtimeResult)) {
      return undefined;
    }

    const value = runtimeResult['value'];

    return this.isCdpJsonObject(value) ? value : undefined;
  }

  private getAxValue(value: CdpJsonValue | undefined): string | undefined {
    if (!this.isCdpJsonObject(value)) {
      return undefined;
    }

    const rawValue = value['value'];

    if (typeof rawValue === 'string') {
      return rawValue;
    }

    if (typeof rawValue === 'number' || typeof rawValue === 'boolean') {
      return String(rawValue);
    }

    return undefined;
  }

  private getStringProperty(source: CdpJsonObject, property: string): string | undefined {
    const value = source[property];

    return typeof value === 'string' ? value : undefined;
  }

  private getNumberProperty(source: CdpJsonObject, property: string): number | undefined {
    const value = source[property];

    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
  }

  private getFiniteNumberProperty(source: CdpJsonObject, property: string): number | undefined {
    return this.getNumberProperty(source, property);
  }

  private getBooleanProperty(source: CdpJsonObject, property: string): boolean | undefined {
    const value = source[property];

    return typeof value === 'boolean' ? value : undefined;
  }

  private getStringArrayProperty(source: CdpJsonObject, property: string): string[] {
    const value = source[property];

    if (!Array.isArray(value)) {
      return [];
    }

    return value.filter((item: CdpJsonValue): item is string => typeof item === 'string');
  }

  private getObjectArrayProperty(source: CdpJsonObject, property: string): CdpJsonObject[] {
    const value = source[property];

    if (!Array.isArray(value)) {
      return [];
    }

    return value.filter((item: CdpJsonValue): item is CdpJsonObject => this.isCdpJsonObject(item));
  }

  private isCdpJsonObject(value: CdpJsonValue | undefined): value is CdpJsonObject {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
  }

  private getPageLayoutFactsExpression(): string {
    return `(() => {
      const normalizeText = (text) => String(text || '').replace(/\\s+/g, ' ').trim();
      const splitLines = (text) => String(text || '')
        .split(/\\n+/)
        .map((line) => normalizeText(line))
        .filter(Boolean);
      const documentElement = document.documentElement;
      const body = document.body || documentElement;
      const strippedTags = new Set(['head', 'script', 'style', 'meta', 'link', 'noscript', 'template']);
      const interactiveRoles = new Set([
        'button', 'link', 'menuitem', 'tab', 'checkbox', 'radio', 'switch', 'combobox',
        'textbox', 'searchbox', 'slider', 'spinbutton', 'option'
      ]);
      const viewport = {
        width: Math.max(1, Math.ceil(window.innerWidth || documentElement.clientWidth || 1)),
        height: Math.max(1, Math.ceil(window.innerHeight || documentElement.clientHeight || 1)),
        scrollX: Math.max(0, Math.round(window.scrollX || documentElement.scrollLeft || 0)),
        scrollY: Math.max(0, Math.round(window.scrollY || documentElement.scrollTop || 0))
      };
      const pathFor = (element) => {
        if (element === documentElement) {
          return 'html';
        }
        if (element === body) {
          return 'body';
        }
        const parts = [];
        let current = element;
        while (current && current.nodeType === Node.ELEMENT_NODE && current !== documentElement) {
          if (current === body) {
            parts.unshift('body');
            break;
          }
          const parent = current.parentElement;
          const siblings = parent ? Array.from(parent.children).filter((child) => child.tagName === current.tagName) : [];
          const index = siblings.indexOf(current);
          parts.unshift(current.tagName.toLowerCase() + ':' + Math.max(0, index));
          current = parent;
        }
        return parts.join('/');
      };
      const isVisibleElement = (element, rect, style) => {
        if (!element || element.nodeType !== Node.ELEMENT_NODE) {
          return false;
        }
        if (element.hidden || element.getAttribute('aria-hidden') === 'true') {
          return false;
        }
        if (!style || style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse') {
          return false;
        }
        if (Number(style.opacity) === 0) {
          return false;
        }
        if (element === documentElement || element === body) {
          return true;
        }
        return rect.width > 0 && rect.height > 0 && element.getClientRects().length > 0;
      };
      const isInViewport = (rect) =>
        rect.width > 0 &&
        rect.height > 0 &&
        rect.right >= 0 &&
        rect.bottom >= 0 &&
        rect.left <= viewport.width &&
        rect.top <= viewport.height;
      const ownText = (element) =>
        Array.from(element.childNodes || [])
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .flatMap((node) => splitLines(node.textContent || ''));
      const firstText = (values) => values.map((value) => normalizeText(value)).find(Boolean) || '';
      const labelledByText = (element) => {
        const labelledBy = element.getAttribute('aria-labelledby');
        if (!labelledBy) {
          return '';
        }
        return labelledBy
          .split(/\\s+/)
          .map((id) => document.getElementById(id))
          .filter(Boolean)
          .map((node) => node.textContent || '')
          .join(' ');
      };
      const labelFor = (element) =>
        firstText([
          element.getAttribute('aria-label'),
          labelledByText(element),
          element.getAttribute('title'),
          element.getAttribute('placeholder'),
          element.getAttribute('alt'),
          element.value,
          element.innerText,
          element.textContent
        ]);
      const headingFor = (element) => {
        if (/^h[1-6]$/i.test(element.tagName) || element.getAttribute('role') === 'heading') {
          return firstText([element.innerText, element.textContent, labelFor(element)]);
        }
        const heading = element.querySelector('h1,h2,h3,h4,h5,h6,[role="heading"]');
        return heading ? firstText([heading.innerText, heading.textContent, labelFor(heading)]) : '';
      };
      const isClickable = (element, style) => {
        const tagName = element.tagName.toLowerCase();
        const role = element.getAttribute('role') || '';
        const type = element.getAttribute('type') || '';
        return (
          tagName === 'button' ||
          tagName === 'select' ||
          tagName === 'textarea' ||
          tagName === 'summary' ||
          (tagName === 'a' && !!element.getAttribute('href')) ||
          (tagName === 'input' && type !== 'hidden') ||
          interactiveRoles.has(role) ||
          element.hasAttribute('onclick') ||
          element.hasAttribute('jsaction') ||
          element.hasAttribute('contenteditable') ||
          element.tabIndex >= 0 ||
          (!!style && style.cursor === 'pointer')
        );
      };
      const elements = Array.from(documentElement.querySelectorAll('*'))
        .filter((element) => !strippedTags.has(element.tagName.toLowerCase()))
        .map((element) => {
          const rect = element.getBoundingClientRect();
          const style = window.getComputedStyle(element);
          return {
            key: pathFor(element),
            tagName: element.tagName.toLowerCase(),
            role: element.getAttribute('role') || '',
            label: labelFor(element),
            heading: headingFor(element),
            href: element.href || element.getAttribute('href') || '',
            textLines: splitLines(element.innerText || element.textContent || '').slice(0, 40),
            ownTextLines: ownText(element).slice(0, 12),
            visible: isVisibleElement(element, rect, style),
            clickable: isClickable(element, style),
            inViewport: isInViewport(rect),
            rect: {
              x: Math.round(rect.left + viewport.scrollX),
              y: Math.round(rect.top + viewport.scrollY),
              width: Math.round(rect.width),
              height: Math.round(rect.height)
            }
          };
        });
      return {
        url: window.location.href,
        title: document.title || '',
        viewport,
        rawTextLines: splitLines(body.innerText || body.textContent || ''),
        elements
      };
    })()`;
  }
}

interface LimitedTextLines {
  readonly lines: string[];
  readonly truncated: boolean;
}

interface WebwiseCdpDomNode {
  readonly nodeId?: number;
  readonly backendNodeId?: number;
  readonly nodeType: number;
  readonly nodeName: string;
  readonly localName: string;
  readonly nodeValue: string;
  readonly attributes: WebwisePageAttribute[];
  readonly children: WebwiseCdpDomNode[];
}

interface WebwiseCdpAccessibilityNode {
  readonly nodeId: string;
  readonly backendDOMNodeId?: number;
  readonly ignored: boolean;
  readonly role?: string;
  readonly name?: string;
  readonly description?: string;
  readonly value?: string;
}

interface WebwisePageLayoutSnapshot {
  readonly url: string;
  readonly title: string;
  readonly viewport: WebwisePageViewport;
  readonly rawTextLines: string[];
  readonly elements: WebwisePageLayoutFact[];
}

interface WebwisePageLayoutFact {
  readonly key: string;
  readonly tagName: string;
  readonly role?: string;
  readonly label?: string;
  readonly heading?: string;
  readonly href?: string;
  readonly textLines: string[];
  readonly ownTextLines: string[];
  readonly visible: boolean;
  readonly clickable: boolean;
  readonly inViewport: boolean;
  readonly rect?: WebwisePageRect;
}

interface WebwiseStructureBuildContext {
  readonly accessibilityByBackendNodeId: Map<number, WebwiseCdpAccessibilityNode>;
  readonly layoutByKey: Map<string, WebwisePageLayoutFact>;
  nextStructureIndex: number;
  retainedStructureNodeCount: number;
}
