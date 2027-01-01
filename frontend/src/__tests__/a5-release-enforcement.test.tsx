import { describe, expect, it } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadApiConfig } from '../api/config/apiConfig';
import { createExchangeServices } from '../api/services';
import { createEmptyBackendState } from '../engine';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(TEST_DIR, '../../..');

describe('A5 — Release build enforcement', () => {
  it('createEmptyBackendState initializes zero demo accounts, markets, or play balance', () => {
    const state = createEmptyBackendState();
    expect(state.user.signedIn).toBe(false);
    expect(state.user.balance).toBe(0);
    expect(state.accounts.length).toBe(0);
    expect(state.markets.length).toBe(0);
    expect(state.events.length).toBe(0);
    expect(state.suggestions.length).toBe(0);
    expect(state.notifications.length).toBe(0);
    expect(state.ledger.length).toBe(0);
  });

  it('wires all ExchangeServices domains to BackendAdapter when mode is backend', () => {
    const state = createEmptyBackendState();
    const services = createExchangeServices({
      getState: () => state,
      configOverrides: { mode: 'backend' },
    });

    expect(services.config.mode).toBe('backend');
    expect(services.config.csrfEnabled).toBe(true);
    expect(services.flags.liveCoreExchange).toBe(true);
    expect(services.flags.liveSuggestions).toBe(true);
    expect(services.flags.liveNotifications).toBe(true);
    expect(services.core.kind).toBe('backend');
    expect(services.suggestions.kind).toBe('backend');
    expect(services.notifications.kind).toBe('backend');

    const loaded = loadApiConfig({ mode: 'backend' });
    expect(loaded.mode).toBe('backend');
  });

  it('enforces backend release build across package.json, vite.config.ts, and verifier', () => {
    const pkg = JSON.parse(readFileSync(resolve(ROOT_DIR, 'package.json'), 'utf-8')) as {
      scripts: Record<string, string>;
    };
    expect(pkg.scripts.build.includes('cross-env')).toBe(true);
    expect(pkg.scripts.build.includes('VITE_API_MODE=backend')).toBe(true);
    expect(pkg.scripts.build.includes('verify-release-build.mjs')).toBe(true);
    expect(pkg.scripts['build:backend']).toBe('npm run build');
    expect(pkg.scripts['build:release']).toBe('npm run build');

    const appSrc = readFileSync(resolve(ROOT_DIR, 'frontend/src/App.tsx'), 'utf-8');
    expect(appSrc.includes('IS_BACKEND_BUILD ? createEmptyBackendState() : loadState()')).toBe(true);
    expect(appSrc.includes('!IS_BACKEND_BUILD && services.core.kind !==')).toBe(true);
  });

  it('refuses vite build when VITE_API_MODE=mock is set without ALLOW_MOCK_BUILD=1', () => {
    let errorOutput = '';
    let failed = false;
    try {
      execFileSync(
        resolve(ROOT_DIR, 'node_modules/.bin/vite'),
        ['build'],
        {
          cwd: ROOT_DIR,
          env: { ...process.env, VITE_API_MODE: 'mock', ALLOW_MOCK_BUILD: '0' },
          stdio: 'pipe',
        }
      );
    } catch (err) {
      failed = true;
      const execErr = err as { stderr?: Buffer; stdout?: Buffer };
      errorOutput = `${execErr.stderr?.toString('utf8') ?? ''}\n${execErr.stdout?.toString('utf8') ?? ''}`;
    }
    expect(failed).toBe(true);
    expect(errorOutput.includes('RELEASE BUILD BLOCKED')).toBe(true);
  });
});
