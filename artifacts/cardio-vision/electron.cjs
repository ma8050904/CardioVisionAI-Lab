const { app, BrowserWindow, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const { spawn, fork } = require('child_process');
const net = require('net');
const os = require('os');
const crypto = require('crypto');

app.setName('Cardio Vision AI');
const userDataOverride = app.commandLine.getSwitchValue('user-data-dir');
if (userDataOverride) {
  const userData = path.resolve(userDataOverride);
  fs.mkdirSync(userData, { recursive: true });
  app.setPath('userData', userData);
}

const runtimeId = crypto.randomUUID();
const isPackaged = app.isPackaged;
const projectRoot = isPackaged
  ? process.resourcesPath
  : path.resolve(__dirname, '..', '..');
const userEnvPath = process.env.CARDIO_USER_ENV_PATH || path.join(os.homedir(), '.cardiovision.env');

function resolveLogPath() {
  try {
    const logDir = path.join(app.getPath('userData'), 'logs');
    fs.mkdirSync(logDir, { recursive: true });
    return path.join(logDir, 'cardiovision.log');
  } catch {
    return path.join(os.homedir(), '.cardiovision_debug.log');
  }
}

const logStream = fs.createWriteStream(resolveLogPath(), { flags: 'a' });
const originalLog = console.log;
const originalError = console.error;

function redactSecrets(str) {
  if (typeof str !== 'string') return str;
  const secrets = [
    process.env.GOOGLE_API_KEY,
    process.env.GEMINI_API_KEY,
    process.env.VITE_GEMINI_LIVE_API_KEY,
    process.env.ENCRYPTION_KEY,
    process.env.RETINASCOPE_SHARED_SECRET
  ];
  let out = str;
  for (const secret of secrets) {
    if (secret && secret.length > 8) {
      out = out.split(secret).join('[REDACTED]');
    }
  }
  return out;
}

console.log = function (...args) {
  const line = `[${new Date().toISOString()}] ${args.map(a => redactSecrets(typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ')}\n`;
  logStream.write(line);
  originalLog.apply(console, args.map(a => typeof a === 'string' ? redactSecrets(a) : a));
};

console.error = function (...args) {
  const line = `[${new Date().toISOString()}] [ERROR] ${args.map(a => redactSecrets(typeof a === 'object' ? JSON.stringify(a) : String(a))).join(' ')}\n`;
  logStream.write(line);
  originalError.apply(console, args.map(a => typeof a === 'string' ? redactSecrets(a) : a));
};

let mainWindow = null;
let apiProcess = null;
let mlProcess = null;
let frontendServer = null;
let bonjourServer = null;
let isShuttingDown = false;
let apiExitInfo = null;
let mlExitInfo = null;
const apiStderrTail = [];
const mlStderrTail = [];

function pushTail(buffer, chunk) {
  const text = chunk.toString().trim();
  if (!text) return;
  for (const line of text.split('\n')) {
    buffer.push(line);
    if (buffer.length > 20) buffer.shift();
  }
}

function startBonjourAdvertisement(port) {
  try {
    console.log(`[Bonjour] Advertising RetinaScope service on port ${port}`);
    bonjourServer = spawn('dns-sd', ['-R', 'CardioVisionAI', '_retinascope._tcp', 'local', String(port)]);

    bonjourServer.stderr.on('data', (data) => {
      console.error(`[Bonjour] stderr: ${data}`);
    });

    bonjourServer.on('error', (err) => {
      console.error(`[Bonjour] failed to spawn dns-sd: ${err.message}`);
    });

    bonjourServer.on('close', (code) => {
      console.log(`[Bonjour] process exited with code ${code}`);
    });

    process.env.RETINASCOPE_ADVERTISED_PORT = String(port);
  } catch (e) {
    console.error('[Bonjour] Failed to start advertisement:', e);
  }
}

const inheritedEnvKeys = new Set(
  Object.keys(process.env).filter((k) => process.env[k] !== undefined && process.env[k] !== '')
);

function parseAndApplyEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split('\n')) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const cleaned = trimmed.startsWith('export ') ? trimmed.slice(7).trim() : trimmed;
    const index = cleaned.indexOf('=');
    if (index <= 0) continue;
    const key = cleaned.substring(0, index).trim();
    if (inheritedEnvKeys.has(key)) continue;
    let val = cleaned.substring(index + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (val !== '') {
      process.env[key] = val;
    }
  }
}

