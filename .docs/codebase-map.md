# Codebase Map

Use this map to find the right files quickly before loading broad context. Exclude `node_modules/`, `dist/`, `.npm-cache/`, and generated cache folders from searches.

## Fast Search

Prefer `rg` when available:

```bash
rg --files -g '!node_modules' -g '!dist' -g '!.npm-cache'
rg "BrowserStream|CdpService|ResizeObserver|setDeviceMetricsOverride|Browser.setWindowBounds" backend/src frontend/src launcher
```

In this Windows sandbox, `rg.exe` may fail with `Odmowa dostepu`. Use PowerShell fallback:

```powershell
Get-ChildItem -Recurse -File backend\src,frontend\src,launcher
Get-ChildItem -Recurse -File backend\src,frontend\src,launcher | Select-String -Pattern "BrowserStream|CdpService|ResizeObserver|setDeviceMetricsOverride|Browser.setWindowBounds"
```

## Main Areas

- `launcher/start.js` - dependency-free CommonJS dashboard. Owns backend, frontend, Git status, logs, and dedicated Chrome CDP process lifecycle.
- `backend/src/main.ts` - Nest bootstrap, Swagger setup, and HTTP server startup.
- `backend/src/app.module.ts` - root Nest module wiring.
- `backend/src/health/` - health API and non-mutating CDP reachability checks.
- `backend/src/webwise-agent/` - local Webwise Agent API. Posts non-streaming chat turns to Ollama by default at `127.0.0.1:11434` with model `gemma4:e2b`; preloads and keeps the configured model resident with `keep_alive: -1`; `WebwiseAgentMessagesService` normalizes chat context and keeps only the current retained screenshot; `WebwiseAgentService` exposes `analyze_current_page`, CDP-backed tab/address tools, screencast-equivalent browser input/viewport tools routed through `BrowserStreamService`, cached `WEBWISE_ACTIVE_PAGE_KNOWLEDGE_BASE`, exact text matches, semantic element matches, and `LINK_CANDIDATES`; `WebwisePageAnalyzerService` builds the page map from CDP DOM plus Accessibility plus layout facts; `WebwisePageMemoryWatcherService` refreshes only changed page targets from CDP events; maps Ollama token counts onto assistant `tokenUsage` and tool traces onto assistant `toolCalls`.
- `backend/src/cdp/` - raw CDP boundary. Keep HTTP discovery, WebSocket command sessions, active page target state, browser tab/address commands, long-lived typed page-event observers, and typed protocol models here.
- `backend/src/browser-stream/` - page target discovery, active target/tab metadata, screencast session, frontend stream WebSocket, client-driven viewport resizing, physical Chrome window bounds correction, and browser input dispatch.
- `frontend/src/app/` - Angular standalone app shell, services, UI-only models, browser stream state, synthetic read-only browser chrome, browser-view rendering, and the main-header Webwise analyzer modal.
- `frontend/src/app/webwise-agent/` - right-panel Angular Webwise Agent component, service, frontend-only chat models, and chat viewport behavior.
- `frontend/src/app/api/models/` - generated or contract-shaped API models. Prefer generated OpenAPI models when schema generation is in place.
- `.docs/` - durable human/project memory.
- `skills/` - reusable project workflows for future agents.

## Pattern Anchors

- Observable-only flows: search `Observable<`, `Subject<`, `BehaviorSubject<`, `defer(`, `from(`, `switchMap`, `map`, `tap`, and `catchError`.
- CDP JSON typing: search `CdpJson`, `CdpCommand`, `CdpTarget`, and `CdpVersion`.
- Browser stream and control: search `Page.startScreencast`, `Page.screencastFrameAck`, `Emulation.setDeviceMetricsOverride`, `Browser.getWindowForTarget`, `Browser.setWindowBounds`, `Target.activateTarget`, `Target.createTarget`, `Target.closeTarget`, `Page.navigate`, `Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`, `activePageTargetId`, `browser-stream`, and `dispatchBrowserInput`.
- Webwise Agent: search `webwise-agent`, `WebwiseAgentService`, `WebwiseAgentMessagesService`, `WebwisePageAnalyzerService`, `WebwisePageMemoryWatcherService`, `analyze_current_page`, `list_browser_tabs`, `navigate_browser`, `open_browser_tab`, `switch_browser_tab`, `close_browser_tab`, `move_browser_mouse`, `click_browser_mouse`, `drag_browser_mouse`, `scroll_browser`, `type_browser_text`, `press_browser_key`, `set_browser_viewport`, `dispatch_browser_input`, `dispatchInputSequence`, `analyzeCurrentPageFromScreenshot`, `WEBWISE_ACTIVE_PAGE_KNOWLEDGE_BASE`, `WEBWISE_RELEVANT_PAGE_MEMORY`, `LINK_CANDIDATES`, `fullAnalysisCache`, `WEBWISE_PAGE_MAP`, `page-analysis`, `analysis-modal`, `DOM.getDocument`, `Accessibility.getFullAXTree`, `observeTargetEvents`, `CdpSocketMessage`, `captureViewportScreenshot`, `captureFullPageScreenshot`, `captureFullPageScreenshotSet`, `Page.getLayoutMetrics`, `Page.captureScreenshot`, `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_EMBED_MODEL`, `WEBWISE_RELEVANT_PAGE_MEMORY_COUNT`, `WEBWISE_EXACT_PAGE_MATCH_COUNT`, `WEBWISE_LINK_CANDIDATE_COUNT`, `/api/chat`, `/api/generate`, `/api/embed`, `keep_alive`, `onModuleInit`, `tokenUsage`, `toolCalls`, `tool-activity`, `prompt_eval_count`, `eval_count`, and `gemma4:e2b`.
- Webwise chat scroll: search `message-log`, `message-log-shell`, `showScrollToBottomSubject`, `autoScrollEnabled`, and `scrollToBottom`.
- Frontend container measurement and shell layout: search `ResizeObserver`, `viewport`, `browser-view`, `browser-chrome`, `browser-tab-strip`, `browser-address-field`, `columns-container`, `browser-meta`, `webwise-agent-column`, and `getSystemTone`.
  For viewport-sized pages, keep the height chain explicit from `html`/`body`/`app-root` through `.shell` and set `min-height: 0` plus `overflow: hidden` on grid/flex parents so inner panels such as Webwise chat own their scrolling.
- Launcher process handling: search `spawn`, `npm-cli.js`, `CHROME_PATH`, `CDP_PORT`, `stripAnsi`, `appendLog`, `restartAll`, `data-global-action`, `formatLogTime`, and `getDisplayLines`.

## Consistency Rules

- Read the nearest existing module/component/service before adding a new pattern.
- Keep backend features as Nest modules with controller/service boundaries.
- Keep Angular data logic in services and expose typed `Observable` state to components.
- Keep launcher code dependency-free and in Node built-ins.
- Do not introduce Puppeteer, Playwright, Selenium, or MCP browser automation into the app control layer.
