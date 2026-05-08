# Project Guidelines

This project follows a split between human-only instructions, reusable skills, and app workspaces.

## Always-On Instructions

`AGENTS.md` is the source of human/Codex repository instructions. App runtime code must not depend on `AGENTS.md`, `.docs/`, or `skills/`.

- `frontend/`, `backend/`, `launcher/`, and `.docs/` layout.
- Angular standalone frontend architecture.
- NestJS modular backend architecture.
- Browser control through raw CDP in the backend `CdpModule`.
- Live browser viewing through the backend `BrowserStreamModule`.
- RxJS `Observable` usage only.
- No `async` / `await`.
- Explicit typing everywhere practical.
- No `any` or `unknown`.
- Generated OpenAPI models for frontend API data.
- Compact, consistent, simple futuristic frontend styling.

## Reusable Skill

`skills/project-build-preferences/` contains the reusable skill package. Use it when a task needs a workflow based on these preferences, for example:

- Scaffold the preferred project structure.
- Add a new Angular standalone component with the expected file layout.
- Add a new NestJS module, controller, service, and DTOs.
- Set up or update Swagger/OpenAPI generation.
- Build or improve the launcher dashboard.

`skills/session-memory-update/` contains the end-of-session knowledge capture workflow. Use it when the user asks to update project memory, reduce future token usage, preserve learned patterns, or keep future agent behavior consistent after work is done.

## Preferred Project Shape

- `.docs/` - human-only documentation and decisions.
- `skills/` - human-only reusable skills.
- `AGENTS.md` - human/Codex guidance, outside the evolving agent runtime.
- `frontend/` - latest Angular app.
- `backend/` - NestJS app.
- `launcher/` - local dashboard started with `node launcher/start.js`.

The launcher should start frontend and backend dev servers and show Git status.

Launcher-specific implementation notes live in `.docs/launcher.md`.

Use Node.js for project automation, validation helpers, and scripts. Do not introduce Python project tooling unless explicitly requested.

## Browser Control Work

- Keep CDP discovery and low-level protocol access in `backend/src/cdp`.
- Put live page-view streaming in `backend/src/browser-stream`.
- Do not open direct CDP connections from unrelated backend modules.
- Do not use Puppeteer, Playwright, Selenium, or MCP browser automation as the app control layer.
- Health checks may read `/json/version`, but they must not open tabs, navigate, or start screencast.
- Page-scoped features should discover page targets through `/json/list`.
- The frontend should consume browser stream state through Angular services and RxJS Observables.
- Browser screencast resolution should follow the measured frontend browser-view container size. Use a debounced `ResizeObserver` flow on the frontend and apply the size with CDP `Emulation.setDeviceMetricsOverride` on the backend.
- Prefer `deviceScaleFactor: 1` for browser stream control unless a feature explicitly needs HiDPI emulation.
- Store the latest frontend-requested viewport on the backend and reapply it when screencast metadata shows the controlled browser dimensions drifted.
- Keep the dedicated visible Chrome window large enough for the requested viewport using CDP browser-window bounds commands. Emulated viewport metrics alone are not enough when a user manually shrinks Chrome until screencast frames clip.
- Preserve screencast aspect ratio in the frontend. Do not stretch frames, and map pointer events through the actual rendered frame rectangle.