function loadEnv() {
  if (!isPackaged) {
    parseAndApplyEnv(path.resolve(projectRoot, '.env'));
  }

  parseAndApplyEnv(userEnvPath);

  try {
    const appUserEnvPath = path.join(app.getPath('userData'), '.env');
    parseAndApplyEnv(appUserEnvPath);
  } catch (e) {
    console.error('[Env] Failed reading userData .env:', e.message);
  }

  const resolvedGeminiKey =
    process.env.GOOGLE_API_KEY ||
    process.env.GEMINI_API_KEY ||
    process.env.VITE_GEMINI_LIVE_API_KEY ||
    '';

  if (resolvedGeminiKey) {
    if (!process.env.GOOGLE_API_KEY) process.env.GOOGLE_API_KEY = resolvedGeminiKey;
    if (!process.env.GEMINI_API_KEY) process.env.GEMINI_API_KEY = resolvedGeminiKey;
    if (!process.env.VITE_GEMINI_LIVE_API_KEY) {
      process.env.VITE_GEMINI_LIVE_API_KEY = resolvedGeminiKey;
    }
  }
}

loadEnv();

const apiServerDir = path.resolve(projectRoot, 'artifacts', 'api-server');
const mlBackend = isPackaged ? 'rust' : process.env.CARDIO_ML_BACKEND || 'rust';
const mlLabel = mlBackend === 'python' ? 'Python ML' : 'Rust/CoreML';

function ensurePersistentRuntimeSetup() {
  const userDataDir = app.getPath('userData');
  const logsDir = path.join(userDataDir, 'logs');
  const reportsDir = process.env.REPORTS_DIR || path.join(userDataDir, 'reports');
  const capturesDir =
    process.env.RETINASCOPE_CAPTURES_DIR || path.join(userDataDir, 'retinascope-captures');
  const encryptionKeyPath =
    process.env.CARDIO_ENCRYPTION_KEY_PATH || path.join(userDataDir, 'encryption.key');
  const pairingKeyPath = path.join(userDataDir, 'retinascope-pairing-key');
  const tmpDir = path.join(userDataDir, 'tmp');

  for (const dir of [
    userDataDir,
    logsDir,
    reportsDir,
    capturesDir,
    path.dirname(encryptionKeyPath),
    tmpDir
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  if (!process.env.RETINASCOPE_SHARED_SECRET || process.env.RETINASCOPE_SHARED_SECRET.length < 16) {
    if (fs.existsSync(pairingKeyPath)) {
      const savedSecret = fs.readFileSync(pairingKeyPath, 'utf8').trim();
      if (savedSecret.length >= 16) {
        process.env.RETINASCOPE_SHARED_SECRET = savedSecret;
      }
    }
    if (!process.env.RETINASCOPE_SHARED_SECRET || process.env.RETINASCOPE_SHARED_SECRET.length < 16) {
      const freshSecret = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(pairingKeyPath, freshSecret, { mode: 0o600 });
      process.env.RETINASCOPE_SHARED_SECRET = freshSecret;
    }
  }

  if (!process.env.ENCRYPTION_KEY || !/^[0-9a-fA-F]{64}$/.test(process.env.ENCRYPTION_KEY)) {
    if (fs.existsSync(encryptionKeyPath)) {
      const savedKey = fs.readFileSync(encryptionKeyPath, 'utf8').trim();
      if (/^[0-9a-fA-F]{64}$/.test(savedKey)) {
        process.env.ENCRYPTION_KEY = savedKey;
      }
    }
    if (!process.env.ENCRYPTION_KEY || !/^[0-9a-fA-F]{64}$/.test(process.env.ENCRYPTION_KEY)) {
      const freshKey = crypto.randomBytes(32).toString('hex');
      fs.writeFileSync(encryptionKeyPath, freshKey, { mode: 0o600 });
      process.env.ENCRYPTION_KEY = freshKey;
    }
  }

  return {
    userDataDir,
    reportsDir,
    capturesDir,
    encryptionKeyPath,
    pairingKeyPath,
    tmpDir,
    userEnvPath
  };
}

function canConnectTcp(port, host) {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let settled = false;
    const finish = (connected) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(connected);
    };
    socket.setTimeout(250);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, host);
  });
}

