'use strict';

const { spawn, execFile } = require('node:child_process');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');

const rootDir = path.resolve(__dirname, '..');
const port = Number.parseInt(process.env.LAUNCHER_PORT || '4310', 10);
const npmCliPath = path.join(path.dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js');
const npmCommand = fs.existsSync(npmCliPath) ? process.execPath : process.platform === 'win32' ? 'npm.cmd' : 'npm';
const npmRunArgs = fs.existsSync(npmCliPath) ? [npmCliPath, 'run', 'start'] : ['run', 'start'];
const npmInstallArgs = fs.existsSync(npmCliPath) ? [npmCliPath, 'install'] : ['install'];
const chromeExecutable = resolveChromeExecutable();
const chromeRemoteDebuggingHost = process.env.CDP_HOST || '127.0.0.1';
const chromeRemoteDebuggingPort = process.env.CDP_PORT || '9222';
const chromeUserDataDir = process.env.CHROME_USER_DATA_DIR || 'C:\\tmp\\browser-control-chrome-profile';

const apps = {
  backend: {
    label: 'Backend',
    cwd: path.join(rootDir, 'backend'),
    command: npmCommand,
    args: npmRunArgs,
    url: 'http://localhost:3000/api/health'
  },
  frontend: {
    label: 'Frontend',
    cwd: path.join(rootDir, 'frontend'),
    command: npmCommand,
    args: npmRunArgs,
    url: 'http://localhost:4200'
  },
  chrome: {
    label: 'Chrome',
    cwd: rootDir,
    command: chromeExecutable || '',
    args: [
      `--remote-debugging-address=${chromeRemoteDebuggingHost}`,
      `--remote-debugging-port=${chromeRemoteDebuggingPort}`,
      `--user-data-dir=${chromeUserDataDir}`,
      '--disable-background-networking',
      '--disable-background-timer-throttling',
      '--disable-backgrounding-occluded-windows',
      '--disable-component-update',
      '--disable-features=OptimizationHints,AutofillServerCommunication',
      '--disable-renderer-backgrounding',
      '--disable-sync',
      '--metrics-recording-only',
      '--no-default-browser-check',
      '--no-first-run',
      '--new-window',
      'about:blank'
    ],
    url: `http://${chromeRemoteDebuggingHost}:${chromeRemoteDebuggingPort}/json/version`,
    installDependencies: false,
    windowsHide: false
  }
};

function resolveChromeExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe') : null,
    process.env['ProgramFiles(x86)']
      ? path.join(process.env['ProgramFiles(x86)'], 'Google', 'Chrome', 'Application', 'chrome.exe')
      : null,
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe')
      : null,
    process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : null,
    process.env['ProgramFiles(x86)']
      ? path.join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe')
      : null,
    process.env.LOCALAPPDATA
      ? path.join(process.env.LOCALAPPDATA, 'Microsoft', 'Edge', 'Application', 'msedge.exe')
      : null
  ].filter(Boolean);

  return candidates.find((candidate) => fs.existsSync(candidate)) || null;
}

const state = Object.fromEntries(
  Object.entries(apps).map(([name, app]) => [
    name,
    {
      name,
      label: app.label,
      url: app.url,
      installing: false,
      running: false,
      installStartedAt: null,
      pid: null,
      startedAt: null,
      exitedAt: null,
      exitCode: null,
      logs: [],
      installProcess: null,
      process: null
    }
  ])
);

function appendLog(name, chunk) {
  const appState = state[name];
  const lines = stripAnsi(chunk.toString()).split(/\r?\n/).filter(Boolean);

  lines.forEach((line) => {
    appState.logs.push({
      at: new Date().toISOString(),
      line
    });
  });

  appState.logs = appState.logs.slice(-120);
}

function clearLogs(name) {
  const appState = state[name];

  if (appState) {
    appState.logs = [];
  }
}

function stripAnsi(value) {
  return value.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, '');
}

function snapshot() {
  return Object.fromEntries(
    Object.entries(state).map(([name, appState]) => [
      name,
      {
        name: appState.name,
        label: appState.label,
        url: appState.url,
        installing: appState.installing,
        running: appState.running,
        installStartedAt: appState.installStartedAt,
        pid: appState.pid,
        startedAt: appState.startedAt,
        exitedAt: appState.exitedAt,
        exitCode: appState.exitCode,
        logs: appState.logs.slice(-40)
      }
    ])
  );
}

