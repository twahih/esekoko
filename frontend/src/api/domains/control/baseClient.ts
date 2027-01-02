import type { HttpClient } from '../../client/httpClient';
import { createControlHttpClient } from './errors';
import type {
  AdminProfile,
  AdminLoginPayload,
  AdminLoginResponse,
  TotpSetupResponse,
  AdminSettings,
  AdminMetrics,
  AdminSearchResponse,
  HealthWorkersResponse,
  HealthPushResponse,
  HealthBackupsResponse,
  HealthSourcesResponse,
  HealthPostgresResponse,
  HealthDiagnosticsResponse,
  PageEnvelope,
} from './types/core';

export class ControlApiBase {
  readonly http: HttpClient;

  constructor(http?: HttpClient) {
    this.http = http ?? createControlHttpClient();
  }

  getAdminMe(signal?: AbortSignal): Promise<AdminProfile> {
    return this.http.get<AdminProfile>('/api/admin/me', { signal, retryAttempts: 0 });
  }

  login(payload: AdminLoginPayload): Promise<AdminLoginResponse> {
    return this.http.post<AdminLoginResponse>('/api/admin/login', payload);
  }

  totpSetup(): Promise<TotpSetupResponse> {
    return this.http.post<TotpSetupResponse>('/api/admin/totp/setup');
  }

  totpEnable(code: string): Promise<{ ok: boolean; already_enabled?: boolean }> {
    return this.http.post('/api/admin/totp/enable', { code, replace: false });
  }

  logout(): Promise<{ ok: boolean }> {
    return this.http.post('/api/logout');
  }

  getSettings(signal?: AbortSignal): Promise<AdminSettings> {
    return this.http.get<AdminSettings>('/api/admin/settings', { signal });
  }

  getMetrics(signal?: AbortSignal): Promise<AdminMetrics> {
    return this.http.get<AdminMetrics>('/api/admin/metrics', { signal });
  }

  search(q: string, limit = 20, signal?: AbortSignal): Promise<AdminSearchResponse> {
    return this.http.get<AdminSearchResponse>('/api/admin/search', {
      query: { q, limit },
      signal,
      retryAttempts: 0,
    });
  }

  getHealthWorkers(signal?: AbortSignal): Promise<HealthWorkersResponse> {
    return this.http.get<HealthWorkersResponse>('/api/admin/health/workers', { signal });
  }

  getHealthPush(signal?: AbortSignal): Promise<HealthPushResponse> {
    return this.http.get<HealthPushResponse>('/api/admin/health/push', { signal });
  }

  getHealthBackups(signal?: AbortSignal): Promise<HealthBackupsResponse> {
    return this.http.get<HealthBackupsResponse>('/api/admin/health/backups', { signal });
  }

  getHealthSources(signal?: AbortSignal): Promise<HealthSourcesResponse> {
    return this.http.get<HealthSourcesResponse>('/api/admin/health/sources', { signal });
  }

  getHealthPostgres(signal?: AbortSignal): Promise<HealthPostgresResponse> {
    return this.http.get<HealthPostgresResponse>('/api/admin/health/postgres', { signal });
  }

  getHealthDiagnostics(signal?: AbortSignal): Promise<HealthDiagnosticsResponse> {
    return this.http.get<HealthDiagnosticsResponse>('/api/admin/health/diagnostics', { signal });
  }

  getPaged<T = Record<string, unknown>>(
    path: string,
    query: Record<string, string | number | boolean | undefined> = { limit: 10 },
    signal?: AbortSignal
  ): Promise<PageEnvelope<T>> {
    return this.http.get<PageEnvelope<T>>(path, { query, signal });
  }

}