function canBindHost(port, host) {
  return new Promise((resolve) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', () => resolve(false));
    srv.once('listening', () => {
      srv.close(() => resolve(true));
    });
    srv.listen({ port, host, exclusive: true });
  });
}

async function isPortFree(port, reservedPorts) {
  if (reservedPorts.has(port)) return false;
  if (await canConnectTcp(port, '127.0.0.1')) return false;
  const freeLoopback = await canBindHost(port, '127.0.0.1');
  if (!freeLoopback) return false;
  const freeWildcard = await canBindHost(port, '0.0.0.0');
  return freeWildcard;
}

async function findAvailablePort(preferredPort, reservedPorts) {
  const base = Number(preferredPort);
  for (let offset = 0; offset <= 50; offset++) {
    const candidate = base + offset;
    if (await isPortFree(candidate, reservedPorts)) {
      reservedPorts.add(candidate);
      return candidate;
    }
  }
  const ephemeralPort = await new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      const assigned = typeof addr === 'object' && addr ? addr.port : 0;
      srv.close(() => resolve(assigned));
    });
  });
  reservedPorts.add(ephemeralPort);
  return ephemeralPort;
}

function fetchJson(url, timeoutMs = 1500) {
  return new Promise((resolve) => {
    const req = http.get(url, { timeout: timeoutMs }, (res) => {
      let body = '';
      res.on('data', (chunk) => {
        body += chunk;
      });
      res.on('end', () => {
        try {
          resolve({ statusCode: res.statusCode, data: JSON.parse(body) });
        } catch {
          resolve({ statusCode: res.statusCode, data: null });
        }
      });
    });
    req.on('timeout', () => {
      req.destroy();
      resolve(null);
    });
    req.on('error', () => resolve(null));
  });
}

function waitForBackends(ports, callback) {
  let attempts = 0;
  const pollIntervalMs = 100;
  const maxAttempts = 1800;

  const check = async () => {
    if (isShuttingDown) return;
    attempts++;

    if (apiExitInfo) {
      const tail = apiStderrTail.slice(-6).join('\n');
      callback(
        false,
        `Express API exited prematurely (${apiExitInfo}).${tail ? `\n\n${tail}` : ''}`
      );
      return;
    }

    if (mlExitInfo) {
      const tail = mlStderrTail.slice(-6).join('\n');
      callback(
        false,
        `${mlLabel} service exited prematurely (${mlExitInfo}).${tail ? `\n\n${tail}` : ''}`
      );
      return;
    }

    const [apiHealth, mlHealth] = await Promise.all([
      fetchJson(`http://127.0.0.1:${ports.apiPort}/api/health/ping`),
      fetchJson(`http://127.0.0.1:${ports.mlPort}/health`)
    ]);

    const ownedHealth = (health, child) => health?.statusCode === 200 &&
      health.data?.runtime_id === runtimeId && health.data?.pid === child?.pid;
    const apiReady = ownedHealth(apiHealth, apiProcess) && apiHealth.data.status === 'ok';

    let mlReady = false;
    if (ownedHealth(mlHealth, mlProcess)) {
      if (mlHealth.data.model_loading === false && mlHealth.data.model_loaded === false) {
        callback(false, `${mlLabel} service finished loading with model_loaded=false.`);
        return;
      }
      mlReady = Boolean(
        mlHealth.data.status === 'ok' &&
          mlHealth.data.model_loaded === true &&
          mlHealth.data.model_loading === false
      );
    }

    if (attempts === 1 || attempts % 10 === 0 || (apiReady && mlReady)) {
      console.log(
        `Health check #${attempts}: Node API (${ports.apiPort}) = ${apiReady}, ${mlLabel} (${ports.mlPort}) = ${mlReady}`
      );
    }

    if (apiReady && mlReady) {
      callback(true, null);
    } else if (attempts >= maxAttempts) {
      callback(false, `Timed out waiting for Express API or ${mlLabel} model readiness.`);
    } else {
      setTimeout(check, pollIntervalMs);
    }
  };

  check();
}