function startApp(name) {
  const app = apps[name];
  const appState = state[name];

  if (!app || appState.running || appState.installing) {
    return appState;
  }

  if (app.installDependencies !== false && shouldInstall(name, app)) {
    installDependencies(name);
    return appState;
  }

  launchApp(name);
  return appState;
}

function shouldInstall(name, app) {
  const nodeModulesPath = path.join(app.cwd, 'node_modules');
  const packageJsonPath = path.join(app.cwd, 'package.json');
  const packageLockPath = path.join(app.cwd, 'package-lock.json');
  const nodeModulesLockPath = path.join(nodeModulesPath, '.package-lock.json');

  if (!fs.existsSync(nodeModulesPath)) {
    return true;
  }

  if (!fs.existsSync(packageLockPath) && !fs.existsSync(nodeModulesLockPath)) {
    return true;
  }

  const installMarkerPath = fs.existsSync(packageLockPath) ? packageLockPath : nodeModulesLockPath;

  try {
    return fs.statSync(packageJsonPath).mtimeMs > fs.statSync(installMarkerPath).mtimeMs;
  } catch (error) {
    appendLog(name, `Dependency check failed: ${error.message}`);
    return true;
  }
}

function installDependencies(name) {
  const app = apps[name];
  const appState = state[name];

  if (!app || appState.installing || appState.running) {
    return appState;
  }

  appendLog(name, `Installing ${app.label} dependencies with "${npmCommand} ${npmInstallArgs.join(' ')}".`);

  let child;

  try {
    child = spawn(npmCommand, npmInstallArgs, {
      cwd: app.cwd,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true
    });
  } catch (error) {
    appState.installing = false;
    appState.installStartedAt = null;
    appState.exitedAt = new Date().toISOString();
    appendLog(name, `Failed to install ${app.label} dependencies: ${error.message}`);
    return appState;
  }

  appState.installProcess = child;
  appState.installing = true;
  appState.installStartedAt = new Date().toISOString();
  appState.exitedAt = null;
  appState.exitCode = null;

  child.stdout.on('data', (chunk) => appendLog(name, chunk));
  child.stderr.on('data', (chunk) => appendLog(name, chunk));

  child.on('error', (error) => {
    appendLog(name, error.message);
  });

  child.on('exit', (code) => {
    appState.installing = false;
    appState.installProcess = null;

    if (code === 0) {
      appendLog(name, `${app.label} dependencies installed.`);
      launchApp(name);
      return;
    }

    appState.exitedAt = new Date().toISOString();
    appState.exitCode = code;
    appendLog(name, `${app.label} dependency install exited with code ${code ?? 'none'}.`);
  });

  return appState;
}

function launchApp(name) {
  const app = apps[name];
  const appState = state[name];

  if (!app || appState.running || appState.installing) {
    return appState;
  }

  if (!app.command) {
    appState.exitedAt = new Date().toISOString();
    appState.exitCode = null;
    appendLog(name, `${app.label} executable was not found. Set CHROME_PATH to a Chrome or Edge executable.`);
    return appState;
  }

  appendLog(name, `Starting ${app.label} with "${app.command} ${app.args.join(' ')}".`);

  let child;

  try {
    child = spawn(app.command, app.args, {
      cwd: app.cwd,
      env: process.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: app.windowsHide !== false
    });
  } catch (error) {
    appState.running = false;
    appState.pid = null;
    appState.startedAt = null;
    appState.exitedAt = new Date().toISOString();
    appState.exitCode = null;
    appendLog(name, `Failed to start ${app.label}: ${error.message}`);
    return appState;
  }

  appState.process = child;
  appState.running = true;
  appState.pid = child.pid || null;
  appState.startedAt = new Date().toISOString();
  appState.exitedAt = null;
  appState.exitCode = null;

  child.stdout.on('data', (chunk) => appendLog(name, chunk));
  child.stderr.on('data', (chunk) => appendLog(name, chunk));

  child.on('error', (error) => {
    appendLog(name, error.message);
  });

  child.on('exit', (code) => {
    appState.running = false;
    appState.pid = null;
    appState.exitedAt = new Date().toISOString();
    appState.exitCode = code;
    appState.process = null;
    appendLog(name, `${app.label} exited with code ${code ?? 'none'}.`);
  });

  return appState;
}

