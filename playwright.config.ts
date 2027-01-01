import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { defineConfig, devices } from '@playwright/test';

const frontendPort = process.env.ESEKOKO_E2E_FRONTEND_PORT || '3100';
const backendUrl = process.env.ESEKOKO_E2E_BACKEND_URL || 'http://127.0.0.1:8001';
const baseURL = process.env.ESEKOKO_E2E_BASE_URL || `http://127.0.0.1:${frontendPort}`;

const localCacheBrowsers = path.join(os.homedir(), '.cache', 'ms-playwright');
const cachedShell = path.join(
  localCacheBrowsers,
  'chromium_headless_shell-1260',
  'chrome-headless-shell-linux64',
  'chrome-headless-shell'
);
const systemShell = '/ms-playwright/chrome-headless-shell-linux64/chrome-headless-shell';
const executablePath = fs.existsSync(cachedShell)
  ? cachedShell
  : fs.existsSync(systemShell)
    ? systemShell
    : undefined;

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: {
    timeout: 15_000,
  },
  use: {
    baseURL,
    trace: 'retain-on-failure',
    launchOptions: {
      ...(executablePath ? { executablePath } : {}),
      chromiumSandbox: false,
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
      ],
    },
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npx tsx server.ts --backend',
    url: `${baseURL}/api/health`,
    reuseExistingServer: false,
    timeout: 60_000,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      VITE_API_MODE: 'backend',
      PORT: frontendPort,
      BACKEND_URL: backendUrl,
    },
  },
});
