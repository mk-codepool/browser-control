# Project Instructions

Follow these rules when working in this repository.

## Engineering Principles

- Use good engineering practices by default.
- Keep solutions simple and focused; apply KISS.
- Follow SOLID principles where they fit the problem without adding unnecessary abstraction.
- Avoid duplication; apply DRY while preserving readability and clear ownership.

## Layout

- `.docs/` contains human-only project documentation.
- `skills/` contains human-only Antigravity/Codex skills and references.
- `AGENTS.md` is human/Antigravity/Codex guidance
- `frontend/` contains the latest Angular frontend.
- `backend/` contains the NestJS backend.
- `launcher/` contains the local launcher dashboard entrypoint.

## Agent Knowledge Updates

When the user asks to update project memory, update session knowledge, run an after-work update, or invokes a matching slash prompt, use `skills/session-memory-update/SKILL.md`.

- Let the agent decide what needs updating; do not require the user to name files.
- Prefer updating existing durable knowledge over adding new files.
- Keep updates concise and reusable; do not store chat transcripts, temporary plans, or one-off implementation details.
- Use `AGENTS.md` only for stable rules every future agent must obey.
- Use `.docs/` for architecture decisions, codebase maps, troubleshooting, setup, and durable project facts.
- Use `skills/` for repeatable workflows that should make future agents faster or more consistent.
- Prefer tests or typed contracts over prose when the knowledge is executable behavior.

## Frontend

- Use the latest Angular.
- Use standalone components.
- Keep data logic in services.
- Use RxJS `Observable` flows only.
- Do not use `async` / `await`.
- Convert framework or library Promises to Observables at boundaries.
- Type everything explicitly where practical.
- Do not use `any` or `unknown`.
- Define frontend models as interfaces in `.model.ts` files.
- Use generated OpenAPI models from the backend wherever possible.
- Create frontend-only models only for purely frontend-specific state.

Each component should use colocated files:

- `*.component.ts`
- `*.component.html`
- `*.component.scss`
- `*.service.ts`

## Frontend Style

- Use a simple futuristic, low-contrast visual style.
- Prefer flat dark UI surfaces: avoid outline borders for layout separation; use soft shadows and slightly lighter container backgrounds for hierarchy and state.
- Prefer soft shadows, compact spacing, small margins, and small padding.
- Prefer small icon buttons with text tooltips.
- Use smooth, pleasant animations.
- Keep GUI elements consistent across the app.
- Put shared styling in common styles and keep custom component styles minimal.

## Backend

- Use NestJS.
- Use modular architecture.
- Each module should expose a representative API controller.
- Keep business logic in services.
- Use RxJS `Observable` flows only.
- Do not use `async` / `await`.
- Convert framework or library Promises to Observables at boundaries.
- Type everything explicitly where practical.
- Do not use `any` or `unknown`.

## Browser Control / CDP

- Browser control is built on raw Chrome DevTools Protocol (CDP), not Puppeteer, Playwright, Selenium, or MCP browser automation.
- Keep CDP integration in a dedicated backend module. Other backend modules should depend on the exported CDP service instead of opening their own browser connections.
- Use Node built-ins for CDP transport where possible: `fetch` for HTTP CDP endpoints and `WebSocket` for CDP command sessions.
- Keep CDP APIs typed with explicit JSON union models. Do not use `any` or `unknown`.
- Keep backend CDP logic Observable-only. Convert Promise-based platform APIs to RxJS `Observable` flows at the boundary.
- Treat the launcher-owned Chrome instance as dedicated app infrastructure, not a user's normal browser profile.
- Bind CDP to localhost only by default: `127.0.0.1:9222`.
- Use a separate Chrome user data directory for the dedicated CDP profile.
- Prefer privacy-reducing and background-noise-reducing Chrome flags for the dedicated CDP instance, including disabling sync, first-run prompts, background networking, component updates, and server-side autofill communication.
- Include Chrome background/occlusion throttling reduction flags so the dedicated browser remains controllable and render-active when covered by other windows.
- Health checks may probe `/json/version`, but should not open tabs, navigate, or mutate browser state.
- For screencast display, treat the frontend container, screencast image, and browser viewport as separate coordinate spaces.
- CDP screencast does not include native Chrome tabs, toolbar, or address bar. Render synthetic browser chrome in the frontend when needed, and keep `#browserView` as the actual page viewport and input-mapping surface.
- The controlled browser viewport should be resized from the measured frontend browser-view container dimensions using CDP `Emulation.setDeviceMetricsOverride` with `deviceScaleFactor: 1` unless a feature explicitly needs HiDPI emulation.
- The frontend should report browser-view container size changes through a debounced `ResizeObserver` flow and keep this data flow typed and Observable-based.
- The backend should keep the latest frontend-requested viewport as authoritative and reapply it when screencast metadata reports that the controlled browser dimensions drifted, such as after a manual Chrome window resize.
- The backend should also keep the dedicated visible Chrome window large enough for the requested viewport using CDP browser-window bounds commands; viewport emulation alone can leave screencast frames clipped when the physical Chrome window is manually shrunk.
- Render screencast frames without stretching; preserve aspect ratio and map future pointer input through the actual rendered frame rectangle.

## API

- Use Swagger/OpenAPI.
- Keep DTOs explicit and documented.
- Generate frontend API clients and models from the backend OpenAPI schema.
- The frontend should use generated OpenAPI models by default.

## Execution

- Build, lint, test, and type-check the project when useful.
- Use Node.js tooling for project automation and validation helpers.
- Do not add Python scripts or Python-based project tooling unless the user explicitly requests it.
- Never run the app, launcher, frontend dev server, backend dev server, or any long-running local server process.
- The user starts and runs the app manually.

## Launcher

The launcher starts with:

```bash
node launcher/start.js
```

It should provide a dashboard that starts frontend and backend dev servers and shows Git status.

Launcher implementation rules:

- Keep `launcher/start.js` dependency-free CommonJS using Node built-ins.
- On Windows, do not spawn `npm.cmd` directly. Prefer `node <node-install>/node_modules/npm/bin/npm-cli.js ...` when that file exists; direct `npm.cmd` spawning can fail with `spawn EINVAL`.
- Before starting frontend or backend, check whether dependencies should be installed. Run `npm install` when `node_modules` is missing, the lock/install marker is missing, or `package.json` is newer than the install marker.
- Stream dependency install and dev-server logs into the matching dashboard console.
- Strip ANSI escape sequences before storing, rendering, or copying logs.
- Render console logs incrementally. Do not replace the full console DOM on every refresh because it breaks cursor text selection.
- Do not refresh a console while the user has an active selection inside it.
- Avoid page-level and console-level horizontal scrolling. Use wrapping, `min-width: 0`, and viewport-constrained tooltips.
- Dashboard controls should be compact icon buttons with text tooltips.
- The dashboard may auto-open in the browser after the HTTP server starts, but support `LAUNCHER_OPEN=0` for terminal-only startup.
- The launcher should own the dedicated visible Chrome CDP process alongside backend and frontend controls.
- Resolve Chrome from `CHROME_PATH`, then common Chrome install locations, then common Edge fallback locations.
- Start Chrome with CDP exposed on localhost, a dedicated profile, and privacy/background-noise reduction flags.