function resolveMlLaunch(port, runtimePaths) {
  const serviceEnv = { PORT: String(port), CARDIO_RUNTIME_ID: runtimeId, TMPDIR: runtimePaths.tmpDir };
  if (mlBackend === 'rust') {
    if (process.platform !== 'darwin' || process.arch !== 'arm64') {
      throw new Error('The Rust CoreML backend requires Apple Silicon macOS.');
    }
    const cwd = path.join(projectRoot, 'artifacts', 'ml-service-rs');
    const executable = isPackaged
      ? path.join(cwd, 'cardiovision-server')
      : path.resolve(process.env.CARDIO_ML_RUST_BIN || path.join(cwd, 'target', 'release', 'cardiovision-server'));
    const models = isPackaged
      ? path.join(cwd, 'models')
      : path.resolve(process.env.CARDIO_ML_MODELS_DIR || path.join(cwd, 'models'));
    fs.accessSync(executable, fs.constants.X_OK);
    const sidecarEnv = Object.fromEntries(
      Object.entries(process.env).filter(
        ([key, value]) => value && /^CARDIO_(SIDECAR_|MEDGEMMA_|LOCAL_MEDGEMMA)/.test(key)
      )
    );
    if (process.env.HOME) sidecarEnv.HOME = process.env.HOME;
    return { executable, args: [], cwd, env: { ...sidecarEnv, ...serviceEnv, CARDIO_ML_MODELS_DIR: models } };
  }
  if (mlBackend !== 'python') throw new Error('CARDIO_ML_BACKEND must be rust or python.');

  const cwd = path.join(projectRoot, 'artifacts', 'ml-service');
  const executable = process.env.CARDIO_PYTHON_BIN || path.join(projectRoot, '.venv', 'bin', 'python');
  const hfHome = path.join(cwd, 'checkpoints', 'huggingface');
  const cache = path.join(runtimePaths.userDataDir, 'cache');
  return {
    executable,
    args: ['-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', String(port)],
    cwd,
    env: {
      ...process.env,
      ...serviceEnv,
      PYTHONUNBUFFERED: '1',
      PYTHONNOUSERSITE: '1',
      PYTHONDONTWRITEBYTECODE: '1',
      CARDIO_ASSETS_DIR: path.join(projectRoot, 'attached_assets'),
      ...(fs.existsSync(hfHome) ? { HF_HOME: hfHome } : {}),
      HF_HUB_OFFLINE: '1',
      TRANSFORMERS_OFFLINE: '1',
      YOLO_CONFIG_DIR: path.join(cache, 'ultralytics'),
      YOLO_AUTOINSTALL: 'false',
      TORCH_HOME: path.join(cache, 'torch'),
      MPLCONFIGDIR: path.join(cache, 'matplotlib')
    }
  };
}

