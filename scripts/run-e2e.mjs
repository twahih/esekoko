import { spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

function reservePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'esekoko-playwright-'));
const [backendPort, frontendPort, controlPort] = await Promise.all([
  reservePort(),
  reservePort(),
  reservePort(),
]);
const databasePath = path.join(directory, 'exchange.db');
const backendUrl = `http://127.0.0.1:${backendPort}`;
const controlToken = randomBytes(24).toString('hex');
const pythonCommand = process.platform === 'win32'
  ? path.resolve('.venv', 'Scripts', 'python.exe')
  : path.resolve('.venv', 'bin', 'python');
const env = {
  ...process.env,
  ESEKOKO_E2E_DB_DIR: directory,
  ESEKOKO_E2E_BACKEND_PORT: String(backendPort),
  ESEKOKO_E2E_FRONTEND_PORT: String(frontendPort),
  ESEKOKO_E2E_BACKEND_URL: backendUrl,
  ESEKOKO_E2E_BASE_URL: `http://127.0.0.1:${frontendPort}`,
  ESEKOKO_E2E_PYTHON: pythonCommand,
  ESEKOKO_E2E_CONTROL_URL: `http://127.0.0.1:${controlPort}`,
  ESEKOKO_E2E_CONTROL_TOKEN: controlToken,
  ISOKO_DB: databasePath,
  ISOKO_MODE: 'play',
  ISOKO_SEED_DEMO: '1',
  CSRF_REQUIRED: '1',
  COOKIE_SECURE: '0',
  DISPUTE_WINDOW_SECONDS: '1',
  WEBPUSH_VAPID_PUBLIC_KEY: '',
  WEBPUSH_VAPID_PRIVATE_KEY: '',
  WEBPUSH_VAPID_SUBJECT: '',
};
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const buildCommand = process.platform === 'win32' ? (process.env.ComSpec || 'cmd.exe') : npmCommand;
const buildArgs = process.platform === 'win32'
  ? ['/d', '/s', '/c', 'npm run build:backend']
  : ['run', 'build:backend'];
const build = spawnSync(buildCommand, buildArgs, {
  env,
  stdio: 'inherit',
});
if (build.status !== 0) {
  fs.rmSync(directory, { recursive: true, force: true });
  process.exit(build.status ?? 1);
}

let backendProcess;
async function waitForBackend() {
  const deadline = Date.now() + 120_000;
  let lastError;
  while (Date.now() < deadline) {
    if (!backendProcess || backendProcess.exitCode !== null || backendProcess.signalCode !== null) {
      throw new Error(`Disposable backend exited before becoming healthy: ${lastError ?? ''}`);
    }
    try {
      const response = await fetch(`${backendUrl}/api/health`);
      if (response.ok) return;
      lastError = `health endpoint returned ${response.status}`;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Disposable backend did not become healthy: ${lastError ?? 'timeout'}`);
}

async function startBackend() {
  if (backendProcess && backendProcess.exitCode === null && backendProcess.signalCode === null) {
    return waitForBackend();
  }
  backendProcess = spawn(
    pythonCommand,
    ['-m', 'uvicorn', '--factory', 'app.main:create_app', '--host', '127.0.0.1',
      '--port', String(backendPort), '--timeout-graceful-shutdown', '1'],
    { cwd: process.cwd(), env, stdio: 'inherit' }
  );
  return waitForBackend();
}

async function stopBackend() {
  const current = backendProcess;
  if (!current || current.exitCode !== null || current.signalCode !== null) {
    backendProcess = undefined;
    return;
  }
  await new Promise((resolve, reject) => {
    const forceTimer = setTimeout(() => {
      try {
        current.kill('SIGKILL');
      } catch {
        // Ignore if already exited
      }
    }, 3000);
    current.once('error', (err) => {
      clearTimeout(forceTimer);
      reject(err);
    });
    current.once('exit', () => {
      clearTimeout(forceTimer);
      resolve();
    });
    current.kill('SIGTERM');
  });
  backendProcess = undefined;
}

const controlServer = http.createServer(async (request, response) => {
  if (request.method !== 'POST' ||
      !['/stop-backend', '/start-backend'].includes(request.url ?? '') ||
      request.headers.authorization !== `Bearer ${controlToken}`) {
    response.writeHead(404).end();
    return;
  }
  try {
    if (request.url === '/stop-backend') {
      await stopBackend();
    } else {
      await startBackend();
    }
    response.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    response.writeHead(503, { 'content-type': 'application/json' })
      .end(JSON.stringify({ error: message }));
  }
});
await new Promise((resolve, reject) => {
  controlServer.once('error', reject);
  controlServer.listen(controlPort, '127.0.0.1', resolve);
});

let exitCode = 1;
let interrupted = false;
let child;
try {
  await startBackend();
  const playwrightCli = path.resolve('node_modules/@playwright/test/cli.js');
  child = spawn(
    process.execPath,
    [playwrightCli, 'test', '--config=playwright.config.ts', ...process.argv.slice(2)],
    { env, stdio: 'inherit' }
  );

  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      interrupted = true;
      child?.kill(signal);
    });
  }
  exitCode = await new Promise((resolve, reject) => {
    child.once('error', reject);
    child.once('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
} catch (error) {
  console.error(error);
} finally {
  await stopBackend().catch((error) => console.error(error));
  await new Promise((resolve) => controlServer.close(resolve));

  const resolvedDirectory = path.resolve(directory);
  if (
    path.dirname(resolvedDirectory) !== os.tmpdir() ||
    !path.basename(resolvedDirectory).startsWith('esekoko-playwright-')
  ) {
    throw new Error('Refusing to remove a directory outside the isolated temp path.');
  }
  fs.rmSync(resolvedDirectory, { recursive: true, force: true });
}
process.exit(interrupted ? 130 : exitCode);