function stopApp(name) {
  const appState = state[name];

  if (!appState || (!appState.process && !appState.installProcess)) {
    return appState;
  }

  appendLog(name, `Stopping ${appState.label}.`);
  const child = appState.process || appState.installProcess;
  const pid = child.pid || appState.pid;

  if (process.platform === 'win32' && pid) {
    try {
      const killer = spawn('taskkill', ['/pid', String(pid), '/T', '/F'], {
        windowsHide: true
      });

      killer.on('error', (error) => appendLog(name, error.message));
    } catch (error) {
      appendLog(name, error.message);
    }

    return appState;
  }

  child.kill('SIGTERM');
  return appState;
}

function restartApp(name) {
  clearLogs(name);
  stopApp(name);
  setTimeout(() => startApp(name), 750);
  return state[name];
}

function startAll() {
  Object.keys(apps).forEach(startApp);
}

function restartAll() {
  Object.keys(apps).forEach(restartApp);
}

function sendJson(response, statusCode, body) {
  const payload = JSON.stringify(body);
  response.writeHead(statusCode, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload)
  });
  response.end(payload);
}

function sendHtml(response) {
  const payload = renderHtml();
  response.writeHead(200, {
    'content-type': 'text/html; charset=utf-8',
    'content-length': Buffer.byteLength(payload)
  });
  response.end(payload);
}

function handleGitStatus(response) {
  execFile('git', ['status', '--short', '--branch'], { cwd: rootDir }, (error, stdout, stderr) => {
    sendJson(response, error ? 500 : 200, {
      ok: !error,
      status: stdout.trim(),
      error: error ? stderr.trim() || error.message : null
    });
  });
}

function handleAction(request, response, pathname) {
  const match = pathname.match(/^\/api\/apps\/(backend|frontend|chrome|all)\/(start|stop|restart)$/);

  if (!match || request.method !== 'POST') {
    return false;
  }

  const name = match[1];
  const action = match[2];

  if (name === 'all') {
    if (action === 'start') {
      startAll();
    }

    if (action === 'stop') {
      stopAll();
    }

    if (action === 'restart') {
      restartAll();
    }

    sendJson(response, 200, snapshot());
    return true;
  }

  if (action === 'start') {
    startApp(name);
  }

  if (action === 'stop') {
    stopApp(name);
  }

  if (action === 'restart') {
    restartApp(name);
  }

  sendJson(response, 200, snapshot());
  return true;
}

function handleRequest(request, response) {
  const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  if (pathname === '/') {
    sendHtml(response);
    return;
  }

  if (pathname === '/api/status' && request.method === 'GET') {
    sendJson(response, 200, snapshot());
    return;
  }

  if (pathname === '/api/git-status' && request.method === 'GET') {
    handleGitStatus(response);
    return;
  }

  if (handleAction(request, response, pathname)) {
    return;
  }

  sendJson(response, 404, { error: 'Not found' });
}