function startBackends(ports, runtimePaths) {
  const ml = resolveMlLaunch(ports.mlPort, runtimePaths);
  apiExitInfo = null;
  mlExitInfo = null;

  console.log(`Spawning Node Express API server on port ${ports.apiPort}...`);
  apiProcess = fork('./dist/index.mjs', [], {
    cwd: apiServerDir,
    detached: process.platform !== 'win32',
    env: {
      ...process.env,
      PORT: String(ports.apiPort),
      NODE_ENV: 'production',
      CARDIO_PACKAGED: isPackaged ? '1' : process.env.CARDIO_PACKAGED || '0',
      CARDIO_RUNTIME_ID: runtimeId,
      CARDIO_ENABLE_LAN: process.env.CARDIO_ENABLE_LAN || '1',
      ML_SERVICE_URL: `http://127.0.0.1:${ports.mlPort}`,
      REPORTS_DIR: runtimePaths.reportsDir,
      CARDIO_ENCRYPTION_KEY_PATH: runtimePaths.encryptionKeyPath,
      ENCRYPTION_KEY: process.env.ENCRYPTION_KEY,
      RETINASCOPE_CAPTURES_DIR: runtimePaths.capturesDir,
      CARDIO_USER_ENV_PATH: runtimePaths.userEnvPath
    },
    silent: true
  });

  apiProcess.stdout.on('data', (d) => console.log('[API STDOUT]', d.toString()));
  apiProcess.stderr.on('data', (d) => {
    pushTail(apiStderrTail, d);
    console.error('[API STDERR]', d.toString());
  });
  apiProcess.on('error', (e) => {
    apiExitInfo = `error: ${e.message}`;
    console.error('[API ERROR]', e);
  });
  apiProcess.on('exit', (code, signal) => {
    if (!isShuttingDown && apiExitInfo === null) {
      apiExitInfo = `code=${code}, signal=${signal}`;
    }
    console.log(`[API CLOSE] code=${code} signal=${signal}`);
  });

  console.log(`Spawning ${mlLabel} service (${ml.executable}) on port ${ports.mlPort}...`);
  mlProcess = spawn(ml.executable, ml.args, { cwd: ml.cwd, env: ml.env, detached: process.platform !== 'win32' });

  mlProcess.stdout.on('data', (d) => console.log(`[${mlLabel} STDOUT]`, d.toString()));
  mlProcess.stderr.on('data', (d) => {
    pushTail(mlStderrTail, d);
    console.error(`[${mlLabel} STDERR]`, d.toString());
  });
  mlProcess.on('error', (e) => {
    mlExitInfo = `error: ${e.message}`;
    console.error(`[${mlLabel} ERROR]`, e);
  });
  mlProcess.on('exit', (code, signal) => {
    if (!isShuttingDown && mlExitInfo === null) {
      mlExitInfo = `code=${code}, signal=${signal}`;
    }
    console.log(`[${mlLabel} CLOSE] code=${code} signal=${signal}`);
  });
}

function terminateChildProcess(proc, label) {
  if (!proc || proc.killed || proc.exitCode !== null) return;
  const pid = proc.pid;
  try {
    console.log(`Terminating ${label} (pid=${pid})...`);
    if (process.platform !== 'win32') {
      try {
        process.kill(-pid, 'SIGTERM');
      } catch {
        proc.kill('SIGTERM');
      }
      const killTimer = setTimeout(() => {
        try {
          process.kill(-pid, 'SIGKILL');
        } catch {
          try {
            process.kill(pid, 'SIGKILL');
          } catch {}
        }
      }, 1200);
      if (killTimer.unref) killTimer.unref();
    } else {
      proc.kill('SIGTERM');
    }
  } catch (e) {
    try {
      proc.kill('SIGKILL');
    } catch {}
  }
}

let cleanupCompleted = false;

function killProcesses() {
  if (isShuttingDown) return;
  isShuttingDown = true;

  terminateChildProcess(apiProcess, 'API server');
  terminateChildProcess(mlProcess, 'ML service');

  if (bonjourServer) {
    try {
      console.log('Terminating Bonjour advertisement...');
      bonjourServer.kill('SIGTERM');
    } catch {}
  }
}

