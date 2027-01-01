import { loadApiConfig, type ApiConfig } from '../config/apiConfig';
import { resolveFeatureFlags, type FeatureFlags } from '../config/featureFlags';
import { HttpClient, type FetchLike } from '../client/httpClient';
import { BackendAdapter } from '../adapters/backendAdapter';
import { MockAdapter } from '../adapters/mockAdapter';
import type { ExchangeApiAdapter, WebhookContractSpec } from '../contracts';
import type { ExchangeState } from '../../types';

/** Server-to-server webhook contracts (documentation only; secrets MUST live on backend). */
export const WEBHOOK_CONTRACTS: WebhookContractSpec[] = [
  {
    id: 'mtn-momo-collection',
    provider: 'mtn_momo_collection',
    method: 'POST',
    path: '/api/webhooks/momo/collection',
    verification: 'Verify MTN X-Callback-Signature / mutual TLS & reconcile via GET /collection/v1_0/requesttopay/{ref}',
    idempotencyKey: 'externalId (UUID payment reference)',
    publishedEventType: 'wallet.transaction_updated',
    samplePayload: {
      externalId: '550e8400-e29b-41d4-a716-446655440000',
      status: 'SUCCESSFUL',
      amount: '5000',
      currency: 'RWF',
    },
  },
  {
    id: 'mtn-momo-disbursement',
    provider: 'mtn_momo_disbursement',
    method: 'POST',
    path: '/api/webhooks/momo/disbursement',
    verification: 'Verify provider callback signature & reconcile via GET /disbursement/v1_0/transfer/{ref}',
    idempotencyKey: 'externalId (UUID payment reference)',
    publishedEventType: 'wallet.transaction_updated',
    samplePayload: {
      externalId: '660e8400-e29b-41d4-a716-446655440001',
      status: 'FAILED',
      amount: '2000',
      currency: 'RWF',
    },
  },
  {
    id: 'airtel-money-callback',
    provider: 'airtel_money',
    method: 'POST',
    path: '/api/webhooks/airtel/callback',
    verification: 'HMAC-SHA256 webhook signature header verified server-side (planned)',
    idempotencyKey: 'transaction.id',
    publishedEventType: 'wallet.transaction_updated',
    samplePayload: {
      transaction: { id: 'airtel_tx_demo', status_code: 'TS', message: 'Success' },
    },
  },
];

export interface ExchangeServices {
  config: ApiConfig;
  flags: FeatureFlags;
  http: HttpClient;
  core: ExchangeApiAdapter;
  suggestions: ExchangeApiAdapter;
  notifications: ExchangeApiAdapter;
  mock: MockAdapter;
  backend: BackendAdapter;
}

export function createExchangeServices(params: {
  getState: () => ExchangeState;
  setState?: (next: ExchangeState) => void;
  configOverrides?: Partial<ApiConfig>;
  flagOverrides?: Partial<FeatureFlags>;
  fetchImpl?: FetchLike;
}): ExchangeServices {
  const config = loadApiConfig({
    sessionStorageKey: 'esekoko_tab_session_token',
    ...params.configOverrides,
  });
  const flags = resolveFeatureFlags(config.mode, params.flagOverrides);
  const http = new HttpClient(config, params.fetchImpl);
  const backend = new BackendAdapter(http);
  const needsMock =
    !flags.liveCoreExchange || !flags.liveSuggestions || !flags.liveNotifications;
  const mock = needsMock
    ? new MockAdapter(params.getState, params.setState)
    : (backend as unknown as MockAdapter);

  return {
    config,
    flags,
    http,
    backend,
    mock,
    core: flags.liveCoreExchange ? backend : mock,
    suggestions: flags.liveSuggestions ? backend : mock,
    notifications: flags.liveNotifications ? backend : mock,
  };
}
