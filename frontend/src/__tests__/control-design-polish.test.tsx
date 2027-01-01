import { describe, expect, it } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  formatShortEpoch,
  formatSourceName,
  humanizeStatus,
  pluralizeCount,
  sideTextTone,
  statusTextTone,
} from '../control/format';
import {
  applyControlTheme,
  CONTROL_THEME_STORAGE_KEY,
  getInitialControlTheme,
} from '../control/theme';

const TEST_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = resolve(TEST_DIR, '../../..');
const CONTROL_DIR = resolve(ROOT_DIR, 'frontend/src/control');

describe('Control Centre — Exchange-Grade Design, Theme & Hygiene', () => {
  it('configures control.html with Esekoko branding, IBM Plex Mono, and pre-paint theme script', () => {
    const html = readFileSync(resolve(ROOT_DIR, 'frontend/control.html'), 'utf-8');
    expect(html).toContain('/logo/favicon.svg');
    expect(html).toContain('IBM+Plex+Mono');
    expect(html).toContain(CONTROL_THEME_STORAGE_KEY);
    expect(html).toContain("classList.toggle('dark'");
  });

  it('defines light and dark Esekoko semantic tokens, autofill overrides, and calm tabs in control.css', () => {
    const css = readFileSync(resolve(CONTROL_DIR, 'control.css'), 'utf-8');
    expect(css).toContain('@custom-variant dark');
    expect(css).toContain(':root.dark');
    expect(css).toContain('#08140F');
    expect(css).toContain('#00875F');
    expect(css).toContain('#2EE6A6');
    expect(css).toContain('input:-webkit-autofill');
    expect(css).toContain('var(--cc-accent-bg)');
    // Binary YES/NO use Cobalt / Rose rather than emerald green
    expect(css).toContain('--cc-yes: #1763D6');
    expect(css).toContain('--cc-no: #C22F6B');
    expect(css).toContain('--cc-yes: #6FA8FF');
    expect(css).toContain('--cc-no: #FB7185');
  });

  it('resolves stored theme cleanly and persists theme toggling via localStorage', () => {
    expect(CONTROL_THEME_STORAGE_KEY).toBe('esokoko-control-theme');
    expect(getInitialControlTheme()).toBe('light');

    const prevStorage = globalThis.localStorage;
    const prevWindow = globalThis.window;
    const store = new Map<string, string>();
    const fakeStorage = {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    };
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: fakeStorage,
    });
    Object.defineProperty(globalThis, 'window', {
      configurable: true,
      value: {
        localStorage: fakeStorage,
        matchMedia: () => ({ matches: false }),
      },
    });
    try {
      store.set(CONTROL_THEME_STORAGE_KEY, 'dark');
      expect(getInitialControlTheme()).toBe('dark');
      store.set(CONTROL_THEME_STORAGE_KEY, 'light');
      expect(getInitialControlTheme()).toBe('light');
      store.delete(CONTROL_THEME_STORAGE_KEY);
      expect(getInitialControlTheme()).toBe('light');
      applyControlTheme('dark');
      expect(store.get(CONTROL_THEME_STORAGE_KEY)).toBe('dark');
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: prevStorage,
      });
      Object.defineProperty(globalThis, 'window', {
        configurable: true,
        value: prevWindow,
      });
    }
  });

  it('formats Rwanda & venue sources, binary sides, pluralized counts, and statuses cleanly', () => {
    expect(formatSourceName('nisr_cpi')).toBe('NISR Consumer Price Index');
    expect(formatSourceName('bnr_cbr')).toBe('BNR Policy Rate (CBR)');
    expect(formatSourceName('rpl_official')).toBe('Rwanda Premier League Matchday');
    expect(formatSourceName('custom_feed')).toBe('Custom Feed');
    expect(formatSourceName('nisr_cpi', 'Official CPI Override')).toBe('Official CPI Override');

    expect(pluralizeCount(0, 'order')).toBe('0 orders');
    expect(pluralizeCount(1, 'order')).toBe('1 order');
    expect(pluralizeCount(1250, 'trade')).toBe('1,250 trades');

    expect(sideTextTone('yes')).toBe('text-[var(--cc-yes)]');
    expect(sideTextTone('NO')).toBe('text-[var(--cc-no)]');
    expect(sideTextTone('other')).toBe('text-[var(--cc-muted)]');
    expect(sideTextTone('yes').includes('nominal')).toBe(false);

    expect(statusTextTone('open')).toBe('text-[var(--cc-nominal)]');
    expect(statusTextTone('disputed')).toBe('text-[var(--cc-critical)]');
    expect(statusTextTone('paused')).toBe('text-[var(--cc-warning)]');

    expect(humanizeStatus('under_review')).toBe('Under review');
    expect(/^\d{2}-\d{2} \d{2}:\d{2} CAT$/.test(formatShortEpoch(1700000000))).toBe(true);
  });

  it('implements operator trust fixes across overview, login, markets, and surveillance workspaces', () => {
    const login = readFileSync(resolve(CONTROL_DIR, 'components/LoginGate.tsx'), 'utf-8');
    expect(login).toContain('••••••');
    expect(login.includes('placeholder="123456"')).toBe(false);

    const overview = readFileSync(resolve(CONTROL_DIR, 'components/OverviewView.tsx'), 'utf-8');
    expect(overview).toContain('RWF / contract');
    expect(overview).toContain('pluralizeCount');
    expect(overview).toContain('formatConfirmationProgress');
    expect(overview).toContain('Unable to load active markets:');
    expect(overview).toContain('Queue triage');
    expect(overview).toContain('Telemetry refresh cadence');

    const markets = readFileSync(resolve(CONTROL_DIR, 'components/MarketsWorkspace.tsx'), 'utf-8');
    expect(markets).toContain('YES last / mid');
    expect(markets).toContain('bulkMarketLifecycle');
    expect(markets).toContain('Export CSV');

    const trading = readFileSync(resolve(CONTROL_DIR, 'components/TradingWorkspace.tsx'), 'utf-8');
    expect(trading).toContain('Surveillance alerts & price jumps');
    expect(trading).toContain('Share of OI');
    expect(trading).toContain('Self-cross trades');
  });

  it('keeps all Control Centre workspace components free of legacy CRM palette hexes and dev jargon', () => {
    const componentsDir = resolve(CONTROL_DIR, 'components');
    const files = readdirSync(componentsDir).filter((f) => f.endsWith('.tsx'));
    expect(files.length >= 15).toBe(true);

    const legacyHexes = [
      '#0F172A',
      '#F8FAFC',
      '#F1F5F9',
      '#E2E8F0',
      '#CBD5E1',
      '#059669',
      '#B91C1C',
      '#1D4ED8',
    ];
    const forbiddenCopy = [
      'HttpOnly',
      'CSRF tokens',
      'Two-admin rule',
      'Not yet instrumented',
      'Always manual',
      'Manual gated',
      'Cursor-paginated',
      'SQLite backups',
      'PostgreSQL parity',
      'raw_payload #',
    ];

    for (const file of files) {
      const content = readFileSync(resolve(componentsDir, file), 'utf-8');
      for (const hex of legacyHexes) {
        expect(content.includes(hex)).toBe(false);
      }
      expect(/\bbg-white\b/.test(content)).toBe(false);
      for (const phrase of forbiddenCopy) {
        expect(content.includes(phrase)).toBe(false);
      }
    }
  });
});

