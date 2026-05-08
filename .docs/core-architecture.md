# Core Architecture

## Decision

The local development start command is:

```bash
node launcher/start.js
```

`launcher/start.js` is a dependency-free CommonJS dashboard. It starts the frontend and backend dev scripts, starts a dedicated visible Chrome instance exposed through CDP, streams recent process logs, and shows Git status.

Browser control uses raw Chrome DevTools Protocol directly. The project does not use Puppeteer, Playwright, Selenium, or MCP browser automation as the control layer.

## Shape

- `launcher/` - local dashboard entrypoint.
- `backend/` - NestJS API workspace, including the shared CDP module.
- `frontend/` - Angular workspace.
- `.docs/`, `skills/`, and `AGENTS.md` - human-only guidance outside the agent environment.

## Runtime

The backend exposes `GET /api/health` and Swagger docs at `/api/docs`. Health includes backend status and Chrome CDP reachability.

Browser viewing is exposed separately:

- `GET /api/browser-stream/status` reports whether a debuggable page target is available and returns the browser stream WebSocket endpoint.
- `POST /api/browser-stream/viewport` resizes the controlled browser viewport to the measured frontend browser-view container dimensions.
- `POST /api/browser-stream/input` dispatches frontend mouse, wheel, and keyboard events to the controlled browser viewport.
- `WS /api/browser-stream/ws` streams Chrome screencast frames to the frontend as JSON messages containing data URLs, frame metadata, active target metadata, and the current tab list.

Webwise Agent is exposed separately:

- `POST /api/webwise-agent/messages` sends the current chat history to the local Webwise Agent.
- `POST /api/webwise-agent/screenshot` captures the full scrollable page screenshot attached to Webwise chat turns. This is a CDP page-target capture path, separate from live screencast frames: it pauses browser-stream viewport correction, measures page size with `Page.getLayoutMetrics`, temporarily expands `Emulation.setDeviceMetricsOverride`, captures with `Page.captureScreenshot`, then restores the prior viewport. Keep screenshot capture off `Runtime.evaluate`; complex pages can time out page JS evaluation.
- `POST /api/webwise-agent/page-analysis` returns the current `WebwisePageAnalysis` shape used by the agent tool. The main frontend header includes an analyzer button that opens this object in a full-viewport modal.
- `WebwiseAgentModule` uses local Ollama by default at `http://127.0.0.1:11434/api/chat` with model `gemma4:e2b`. Override with `OLLAMA_BASE_URL` and `OLLAMA_MODEL`.
- `WebwiseAgentService` preloads the configured Ollama model on Nest module init with `keep_alive: -1`, sends chat requests with the same keep-alive setting, and unloads the model on application shutdown with `keep_alive: 0`. Keep this tied to the configured default model rather than hardcoding a separate preload model.
- `WebwiseAgentService` exposes the progressive `analyze_current_page` Ollama tool. `analyze_current_page` captures the current viewport screenshot for visual state, builds or refreshes a full-page CDP DOM plus Accessibility map, embeds retained page elements, and attaches the viewport image plus structured page map to the tool result. Keep viewport visual analysis and whole-page structural awareness separate.
- `WebwisePageAnalyzerService` owns memory/cache updates and prompt formatting for `WebwisePageAnalysis`. The default analysis source is CDP-based: `DOM.getDocument` for the page tree, `Accessibility.getFullAXTree` for roles/names, and a bounded `Runtime.evaluate` layout pass for rendered text, rectangles, visibility, clickability, in-viewport state, and href-bearing layout facts. Strip `head`, `script`, `style`, `meta`, `link`, `template`, and similar non-content nodes from the lightweight tree.
- `WebwisePageMemoryWatcherService` watches every page target returned by `/json/list`. It opens raw CDP event sockets through `CdpService.observeTargetEvents`, enables `Page`, `DOM`, `Runtime`, and `Accessibility`, and schedules a debounced refresh only for the target whose CDP events changed. Do not move watcher sockets outside the CDP boundary.
- Cached page analysis is active chat context. Before each response, `WebwiseAgentService` injects `WEBWISE_ACTIVE_PAGE_KNOWLEDGE_BASE` when available, then adds `WEBWISE_RELEVANT_PAGE_MEMORY` with exact text matches, semantic element matches, and `LINK_CANDIDATES`. Link answers should come from `LINK_CANDIDATES` or a clearly matching href-bearing element; recent user turns are included in the recall query so pronoun follow-ups keep the topic.
- `WebwiseAgentMessagesService` owns chat context normalization before Ollama calls. Keep only `user` and `assistant` messages in frontend/model conversation context, and keep at most one retained screenshot for inspection.
- The frontend Webwise eye button on the latest assistant response opens the retained screenshot payload as a PNG Blob URL in a new tab. Use it to verify exactly what was sent to the LLM.
- Assistant messages may include `tokenUsage`, derived from Ollama `prompt_eval_count` and `eval_count`, so the frontend can show prompt, response, and total token counts under each agent response.
- Assistant messages may include `toolCalls`, accumulated by `WebwiseAgentService` during a turn. The frontend renders these as `.tool-activity` background rows outside the normal message bubble; preserve them when pruning retained screenshots or normalizing chat state.
- Webwise Agent has CDP-backed browser tools for tab/address control: `list_browser_tabs`, `navigate_browser`, `open_browser_tab`, `switch_browser_tab`, and `close_browser_tab`. It also exposes screencast-equivalent control tools: `move_browser_mouse`, `click_browser_mouse`, `drag_browser_mouse`, `scroll_browser`, `type_browser_text`, `press_browser_key`, `set_browser_viewport`, and raw `dispatch_browser_input`. Tab/address tools mutate Chrome through `CdpService`; input and viewport tools route through `BrowserStreamService` so Webwise shares the same coordinate space and CDP dispatch path as `/api/browser-stream/input` and `/api/browser-stream/viewport`. The synthetic frontend address bar and tab strip are read-only status, not direct UI controls.

