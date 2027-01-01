import express from 'express';
import http from 'http';
import https from 'https';
import fs from 'fs';
import path from 'path';
import { spawn, type ChildProcess } from 'child_process';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const useBackendArg = process.argv.includes('--backend');
if (useBackendArg) {
  process.env.VITE_API_MODE = 'backend';
}

const isBackendMode =
  useBackendArg ||
  process.env.VITE_API_MODE === 'backend' ||
  Boolean(process.env.BACKEND_URL);

// Default internal FastAPI port to 8001 so it never collides with port 8000 (platform control plane).
const backendPort = Number(process.env.BACKEND_PORT) || 8001;
const backendOrigin = (process.env.BACKEND_URL || `http://127.0.0.1:${backendPort}`).replace(/\/+$/, '');
const shouldManageBackend = isBackendMode && !process.env.BACKEND_URL;

let backendProc: ChildProcess | null = null;
let shuttingDown = false;

function checkBackendHealth(origin: string, timeoutMs = 1500): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const url = new URL(`${origin}/api/health`);
      const transport = url.protocol === 'https:' ? https : http;
      const req = transport.get(
        {
          protocol: url.protocol,
          hostname: url.hostname,
          port: url.port || (url.protocol === 'https:' ? 443 : 80),
          path: url.pathname,
          timeout: timeoutMs,
        },
        (res) => {
          let body = '';
          res.setEncoding('utf8');
          res.on('data', (chunk) => {
            if (body.length < 4096) body += chunk;
          });
          res.on('end', () => {
            if (res.statusCode !== 200 && res.statusCode !== 503) {
              resolve(false);
              return;
            }
            try {
              const data = JSON.parse(body);
              resolve(typeof data === 'object' && data !== null && 'database' in data && 'status' in data);
            } catch {
              resolve(false);
            }
          });
        }
      );
      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
    } catch {
      resolve(false);
    }
  });
}

