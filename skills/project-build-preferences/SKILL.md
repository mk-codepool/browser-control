---
name: project-build-preferences
description: Use this workflow skill when scaffolding or materially changing the user's preferred project structure, including Angular standalone frontend work, NestJS modular backend work, browser-control/CDP work, launcher dashboard work, Swagger/OpenAPI generation, generated frontend API clients, or enforcing the frontend/backend/launcher/.docs layout with RxJS Observable-only code, KISS, SOLID, DRY, and good engineering practices.
---

# Project Build Preferences

Use this skill for workflow-level changes. Treat repo-level `AGENTS.md` as the always-on source of coding rules when it exists.

## Workflow

1. Check whether the repository has `AGENTS.md`; follow it as the baseline rules.
2. Preserve or create the preferred top-level layout.
3. Choose the relevant workflow below.
4. Keep all data flow Observable-based.
5. Type everything explicitly where practical.
6. Do not use `any` or `unknown`.
7. Use good engineering practices by default: keep solutions simple, apply SOLID where it fits, and avoid duplication without obscuring intent.
8. Update `.docs/` when adding a new convention, setup step, or architecture decision.

## Engineering Principles

- Use good engineering practices by default.
- Keep solutions simple and focused; apply KISS.
- Follow SOLID principles where they fit the problem without adding unnecessary abstraction.
- Avoid duplication; apply DRY while preserving readability and clear ownership.

## Preferred Layout

- `.docs/` for project documentation, architecture notes, setup guides, API notes, and decisions.
- `frontend/` for the latest Angular frontend.
- `backend/` for the NestJS backend.
- `launcher/` for the local project launching dashboard.

## Scaffold Preferred Project

When creating a new project structure:

- Create `.docs/`, `frontend/`, `backend/`, and `launcher/`.
- Scaffold `frontend/` as the latest Angular app with standalone components.
- Scaffold `backend/` as a NestJS app with modular structure.
- Create `launcher/start.js` as the launcher entrypoint.
- Document setup and run commands in `.docs/`.

## Add Angular Frontend Work

Use standalone components.

- Put presentation and interaction wiring in the component.
- Put data access, reactive state, and orchestration in the component service.
- Use RxJS `Observable` flows only.
- Do not use `async` / `await`.
- Convert required framework/library Promises to Observables at the boundary.
- Type everything explicitly where practical.
- Do not use `any` or `unknown`.
- Define frontend-only models as TypeScript interfaces in `.model.ts` files.
- Prefer generated OpenAPI models for API data.
- Keep `import 'zone.js';` at the top of `frontend/src/main.ts` while the app uses Zone change detection.
- For browser stream state, keep WebSocket wiring and state reduction in services and expose typed `Observable` state to components.

Use this colocated component structure:

- `component-name.component.ts`
- `component-name.component.html`
- `component-name.component.scss`
- `component-name.service.ts`

Apply the visual style:

- Simple futuristic UI.
- Low contrast.
- Soft shadows.
- Small margins and padding.
- Small icon buttons with text tooltips.
- Smooth, pleasant animations.
- Consistent GUI elements.
- Shared/common styles first, minimal component-specific styles.

## Add NestJS Backend Work

Use modular NestJS architecture.

- Add a feature module for each coherent backend feature.
- Give each module a representative API controller.
- Keep business logic in services.
- Use DTOs for API input and output.
- Use Swagger/OpenAPI decorators where useful.
- Use RxJS `Observable` flows only.
- Do not use `async` / `await`.
- Convert required framework/library Promises to Observables at the boundary.
- Type everything explicitly where practical.
- Do not use `any` or `unknown`.

## Add Browser Control / CDP Work

Use the backend CDP module as the boundary for Chrome DevTools Protocol access.

- Keep low-level CDP discovery and shared protocol helpers in `backend/src/cdp`.
- Keep live page viewing in `backend/src/browser-stream`.
- Other modules should depend on exported CDP services instead of opening their own CDP HTTP or WebSocket clients.
- Use `fetch` for CDP HTTP discovery endpoints such as `/json/version` and `/json/list`.
- Use raw `WebSocket` JSON messages for CDP command sessions.
- Keep CDP models explicit with JSON union types.
- Health checks may probe `/json/version`, but must not mutate browser state.
- Page features such as screencast should discover page targets through `/json/list`.
- For screencast, start with `Page.startScreencast`, acknowledge every `Page.screencastFrame` with `Page.screencastFrameAck`, and stop with `Page.stopScreencast` during cleanup.
- For screencast resolution, resize the controlled browser viewport from the measured frontend browser-view container dimensions. Use frontend `ResizeObserver` data, debounce changes through an Observable flow, and apply the result with CDP `Emulation.setDeviceMetricsOverride`.
- Prefer `deviceScaleFactor: 1` for the controlled browser stream unless a feature explicitly needs HiDPI emulation.
- Keep the latest frontend-requested viewport authoritative on the backend. During active screencast sessions, compare frame metadata dimensions against that requested size and reapply device metrics when Chrome drifts after manual window resizing.
- Keep the dedicated visible Chrome window large enough for the requested viewport with CDP `Browser.getWindowForTarget` and `Browser.setWindowBounds`; otherwise very small manual Chrome window sizes can clip screencast frames even when emulation metrics are correct.
- Treat the frontend container, rendered frame, and browser viewport as separate coordinate spaces. Preserve frame aspect ratio and map pointer input through the actual rendered frame rectangle.
- Do not use Puppeteer, Playwright, Selenium, or MCP browser automation as the app browser-control layer.
- Frontend stream consumers should use typed RxJS `Observable` state and frontend-only `.model.ts` interfaces for UI stream state.

## Add OpenAPI Generation

- Configure Swagger/OpenAPI in the backend.
- Generate frontend API clients and models from the backend OpenAPI schema.
- Make frontend services consume generated clients/models for backend API data.
- Create custom frontend `.model.ts` interfaces only for UI-only state.

## Add Launcher Work

Make the launcher start with:

```bash
node launcher/start.js
```

Build or update it as a local dashboard that:

- Starts the frontend in default dev mode.
- Starts the backend in default dev mode.
- Owns a dedicated visible Chrome process for CDP browser control.
- Shows Git status.
- Acts as the central development dashboard.
- Uses dependency-free CommonJS and Node built-ins in `launcher/start.js`.
- Opens the dashboard after the HTTP server is listening, with `LAUNCHER_OPEN=0` disabling browser launch.
- Checks frontend/backend dependency state before app start and runs `npm install` when needed.
- Uses Node's npm CLI script on Windows instead of spawning `npm.cmd` directly, because direct `npm.cmd` spawning can fail with `spawn EINVAL`.
- Streams install and dev-server output into per-app consoles.
- Strips ANSI escape sequences before storing, rendering, or copying log output.
- Renders logs incrementally and avoids replacing console DOM while the user is selecting text.
- Prevents horizontal page or console scrolling with wrapping, `min-width: 0`, and constrained tooltips.
- Uses compact icon-only dashboard buttons with hover tooltips.
- Starts Chrome with localhost CDP, a dedicated user data directory, and privacy/background-noise reduction flags.
