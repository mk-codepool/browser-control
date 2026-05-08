# Launcher Notes

The launcher entrypoint is `launcher/start.js` and should stay dependency-free CommonJS.

Technical constraints learned from the current Windows dashboard:

- Spawn npm through Node's npm CLI script when available:

```bash
node "<node-install>/node_modules/npm/bin/npm-cli.js" <args>
```

Directly spawning `npm.cmd` can fail with `spawn EINVAL`.

- On startup, check each app workspace before starting dev servers. Run `npm install` when `node_modules` is missing, when the lock/install marker is missing, or when `package.json` is newer than the install marker.
- Stream install and dev-server output to the matching app console.
- Strip ANSI escape sequences from logs before storing, rendering, or copying them.
- Render logs incrementally. Replacing the console DOM on every refresh breaks drag selection and can cause the browser to select too much text.
- Skip visual console refreshes while the user's active selection intersects that console.
- Keep dashboard timestamps compact as `HH:mm:ss`. Backend Nest `LOG [Source]` lines are rendered as split display rows with repeated timestamps while preserving the raw copied log text.
- Restart actions clear that app's previous logs before starting a new run. Header-level start/stop/restart-all controls should fan out through the same app lifecycle functions as individual app buttons.
- Keep the dashboard full width without horizontal page or console scroll. Use `min-width: 0`, wrapping, and viewport-constrained tooltips.
- Use icon-only action buttons with hover tooltips for compact controls.
- Open the dashboard only after the HTTP server is listening. Support `LAUNCHER_OPEN=0` to disable browser launch.

## Dedicated Chrome

- The launcher owns a dedicated visible Chrome process for CDP browser control.
- Chrome starts with backend and frontend during normal launcher startup.
- The frontend browser view streams the currently available debuggable page target from this dedicated Chrome instance.
- Chrome controls should use the same dashboard app lifecycle pattern: start, stop, restart, log display, and copy logs.
- CDP should bind to localhost by default with `--remote-debugging-address=127.0.0.1` and `--remote-debugging-port=9222`.
- Use a dedicated user data directory, defaulting to `C:\tmp\browser-control-chrome-profile`.
- Resolve the executable from `CHROME_PATH`, then common Chrome install paths, then common Edge install paths as fallback.
- Keep Chrome startup dependency-free and use Node built-ins only.
- Use privacy/background-noise reduction flags for this dedicated profile:
  - `--disable-background-networking`
  - `--disable-background-timer-throttling`
  - `--disable-backgrounding-occluded-windows`
  - `--disable-component-update`
  - `--disable-features=OptimizationHints,AutofillServerCommunication`
  - `--disable-renderer-backgrounding`
  - `--disable-sync`
  - `--metrics-recording-only`
  - `--no-default-browser-check`
  - `--no-first-run`

These flags reduce Google/background traffic, startup prompts, and renderer throttling when the dedicated Chrome window is covered. They also disable sync, component refreshes during the session, server-side autofill communication, and some Chrome optimization hints.

## Browser Stream Expectations

- The launcher-owned Chrome process is app infrastructure. Do not point screencast/control code at the user's normal browser profile.
- The backend stream discovers page targets through Chrome CDP `/json/list`.
- The stream needs at least one debuggable `page` target. A missing page target should be reported as stream unavailable; health checks must not create tabs to fix it.
- Keep the Chrome process visible while working on screencast and future input forwarding so local behavior is inspectable.
- Browser control should not depend on OS focus. Use CDP `Input.*`, `Target.*`, and `Page.*` commands so covered-but-not-minimized Chrome windows remain controllable.
