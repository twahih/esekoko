export type ApiAdapterMode = 'mock' | 'backend';
export type RealtimeTransportPreference = 'auto' | 'ws' | 'sse' | 'polling' | 'off';
export type MockScenario = 'normal' | 'slow' | 'error' | 'empty';

export interface ApiConfig {
  baseUrl: string;
  mode: ApiAdapterMode;
  timeoutMs: number;
  retryAttempts: number;
  retryBaseDelayMs: number;
  withCredentials: boolean;
  csrfEnabled: boolean;
  sessionStorageKey?: string;
  realtime: {
    transport: RealtimeTransportPreference;
    wsUrl: string;
    sseUrl: string;
    pollingIntervalMs: number;
    heartbeatIntervalMs: number;
    reconnectBaseMs: number;
    reconnectMaxMs: number;
    staleAfterMs: number;
  };
  webhooks: {
    /** Documentation-only relative paths implemented on the server (never called from browser). */
    momoCollectionCallbackPath: string;
    momoDisbursementCallbackPath: string;
    airtelCallbackPath: string;
  };
  playMoneyOnly: true;
}

function readEnv(key: string): string | undefined {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    if (metaEnv && key in metaEnv) return metaEnv[key];
  } catch {
    // Non-Vite runtime (e.g. tsx CLI tests)
  }
  if (typeof process !== 'undefined' && process.env) {
    return process.env[key];
  }
  return undefined;
}

function readApiModeEnv(): string | undefined {
  try {
    const val = import.meta.env?.VITE_API_MODE;
    if (val !== undefined) return val;
  } catch {
    // Non-Vite runtime (e.g. tsx CLI tests)
  }
  if (typeof process !== 'undefined' && process.env) {
    return process.env.VITE_API_MODE;
  }
  return undefined;
}

export function loadApiConfig(overrides: Partial<ApiConfig> = {}): ApiConfig {
  const modeEnv = readApiModeEnv();
  const mode: ApiAdapterMode = overrides.mode ?? (modeEnv === 'backend' ? 'backend' : 'mock');
  const baseUrl = (readEnv('VITE_API_BASE_URL') ?? '').replace(/\/+$/, '');
  const transportEnv = readEnv('VITE_REALTIME_TRANSPORT');
  const transport: RealtimeTransportPreference =
    transportEnv === 'ws' ||
    transportEnv === 'sse' ||
    transportEnv === 'polling' ||
    transportEnv === 'off'
      ? transportEnv
      : 'auto';

  const baseWs = baseUrl
    ? baseUrl.replace(/^http/i, 'ws')
    : typeof window !== 'undefined'
      ? `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}`
      : 'ws://localhost:8000';

  const config: ApiConfig = {
    baseUrl,
    mode,
    timeoutMs: Number(readEnv('VITE_API_TIMEOUT_MS')) || 12_000,
    retryAttempts: Number(readEnv('VITE_API_RETRY_ATTEMPTS')) || 2,
    retryBaseDelayMs: 300,
    withCredentials: true, // Required for FastAPI HttpOnly Strict session cookie
    csrfEnabled: overrides.csrfEnabled ?? mode === 'backend',
    realtime: {
      transport,
      wsUrl: readEnv('VITE_WS_URL') ?? `${baseWs}/ws/exchange`,
      sseUrl: readEnv('VITE_SSE_URL') ?? `${baseUrl}/api/markets/stream`,
      pollingIntervalMs: Number(readEnv('VITE_POLLING_INTERVAL_MS')) || 10_000,
      heartbeatIntervalMs: 25_000,
      reconnectBaseMs: 1_000,
      reconnectMaxMs: 30_000,
      staleAfterMs: 45_000,
    },
    webhooks: {
      momoCollectionCallbackPath: '/api/webhooks/momo/collection',
      momoDisbursementCallbackPath: '/api/webhooks/momo/disbursement',
      airtelCallbackPath: '/api/webhooks/airtel/callback',
    },
    playMoneyOnly: true,
    ...overrides,
  };

  return config;
}