The frontend runs on Angular's dev server and proxies `/api` HTTP and WebSocket traffic to `http://localhost:3000`.

The launcher serves its dashboard on `http://localhost:4310` by default. Override with `LAUNCHER_PORT`.

The dedicated Chrome instance listens on `127.0.0.1:9222` by default and uses a separate profile at `C:\tmp\browser-control-chrome-profile`. Override with `CDP_HOST`, `CDP_PORT`, `CDP_VERSION_URL`, and `CHROME_USER_DATA_DIR`.

## CDP Integration

- `CdpModule` is the backend boundary for browser protocol access.
- Other backend modules should call the exported CDP service instead of creating their own CDP HTTP/WebSocket clients.
- Use `fetch` for CDP discovery endpoints such as `/json/version`.
- Use `/json/list` to discover page targets for page-scoped CDP features such as screencast.
- Use raw `WebSocket` JSON messages for CDP commands.
- `CdpService` owns active page target state. Browser stream, input, screenshots, Webwise analysis, and Webwise tab/address tools should resolve the active target through this shared service rather than independently choosing the first `/json/list` entry.
- Long-lived page-event watchers should use `CdpService.observeTargetEvents` with typed `CdpSocketCommand` and `CdpSocketMessage` models.
- Keep CDP commands and responses represented with explicit JSON union types.
- Health probes CDP via `/json/version` only and must remain non-mutating.

## Browser Stream

`BrowserStreamModule` owns the live page-view feature. It depends on `CdpModule` for target discovery and opens a page-target CDP WebSocket only for the active stream session.

Current frame flow:

```text
Dedicated Chrome page target
  -> Page.startScreencast over raw CDP WebSocket
  -> Page.screencastFrame events
  -> Page.screencastFrameAck for every frame
  -> backend /api/browser-stream/ws JSON WebSocket messages
  -> Angular service Observable state
  -> frontend image view
```

The stream uses JPEG frames by default at quality 70. The frontend measures the browser-view container with `ResizeObserver`, debounces size changes, and posts CSS-pixel dimensions to `POST /api/browser-stream/viewport`. The backend stores the latest requested size and applies those dimensions to the page target with `Emulation.setDeviceMetricsOverride` and `deviceScaleFactor: 1`, so the controlled browser viewport matches the app container instead of relying on the Chrome window size.

The latest frontend-requested viewport is authoritative. During streaming, the backend compares screencast frame metadata such as `deviceWidth` and `deviceHeight` against that requested size. If Chrome drifts because the controlled browser window was manually resized, the backend grows the dedicated visible Chrome window with `Browser.getWindowForTarget` and `Browser.setWindowBounds`, then reapplies the requested viewport over the active CDP socket. This avoids clipped screencast frames when the physical Chrome window becomes smaller than the requested viewport.

Browser input uses a separate HTTP command path:

```text
Frontend browser-view pointer/keyboard events
  -> map pointer coordinates through the rendered frame rectangle
  -> POST /api/browser-stream/input
  -> CdpService page-target command
  -> Input.dispatchMouseEvent or Input.dispatchKeyEvent
```

The frontend treats the container, rendered image, and browser viewport as separate coordinate spaces. Frames are rendered without stretching, and pointer input is mapped through the actual rendered frame rectangle so letterboxing or aspect-ratio preservation does not corrupt coordinates. Preserve input event order; press, drag, wheel, and release commands should not be sent concurrently.

The backend sends each frontend client status, error, and frame messages. The frontend renders the newest `data:image/jpeg;base64,...` frame and keeps connection state in RxJS.

CDP screencast captures the page viewport only, not native Chrome UI. The Angular shell renders a synthetic, read-only browser chrome above the screencast: tab cards from browser stream target metadata plus an address field from the active target URL. Keep this synthetic chrome outside `#browserView`; pointer and keyboard mapping should still target only the actual screencast container.

The backend WebSocket endpoint is implemented with Node HTTP upgrade handling and Node built-ins, not Socket.IO. The CDP side also uses raw `WebSocket`; do not add Puppeteer, Playwright, Selenium, or MCP browser automation as the browser-control layer.

## Frontend Runtime

The Angular app uses Zone.js change detection through `provideZoneChangeDetection`, so `frontend/src/main.ts` must import `zone.js` before bootstrapping Angular. Missing this import causes `NG0908` and a blank page with only the global background.

The main Angular shell in `frontend/src/app/app.component.*` uses a compact top bar above a two-column CSS grid. The browser screencast column and compact metadata live beside the right-side `frontend/src/app/webwise-agent/` panel. Keep the `#browserView` element on the actual screencast container because `ResizeObserver`, viewport resizing, focus, and pointer-coordinate mapping all depend on that element.