async function waitForBackend(origin: string, maxWaitMs = 15000): Promise<boolean> {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    if (await checkBackendHealth(origin, 1000)) {
      return true;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

function buildPythonEnv(): NodeJS.ProcessEnv {
  const localPackages = path.resolve(__dirname, '.pypackages');
  const existingPyPath = process.env.PYTHONPATH || '';
  const pythonPathParts = [
    ...(fs.existsSync(localPackages) ? [localPackages] : []),
    ...(existingPyPath ? [existingPyPath] : []),
  ];

  return {
    ...process.env,
    PYTHONPATH: pythonPathParts.join(path.delimiter),
    PYTHONUNBUFFERED: '1',
    ISOKO_MODE: process.env.ISOKO_MODE || 'play',
    ISOKO_DB: process.env.ISOKO_DB || path.resolve(__dirname, 'isoko.db'),
    ISOKO_SEED_DEMO: process.env.ISOKO_SEED_DEMO || '1',
    COOKIE_SECURE: process.env.COOKIE_SECURE || '0',
    TRUSTED_PROXIES: process.env.TRUSTED_PROXIES || '127.0.0.1',
  };
}

function stopBackendProcess() {
  if (shuttingDown) return;
  shuttingDown = true;
  if (backendProc && !backendProc.killed) {
    try {
      backendProc.kill('SIGTERM');
    } catch {
      // Ignore cleanup errors
    }
    backendProc = null;
  }
}

async function ensureBackendRunning(): Promise<void> {
  if (!shouldManageBackend) return;

  if (await checkBackendHealth(backendOrigin, 1000)) {
    console.log(`FastAPI backend already running at ${backendOrigin}`);
    return;
  }

  const venvPython = path.resolve(__dirname, '.venv', 'bin', 'python');
  const pyBin = process.env.PYTHON_BIN || (fs.existsSync(venvPython) ? venvPython : 'python3');
  const pyEnv = buildPythonEnv();

  console.log(`Starting FastAPI backend on http://127.0.0.1:${backendPort}...`);
  backendProc = spawn(
    pyBin,
    [
      '-m',
      'uvicorn',
      '--factory',
      'app.main:create_app',
      '--host',
      '127.0.0.1',
      '--port',
      String(backendPort),
    ],
    {
      cwd: __dirname,
      env: pyEnv,
      stdio: 'inherit',
    }
  );

  backendProc.on('exit', (code, signal) => {
    if (!shuttingDown) {
      console.error(`FastAPI backend exited unexpectedly (code=${code}, signal=${signal})`);
    }
    backendProc = null;
  });

  backendProc.on('error', (err) => {
    console.error(`Failed to spawn FastAPI backend (${pyBin}):`, err.message);
  });

  process.once('SIGINT', () => {
    stopBackendProcess();
    process.exit(0);
  });
  process.once('SIGTERM', () => {
    stopBackendProcess();
    process.exit(0);
  });
  process.once('exit', () => {
    stopBackendProcess();
  });

  const ready = await waitForBackend(backendOrigin, 15000);
  if (ready) {
    console.log(`FastAPI backend ready at ${backendOrigin}`);
  } else {
    console.warn(`FastAPI backend did not respond to /api/health within 15s at ${backendOrigin}`);
  }
}

function createBackendProxy(
  targetOrigin: string,
  waitForReady?: () => Promise<void>
): express.RequestHandler {
  const targetUrl = new URL(targetOrigin);
  const transport = targetUrl.protocol === 'https:' ? https : http;

  return async (req, res) => {
    if (waitForReady) {
      await waitForReady();
    }
    const headers: http.OutgoingHttpHeaders = {
      ...req.headers,
      host: targetUrl.host,
      'x-forwarded-host': req.headers.host || '',
      'x-forwarded-proto': (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http',
    };

    const proxyReq = transport.request(
      {
        protocol: targetUrl.protocol,
        hostname: targetUrl.hostname,
        port: targetUrl.port || (targetUrl.protocol === 'https:' ? 443 : 80),
        path: req.originalUrl,
        method: req.method,
        headers,
      },
      (proxyRes) => {
        if (!res.headersSent) {
          res.status(proxyRes.statusCode || 502);
          for (const [key, val] of Object.entries(proxyRes.headers)) {
            if (val !== undefined) {
              res.setHeader(key, val);
            }
          }
          // Flush immediately for SSE streams (/api/markets/stream)
          if ((proxyRes.headers['content-type'] || '').includes('text/event-stream')) {
            res.flushHeaders?.();
          }
        }
        const closeDownstream = () => {
          if (!res.writableEnded && !res.destroyed) {
            if (proxyRes.complete) {
              res.end();
            } else {
              res.destroy();
            }
          }
        };
        proxyRes.on('aborted', closeDownstream);
        proxyRes.on('error', closeDownstream);
        proxyRes.on('close', closeDownstream);
        proxyRes.pipe(res);
      }
    );

    proxyReq.on('error', (err) => {
      if (!res.headersSent) {
        res.status(502).json({
          detail: `FastAPI backend unavailable at ${targetOrigin}: ${err.message}.`,
        });
      } else if (!res.writableEnded && !res.destroyed) {
        res.destroy();
      }
    });

    const abortUpstream = () => {
      if (!proxyReq.destroyed) {
        proxyReq.destroy();
      }
    };
    req.on('aborted', abortUpstream);
    res.on('close', () => {
      if (!res.writableFinished) {
        abortUpstream();
      }
    });

    req.pipe(proxyReq);
  };
}

async function startServer() {
  const backendReadyPromise = ensureBackendRunning();

  const app = express();
  const httpServer = http.createServer(app);

  if (isBackendMode) {
    const proxy = createBackendProxy(backendOrigin, () => backendReadyPromise);
    app.use('/api', proxy);
    app.use('/brand-logo', proxy);
    app.use('/brand-assets', proxy);
  } else {
    app.use(express.json());
    app.get('/api/health', (_req, res) => {
      res.json({ status: 'ok', app: 'Esekoko', mode: 'play' });
    });
  }

  const isControlPageRequest = (reqPath: string) =>
    (reqPath === '/control' || reqPath.startsWith('/control/')) &&
    !path.posix.extname(reqPath);

  if (process.env.NODE_ENV === 'production') {
    const frontendDist = path.resolve(__dirname, 'frontend', 'dist');
    app.use(express.static(frontendDist));
    app.get(['/control', '/control/*'], (req, res) => {
      if (path.posix.extname(req.path)) {
        res.status(404).end();
        return;
      }
      res.sendFile(path.resolve(frontendDist, 'control.html'));
    });
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(frontendDist, 'index.html'));
    });
  } else {
    const disableHmr = process.env.DISABLE_HMR === 'true' || Boolean(process.env.K_SERVICE);
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: !disableHmr,
        ws: { server: httpServer },
        watch: disableHmr ? null : {},
        allowedHosts: true,
      },
      appType: 'spa',
    });
    app.use(async (req, res, next) => {
      const reqPath = (req.originalUrl || req.url || '').split('?')[0];
      if (req.method === 'GET' && isControlPageRequest(reqPath)) {
        try {
          const controlHtmlPath = path.resolve(__dirname, 'frontend', 'control.html');
          const raw = fs.readFileSync(controlHtmlPath, 'utf-8');
          const html = await vite.transformIndexHtml(req.originalUrl || '/control.html', raw);
          res.status(200).set({ 'Content-Type': 'text/html' }).end(html);
          return;
        } catch (err) {
          vite.ssrFixStacktrace(err as Error);
          next(err);
          return;
        }
      }
      next();
    });
    app.use(vite.middlewares);
  }

  const port = Number(process.env.PORT) || 3000;
  httpServer.listen(port, '0.0.0.0', () => {
    console.log(
      `Esekoko server running on http://0.0.0.0:${port}${
        isBackendMode ? ` (proxying /api -> ${backendOrigin})` : ' (local play/mock mode)'
      }`
    );
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  stopBackendProcess();
  process.exit(1);
});
