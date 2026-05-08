# Setup

Install dependencies separately for the frontend and backend:

```bash
cd backend
npm install

cd ../frontend
npm install
```

Start the local development dashboard from the repository root:

```bash
node launcher/start.js
```

The launcher opens a dashboard at `http://localhost:4310`, installs frontend/backend dependencies when needed, starts the backend and frontend dev servers, streams their logs, and shows Git status.

To start the launcher without opening a browser:

```bash
LAUNCHER_OPEN=0 node launcher/start.js
```

Default local URLs:

- Frontend: `http://localhost:4200`
- Backend health: `http://localhost:3000/api/health`
- Backend Swagger docs: `http://localhost:3000/api/docs`
- Webwise Agent: `http://localhost:3000/api/webwise-agent/messages`
- Browser stream status: `http://localhost:3000/api/browser-stream/status`
- Browser stream WebSocket: `ws://localhost:3000/api/browser-stream/ws`

The frontend uses the Angular dev-server proxy for both `/api` HTTP calls and `/api` WebSocket upgrades. When testing the live browser view through `http://localhost:4200`, the browser connects to `/api/browser-stream/ws` on the frontend origin and the dev server proxies it to the backend.

Webwise Agent uses local Ollama by default:

- Base URL: `http://127.0.0.1:11434`
- Model: `gemma4:e2b`
- Embed model: `nomic-embed-text`
- Overrides: `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, and `OLLAMA_EMBED_MODEL`
- The backend preloads the configured model and keeps it resident with Ollama `keep_alive: -1` while the backend is running, then unloads it on shutdown. This improves repeat response latency but keeps RAM/VRAM occupied.

Webwise screenshot analysis knobs:

- `WEBWISE_SCREENSHOT_ANALYSIS_CHUNK_HEIGHT` - vertical screenshot chunk height in CSS pixels, default `1200`.
- `WEBWISE_SCREENSHOT_ANALYSIS_MAX_CHUNKS` - maximum visual chunks per page analysis, default `12`.
- `WEBWISE_SCREENSHOT_ANALYSIS_NUM_PREDICT` - Ollama generation budget per chunk, default `2000`.

Angular requires Zone.js for the current app configuration. Keep this import at the top of `frontend/src/main.ts`:

```ts
import 'zone.js';
```

Useful checks:

```bash
cd backend
npm run typecheck
npm run build

cd ../frontend
npm run typecheck
npm run build
```

On Windows PowerShell, if `npm.ps1` is blocked by execution policy, run npm scripts through Node's npm CLI instead of changing machine policy:

```powershell
node "C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js" run typecheck
```