function renderHtml() {
  return `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>Browser Control Launcher</title>
    <style>
      :root {
        color-scheme: dark;
        font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
        background: #0b0d10;
        color: #d6dde5;
      }

      * { box-sizing: border-box; }

      html {
        overflow-x: hidden;
      }

      body {
        width: 100%;
        min-width: 320px;
        min-height: 100vh;
        margin: 0;
        overflow-x: hidden;
        background: #0b0d10;
      }

      main {
        width: 100%;
        min-height: 100vh;
        padding: 0.65rem;
      }

      header {
        display: flex;
        gap: 1rem;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 0.75rem;
        min-width: 0;
      }

      .header-tools {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        justify-content: end;
        gap: 0.45rem;
        min-width: 0;
      }

      .global-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.4rem;
        justify-content: end;
      }

      h1, h2, p { margin: 0; }

      h1 {
        color: #dfe6ee;
        font-size: 1.05rem;
        font-weight: 600;
      }

      .muted {
        color: #7e8b99;
        font-size: 0.76rem;
        overflow-wrap: anywhere;
      }

      .grid {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 0.65rem;
        min-width: 0;
      }

      section {
        min-width: 0;
        border-radius: 6px;
        background: #11151b;
        box-shadow: 0 0.35rem 1.4rem rgba(0, 0, 0, 0.3);
        padding: 0.65rem;
      }

      section[data-app="backend"] {
        background: #122020;
      }

      section[data-app="frontend"] {
        background: #161d2b;
      }

      section[data-app="chrome"] {
        background: #211d14;
      }

      .app-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 0.75rem;
        margin-bottom: 0.55rem;
        min-width: 0;
      }

      h2 {
        color: #d3dbe4;
        font-size: 0.92rem;
        font-weight: 600;
      }

      .kind {
        margin-top: 0.12rem;
        color: #73808e;
        font-size: 0.72rem;
      }

      .state {
        display: inline-flex;
        align-items: center;
        gap: 0.45rem;
        color: #d4b15c;
        font-size: 0.72rem;
        font-weight: 700;
        text-transform: uppercase;
      }

      .state::before {
        width: 0.6rem;
        height: 0.6rem;
        border-radius: 50%;
        background: currentColor;
        content: "";
      }

      .state.running { color: #70d6c7; }

      .state.installing { color: #8fb7ff; }

      .actions {
        display: flex;
        flex-wrap: wrap;
        gap: 0.4rem;
        margin-bottom: 0.6rem;
      }

      button, a {
        position: relative;
        display: inline-grid;
        width: 2rem;
        min-height: 2rem;
        place-items: center;
        border: 0;
        border-radius: 5px;
        background: #202832;
        color: #c4ccd6;
        font: inherit;
        font-size: 1rem;
        line-height: 1;
        text-decoration: none;
        padding: 0;
        transition: color 160ms ease, transform 160ms ease, background 160ms ease;
      }

      button:hover, a:hover, button:focus-visible, a:focus-visible {
        background: #263d3f;
        color: #effffc;
        transform: translateY(-1px);
      }

      button.copied {
        background: #263d3f;
        color: #70d6c7;
      }

      [data-tooltip]::after {
        position: absolute;
        z-index: 5;
        bottom: calc(100% + 0.45rem);
        left: 50%;
        max-width: min(12rem, calc(100vw - 1rem));
        transform: translateX(-50%) translateY(0.15rem);
        border-radius: 5px;
        background: #1a2028;
        box-shadow: 0 0.35rem 1rem rgba(0, 0, 0, 0.34);
        color: #d7e1ea;
        content: attr(data-tooltip);
        font-size: 0.72rem;
        line-height: 1.2;
        opacity: 0;
        padding: 0.32rem 0.45rem;
        pointer-events: none;
        transition: opacity 120ms ease, transform 120ms ease;
        white-space: normal;
      }

      [data-tooltip]:hover::after,
      [data-tooltip]:focus-visible::after {
        opacity: 1;
        transform: translateX(-50%) translateY(0);
      }

      .console {
        height: clamp(18rem, 54vh, 46rem);
        margin: 0;
        overflow-x: hidden;
        overflow-y: auto;
        border-radius: 5px;
        background: #0a0d12;
        color: #b8c5d2;
        box-shadow: inset 0 0 0.9rem rgba(0, 0, 0, 0.24);
        font-family: "Cascadia Code", "Consolas", ui-monospace, monospace;
        font-size: 0.76rem;
        line-height: 1.45;
        padding: 0.75rem;
        user-select: text;
      }

      .console-line {
        display: grid;
        grid-template-columns: 4.8rem minmax(0, 1fr);
        gap: 0.5rem;
        min-width: 0;
        color: #aeb9c5;
        white-space: pre-wrap;
        overflow-wrap: anywhere;
      }

      .console-line + .console-line {
        margin-top: 0.16rem;
      }

      .console-time {
        color: #5f6f80;
        min-width: 0;
        overflow-wrap: anywhere;
      }

      .console-message {
        min-width: 0;
      }

      .console-source {
        color: currentColor;
        opacity: 0.42;
      }

      .console-line.backend-log { color: #a8d8ce; }

      .console-line.backend-nest-log { color: #8edacb; }

      .console-line.backend-route-log { color: #8fb7ff; }

      .console-line.backend-compile-log { color: #c0c9d4; }

      .console-line.frontend-log { color: #b8c9ff; }

      .console-line.chrome-log { color: #e0c77d; }

      .console-line.install-log { color: #8fb7ff; }

      .console-line.success-log { color: #7bd9b6; }

      .console-line.warn-log { color: #e4c46c; }

      .console-line.error-log { color: #ff8d93; }

      .console-empty {
        color: #657589;
      }

      .git .console {
        height: 8rem;
      }

      .git {
        margin-top: 0.75rem;
      }

      @media (max-width: 760px) {
        header, .grid {
          grid-template-columns: 1fr;
        }

        header {
          align-items: start;
          flex-direction: column;
        }
      }
    </style>
  </head>
  <body>
    <main>
      <header>
        <div>
          <p class="muted">Browser Control</p>
          <h1>Launcher</h1>
        </div>
        <div class="header-tools">
          <div class="global-actions" aria-label="Global controls">
            <button type="button" data-global-action="start" data-tooltip="Start all" aria-label="Start all">&#9654;</button>
            <button type="button" data-global-action="restart" data-tooltip="Restart all" aria-label="Restart all">&#8635;</button>
            <button type="button" data-global-action="stop" data-tooltip="Stop all" aria-label="Stop all">&#9632;</button>
          </div>
          <p class="muted">Dashboard: http://localhost:${port}</p>
        </div>
      </header>

      <div class="grid">
        <section data-app="backend">
          <div class="app-head">
            <div>
              <h2>Backend</h2>
              <p class="kind">NestJS API</p>
            </div>
            <span class="state">loading</span>
          </div>
          <div class="actions">
            <button type="button" data-action="start" data-tooltip="Start backend" aria-label="Start backend">&#9654;</button>
            <button type="button" data-action="restart" data-tooltip="Restart backend" aria-label="Restart backend">&#8635;</button>
            <button type="button" data-action="stop" data-tooltip="Stop backend" aria-label="Stop backend">&#9632;</button>
            <button type="button" data-copy-logs data-tooltip="Copy backend logs" aria-label="Copy backend logs">&#10697;</button>
            <a href="http://localhost:3000/api/docs" target="_blank" rel="noreferrer" data-tooltip="Open API docs" aria-label="Open API docs">{}</a>
          </div>
          <div class="console" role="log" aria-label="Backend console"></div>
        </section>

        <section data-app="frontend">
          <div class="app-head">
            <div>
              <h2>Frontend</h2>
              <p class="kind">Angular Web</p>
            </div>
            <span class="state">loading</span>
          </div>
          <div class="actions">
            <button type="button" data-action="start" data-tooltip="Start frontend" aria-label="Start frontend">&#9654;</button>
            <button type="button" data-action="restart" data-tooltip="Restart frontend" aria-label="Restart frontend">&#8635;</button>
            <button type="button" data-action="stop" data-tooltip="Stop frontend" aria-label="Stop frontend">&#9632;</button>
            <button type="button" data-copy-logs data-tooltip="Copy frontend logs" aria-label="Copy frontend logs">&#10697;</button>
            <a href="http://localhost:4200" target="_blank" rel="noreferrer" data-tooltip="Open frontend" aria-label="Open frontend">&#8599;</a>
          </div>
          <div class="console" role="log" aria-label="Frontend console"></div>
        </section>

        <section data-app="chrome">
          <div class="app-head">
            <div>
              <h2>Chrome</h2>
              <p class="kind">CDP Browser</p>
            </div>
            <span class="state">loading</span>
          </div>
          <div class="actions">
            <button type="button" data-action="start" data-tooltip="Start Chrome" aria-label="Start Chrome">&#9654;</button>
            <button type="button" data-action="restart" data-tooltip="Restart Chrome" aria-label="Restart Chrome">&#8635;</button>
            <button type="button" data-action="stop" data-tooltip="Stop Chrome" aria-label="Stop Chrome">&#9632;</button>
            <button type="button" data-copy-logs data-tooltip="Copy Chrome logs" aria-label="Copy Chrome logs">&#10697;</button>
            <a href="http://${chromeRemoteDebuggingHost}:${chromeRemoteDebuggingPort}/json/version" target="_blank" rel="noreferrer" data-tooltip="Open CDP version" aria-label="Open CDP version">{}</a>
          </div>
          <div class="console" role="log" aria-label="Chrome console"></div>
        </section>
      </div>

      <section class="git">
        <div class="app-head">
          <div>
            <h2>Git</h2>
            <p class="kind">Working tree</p>
          </div>
          <button type="button" id="refresh-git" data-tooltip="Refresh Git status" aria-label="Refresh Git status">&#8635;</button>
        </div>
        <div class="console" id="git-status" role="log" aria-label="Git status"></div>
      </section>
    </main>

    <script>
      function requestJson(url, options) {
        return fetch(url, options).then(function (response) {
          return response.json();
        });
      }

      var renderedLogKeys = {};

      function classifyLogLine(appName, line) {
        var normalized = line.toLowerCase();

        if (/error|failed|exception|eperm|enoent|eaddrinuse|ng[0-9]+|ts[0-9]+/.test(normalized)) {
          return 'error-log';
        }

        if (/warn|warning|deprecated/.test(normalized)) {
          return 'warn-log';
        }

        if (/compiled|listening|localhost|ready|dependencies installed|application bundle generation complete/.test(normalized)) {
          return 'success-log';
        }

        if (/npm|install|added|packages|funding|audit|node_modules|dependencies/.test(normalized)) {
          return 'install-log';
        }

        if (appName === 'backend') {
          if (/\\[(routesresolver|routerexplorer)\\]/i.test(line)) {
            return 'backend-route-log';
          }

          if (/starting compilation|found [0-9]+ errors|watching for file changes/i.test(line)) {
            return 'backend-compile-log';
          }

          if (/\\[nest\\]|\\[(nestfactory|instanceloader|nestapplication)\\]/i.test(line)) {
            return 'backend-nest-log';
          }

          return 'backend-log';
        }

        if (appName === 'frontend') {
          return 'frontend-log';
        }

        return 'chrome-log';
      }

      function formatLogTime(value) {
        var date = new Date(value);

        if (Number.isNaN(date.getTime())) {
          return value;
        }

        return [
          String(date.getHours()).padStart(2, '0'),
          String(date.getMinutes()).padStart(2, '0'),
          String(date.getSeconds()).padStart(2, '0')
        ].join(':');
      }

      function normalizeNestPrefix(value) {
        return value.replace(/^(\\[Nest\\]\\s+[0-9]+\\s+-\\s+[^,]+),\\s+[0-9]{1,2}:[0-9]{2}:[0-9]{2}\\s*$/i, '$1');
      }

      function getDisplayLines(appName, line) {
        var nestMatch = line.match(/^(\\[Nest\\]\\s+[0-9]+\\s+-\\s+.+?)\\s+LOG\\s+(\\[[^\\]]+\\])\\s*(.*)$/);

        if (appName === 'backend' && nestMatch) {
          return [
            normalizeNestPrefix(nestMatch[1]),
            (nestMatch[2] + ' ' + nestMatch[3]).trim()
          ];
        }

        return [line];
      }

      function appendMessageParts(message, line) {
        var parts = line.split(/(\\[[^\\]]+\\])/g);

        parts.forEach(function (part) {
          var span = document.createElement('span');
          var isSource = /^\\[[^\\]]+\\]$/.test(part);

          span.textContent = part;

          if (isSource) {
            span.className = 'console-source';
          }

          message.appendChild(span);
        });
      }

      function renderLogLine(container, appName, entry, line) {
        var row = document.createElement('div');
        var time = document.createElement('span');
        var message = document.createElement('span');

        row.className = 'console-line ' + classifyLogLine(appName, line);
        time.className = 'console-time';
        time.textContent = formatLogTime(entry.at);
        message.className = 'console-message';
        appendMessageParts(message, line);

        row.appendChild(time);
        row.appendChild(message);
        container.appendChild(row);
      }

      function renderLogEntry(container, appName, entry) {
        getDisplayLines(appName, entry.line).forEach(function (line) {
          renderLogLine(container, appName, entry, line);
        });
      }

      function getLogKey(entry) {
        return entry.at + '\\n' + entry.line;
      }

      function selectionIntersectsConsole(container) {
        var selection = window.getSelection();

        if (!selection || selection.isCollapsed) {
          return false;
        }

        for (var index = 0; index < selection.rangeCount; index += 1) {
          if (selection.getRangeAt(index).intersectsNode(container)) {
            return true;
          }
        }

        return false;
      }

      function renderEmptyLog(container) {
        var row = document.createElement('div');
        row.className = 'console-empty';
        row.textContent = 'No logs yet.';
        container.appendChild(row);
      }

      function renderAppLogs(name, log, entries) {
        var keys = entries.map(getLogKey);
        var previousKeys = renderedLogKeys[name] || [];
        var nearBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 24;
        var canAppend = previousKeys.length > 0 &&
          keys.length >= previousKeys.length &&
          previousKeys.every(function (key, index) {
            return key === keys[index];
          });

        if (selectionIntersectsConsole(log)) {
          return;
        }

        if (entries.length === 0) {
          if (previousKeys.length > 0 || !log.querySelector('.console-empty')) {
            log.replaceChildren();
            renderEmptyLog(log);
          }

          renderedLogKeys[name] = [];
          return;
        }

        if (!canAppend) {
          log.replaceChildren();
          entries.forEach(function (entry) {
            renderLogEntry(log, name, entry);
          });
        } else {
          entries.slice(previousKeys.length).forEach(function (entry) {
            renderLogEntry(log, name, entry);
          });
        }

        renderedLogKeys[name] = keys;

        if (nearBottom) {
          log.scrollTop = log.scrollHeight;
        }
      }

      function renderStatus(status) {
        Object.keys(status).forEach(function (name) {
          var app = status[name];
          var section = document.querySelector('[data-app="' + name + '"]');
          var state = section.querySelector('.state');
          var log = section.querySelector('.console');
          var lines = app.logs.map(function (entry) {
            return '[' + formatLogTime(entry.at) + '] ' + entry.line;
          });

          state.textContent = app.installing ? 'installing' : app.running ? 'running pid ' + app.pid : 'stopped';
          state.classList.toggle('running', app.running);
          state.classList.toggle('installing', app.installing);
          section.dataset.copyText = lines.join('\\n') || 'No logs yet.';
          renderAppLogs(name, log, app.logs);
        });
      }

      function refreshStatus() {
        requestJson('/api/status').then(renderStatus);
      }

      function refreshGitStatus() {
        requestJson('/api/git-status').then(function (result) {
          var gitStatus = document.getElementById('git-status');

          if (!selectionIntersectsConsole(gitStatus)) {
            gitStatus.textContent = result.status || result.error || 'Clean working tree.';
          }
        });
      }

      function copyText(text) {
        if (navigator.clipboard && window.isSecureContext) {
          return navigator.clipboard.writeText(text);
        }

        var input = document.createElement('textarea');
        input.value = text;
        input.setAttribute('readonly', 'readonly');
        input.style.position = 'fixed';
        input.style.left = '-9999px';
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
        return Promise.resolve();
      }

      function markCopied(button) {
        var originalText = button.textContent;
        button.textContent = 'OK';
        button.classList.add('copied');

        window.setTimeout(function () {
          button.textContent = originalText;
          button.classList.remove('copied');
        }, 1200);
      }

      document.querySelectorAll('[data-app] button[data-action]').forEach(function (button) {
        button.addEventListener('click', function () {
          var section = button.closest('[data-app]');
          var app = section.getAttribute('data-app');
          var action = button.getAttribute('data-action');

          requestJson('/api/apps/' + app + '/' + action, { method: 'POST' }).then(renderStatus);
        });
      });

      document.querySelectorAll('button[data-global-action]').forEach(function (button) {
        button.addEventListener('click', function () {
          var action = button.getAttribute('data-global-action');

          requestJson('/api/apps/all/' + action, { method: 'POST' }).then(renderStatus);
        });
      });

      document.querySelectorAll('[data-app] button[data-copy-logs]').forEach(function (button) {
        button.addEventListener('click', function () {
          var section = button.closest('[data-app]');
          var text = section.dataset.copyText || 'No logs yet.';

          copyText(text).then(function () {
            markCopied(button);
          });
        });
      });

      document.getElementById('refresh-git').addEventListener('click', refreshGitStatus);

      refreshStatus();
      refreshGitStatus();
      setInterval(refreshStatus, 2000);
      setInterval(refreshGitStatus, 10000);
    </script>
  </body>
</html>`;
}

function openDashboard() {
  if (process.env.LAUNCHER_OPEN === '0') {
    return;
  }

  const url = `http://localhost:${port}`;
  const command = process.platform === 'win32' ? 'explorer.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = [url];

  execFile(command, args, { windowsHide: true }, (error) => {
    if (error) {
      console.warn(`Open ${url} in your browser.`);
    }
  });
}

Object.keys(apps).forEach(startApp);

const server = http.createServer(handleRequest);

server.listen(port, () => {
  console.log(`Launcher dashboard listening on http://localhost:${port}`);
  openDashboard();
});

function stopAll() {
  Object.keys(apps).forEach(stopApp);
}

process.on('SIGINT', () => {
  stopAll();
  process.exit(0);
});

process.on('SIGTERM', () => {
  stopAll();
  process.exit(0);
});