function waitForChildExit(proc, timeoutMs = 1800) {
  return new Promise((resolve) => {
    if (!proc || proc.exitCode !== null) {
      resolve();
      return;
    }
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      try {
        if (process.platform !== 'win32' && proc.pid) {
          process.kill(-proc.pid, 'SIGKILL');
        }
      } catch {}
      try {
        proc.kill('SIGKILL');
      } catch {}
      finish();
    }, timeoutMs);
    proc.once('exit', finish);
  });
}

async function shutdownAll(exitCode = null) {
  killProcesses();
  if (frontendServer) {
    try {
      frontendServer.close();
    } catch {}
  }
  await Promise.all([waitForChildExit(apiProcess, 1800), waitForChildExit(mlProcess, 1800)]);
  cleanupCompleted = true;
  if (exitCode !== null) {
    app.exit(exitCode);
  } else {
    app.quit();
  }
}

const mimeTypes = {
  html: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  mjs: 'text/javascript; charset=utf-8',
  json: 'application/json; charset=utf-8',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  mp4: 'video/mp4',
  wav: 'audio/wav',
  mp3: 'audio/mpeg',
  fbx: 'application/octet-stream',
  glb: 'model/gltf-binary',
  gltf: 'model/gltf+json',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  wasm: 'application/wasm',
  ico: 'image/x-icon'
};

function buildProxyHeaders(req) {
  const headers = { ...req.headers };
  delete headers.cookie;
  if (req.headers.host) {
    headers['x-forwarded-host'] = req.headers.host;
  }
  return headers;
}

function startFrontendServer(frontendPort, apiPort) {
  const publicDir = path.resolve(__dirname, 'frontend-build');

  const server = http.createServer((req, res) => {
    if (req.url.startsWith('/api')) {
      console.log(`[Proxy HTTP] Routing ${req.method} ${req.url} to Express (${apiPort})`);
      const options = {
        hostname: '127.0.0.1',
        port: apiPort,
        path: req.url,
        method: req.method,
        headers: buildProxyHeaders(req)
      };

      const proxyReq = http.request(options, (proxyRes) => {
        res.writeHead(proxyRes.statusCode, proxyRes.headers);
        proxyRes.pipe(res, { end: true });
      });

      proxyReq.on('error', (err) => {
        console.error(`[Proxy HTTP Error] Failed to connect to Express: ${err.message}`);
        if (!res.headersSent) {
          res.writeHead(502, { 'Content-Type': 'text/plain' });
        }
        res.end('Bad Gateway');
      });

      req.pipe(proxyReq, { end: true });
      return;
    }

    let reqPath = (req.url || '/').split('?')[0];
    if (reqPath === '/' || reqPath === '') {
      reqPath = '/index.html';
    }

    const safeRelPath = decodeURIComponent(reqPath).replace(/^\/+/, '');
    let filePath = path.resolve(publicDir, safeRelPath);
    if (!filePath.startsWith(publicDir + path.sep) && filePath !== publicDir) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }

    if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      filePath = path.join(publicDir, 'index.html');
    }

    const ext = path.extname(filePath).slice(1).toLowerCase();
    const contentType = mimeTypes[ext] || 'application/octet-stream';

    fs.readFile(filePath, (err, content) => {
      if (err) {
        res.writeHead(500);
        res.end(`Server Error: ${err.code}`);
      } else {
        res.writeHead(200, { 'Content-Type': contentType });
        res.end(content);
      }
    });
  });

  server.on('upgrade', (req, socket, head) => {
    if (req.url && req.url.startsWith('/api')) {
      console.log(`[Proxy WS] Routing WS upgrade ${req.url} to Express (${apiPort})`);

      const targetSocket = net.connect(apiPort, '127.0.0.1', () => {
        const cleanHeaders = buildProxyHeaders(req);
        let rawHeader = `${req.method} ${req.url} HTTP/${req.httpVersion}\r\n`;
        for (const [key, value] of Object.entries(cleanHeaders)) {
          if (Array.isArray(value)) {
            for (const v of value) {
              rawHeader += `${key}: ${v}\r\n`;
            }
          } else if (value !== undefined) {
            rawHeader += `${key}: ${value}\r\n`;
          }
        }
        rawHeader += '\r\n';

        targetSocket.write(rawHeader);
        targetSocket.write(head);

        socket.pipe(targetSocket);
        targetSocket.pipe(socket);
      });

      targetSocket.on('error', (err) => {
        console.error(`[Proxy WS Error] targetSocket error: ${err.message}`);
        socket.destroy();
      });

      socket.on('error', (err) => {
        console.error(`[Proxy WS Error] client socket error: ${err.message}`);
        targetSocket.destroy();
      });
    } else {
      socket.destroy();
    }
  });

  server.listen(frontendPort, '127.0.0.1', () => {
    console.log(`Local frontend server running at http://127.0.0.1:${frontendPort}`);
  });

  return server;
}

function createWindow(frontendPort, devFrontendUrl) {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 850,
    title: 'Cardio Vision AI',
    backgroundColor: '#0a0a16',
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true
    }
  });

  const frontendUrl = devFrontendUrl || `http://127.0.0.1:${frontendPort}`;
  mainWindow.loadURL(frontendUrl, { extraHeaders: 'pragma: no-cache\n' });

  if (!isPackaged) {
    mainWindow.webContents.openDevTools();
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

const gotTheLock = app.requestSingleInstanceLock();

if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.on('ready', async () => {
    try {
      const runtimePaths = ensurePersistentRuntimeSetup();
      const reservedPorts = new Set();
      const apiPort = await findAvailablePort(process.env.PORT || 8080, reservedPorts);
      const mlPort = await findAvailablePort(process.env.ML_PORT || 8001, reservedPorts);
      const frontendPort = await findAvailablePort(process.env.FRONTEND_PORT || 8083, reservedPorts);

      process.env.PORT = String(apiPort);
      process.env.ML_PORT = String(mlPort);
      process.env.FRONTEND_PORT = String(frontendPort);

      console.log(
        `[Boot] runtimeId=${runtimeId}, packaged=${isPackaged}, ports={api:${apiPort}, ml:${mlPort}, ui:${frontendPort}}, userData=${runtimePaths.userDataDir}`
      );

      const devFrontendUrl = isPackaged ? undefined : process.env.CARDIO_DEV_FRONTEND_URL;
      if (!devFrontendUrl) {
        frontendServer = startFrontendServer(frontendPort, apiPort);
      }

      startBackends({ apiPort, mlPort, frontendPort }, runtimePaths);
      if (process.env.CARDIO_ENABLE_LAN !== '0') startBonjourAdvertisement(apiPort);

      waitForBackends({ apiPort, mlPort }, (success, failureReason) => {
        if (success) {
          createWindow(frontendPort, devFrontendUrl);
        } else {
          const detail =
            failureReason ||
            'Could not establish connection to Node API or the ML service. Check ~/Library/Application Support/Cardio Vision AI/logs/cardiovision.log.';
          console.error('[Boot Failed]', detail);
          if (process.env.CARDIO_HEADLESS_EXIT_ON_FAIL !== '1') {
            dialog.showErrorBox('Server Launch Failed', detail);
          }
          shutdownAll(1);
        }
      });
    } catch (err) {
      console.error('[Fatal Boot Error]', err);
      shutdownAll(1);
    }
  });

  app.on('before-quit', (event) => {
    if (!cleanupCompleted) {
      event.preventDefault();
      shutdownAll(null);
    }
  });

  app.on('window-all-closed', () => {
    shutdownAll(null);
  });

  app.on('will-quit', () => {
    killProcesses();
    if (frontendServer) {
      try {
        frontendServer.close();
      } catch {}
    }
  });

  for (const sig of ['SIGINT', 'SIGTERM']) {
    process.on(sig, () => {
      shutdownAll(0);
    });
  }

  process.on('exit', () => {
    killProcesses();
    if (frontendServer) {
      try {
        frontendServer.close();
      } catch {}
    }
  });
}
