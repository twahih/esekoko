import { ControlOpsClient } from './opsClient';
import type {
  StepUpResponse,
  AdminRolesResponse,
  PageEnvelope,
  DataSourcesResponse,
  SourceRunRow,
  ObservationRow,
  EvidenceRow,
  EvidenceVerifyResponse,
  AutomationGatesResponse,
  SourcesOverviewResponse,
  MarketTemplateItem,
  UnifiedEventsResponse,
  CreateMarketsFromEventResponse,
  BatchCreateMarketsResponse,
  CreateMarketFromObservationResponse,
  WeatherResolvedWindow,
  WeatherCapabilitiesResponse,
  ScheduleWeatherMarketsPayload,
  ScheduleMarketsResult,
  EconomicIndicatorInfo,
  EconomicsCapabilitiesResponse,
  ScheduleEconomicMarketsPayload,
  CreateMultiOutcomeEventPayload,
  CreateMultiOutcomeEventResponse,
  EvidenceCaptureResult,
  ConnectorRunRow,
  ConnectorProposalRow,
  PublicationCalendarResponse,
  ConnectorsResponse,
  AuditV2Row,
  WebhookRow,
  WebhookDeliveryRow,
  ApiKeyRow,
  ApiKeyUsageResponse,
} from './types/core';

export class ControlSourcesClient extends ControlOpsClient {
  // ---- M5: Data Sources, Evidence & Automation Gates ----
  getDataSources(signal?: AbortSignal): Promise<DataSourcesResponse> {
    return this.http.get<DataSourcesResponse>('/api/admin/data-sources', { signal });
  }

  createDataSource(body: {
    source_key: string;
    name: string;
    enabled: boolean;
    config: Record<string, unknown>;
    request_limit: number;
  }): Promise<{ id: number }> {
    return this.http.post('/api/admin/data-sources', body);
  }

  updateDataSource(
    sourceId: number,
    body: {
      source_key: string;
      name: string;
      enabled: boolean;
      config: Record<string, unknown>;
      request_limit: number;
    }
  ): Promise<{ ok: boolean }> {
    return this.http.put(`/api/admin/data-sources/${sourceId}`, body);
  }

  testDataSource(sourceId: number): Promise<Record<string, unknown>> {
    return this.http.post(`/api/admin/data-sources/${sourceId}/test`);
  }

  syncDataSource(sourceId: number): Promise<Record<string, unknown>> {
    return this.http.post(`/api/admin/data-sources/${sourceId}/sync`);
  }

  syncDataSourceLive(sourceId: number): Promise<Record<string, unknown>> {
    return this.http.post(`/api/admin/data-sources/${sourceId}/sync/live`);
  }

  listSourceRunsV2(
    sourceId: number,
    query: { outcome?: string; job_type?: string; limit?: number; cursor?: string; include_total?: boolean },
    signal?: AbortSignal
  ): Promise<PageEnvelope<SourceRunRow>> {
    return this.http.get<PageEnvelope<SourceRunRow>>(`/api/admin/v2/data-sources/${sourceId}/runs`, {
      query,
      signal,
    });
  }

  runNisrCpi(body: {
    period: string;
    url?: string;
    html_base64?: string;
    pdf_base64?: string;
    fetch_remote?: boolean;
    dry_run?: boolean;
  }): Promise<Record<string, unknown>> {
    return this.http.post('/api/admin/sources/nisr_cpi/run', body);
  }

  runRwandaSource(
    sourceKey: 'rpl' | 'bnr_fx' | 'bnr_cbr' | 'open_meteo' | 'rse' | 'worldbank' | 'culture',
    body: Record<string, unknown>
  ): Promise<Record<string, unknown>> {
    return this.http.post(`/api/admin/sources/${sourceKey}/run`, body);
  }

  runCultureSource(body: {
    series_code?: string;
    period?: string;
    url?: string;
    raw_text?: string;
    fetch_remote?: boolean;
    use_test_snapshot?: boolean;
    test_value?: number | string;
    subject?: string;
    dry_run?: boolean;
  }): Promise<Record<string, unknown>> {
    return this.http.post('/api/admin/sources/culture/run', body);
  }

  bnrMpcHalt(body: { market_id?: number; reason?: string }): Promise<{ halted: number[] }> {
    return this.http.post('/api/admin/bnr/mpc-halt', body);
  }

  listObservationsV2(
    query: {
      source?: string;
      series_code?: string;
      period?: string;
      release_type?: string;
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<ObservationRow>> {
    return this.http.get<PageEnvelope<ObservationRow>>('/api/admin/v2/observations', {
      query,
      signal,
    });
  }

  createObservation(body: {
    source: string;
    series_code: string;
    period: string;
    value: number;
    unit: string;
    source_url: string;
    raw_payload_id: number;
    mom_value?: number;
  }): Promise<{ id: number }> {
    return this.http.post('/api/admin/observations', body);
  }

  promoteObservation(
    obsId: number,
    body: {
      market_id: number;
      evidence_copy?: string;
      checklist?: Record<string, boolean>;
    }
  ): Promise<{ id: number }> {
    return this.http.post(`/api/admin/observations/${obsId}/promote`, body);
  }

  listEvidence(
    query: {
      run_id?: number;
      url_contains?: string;
      content_type?: string;
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<EvidenceRow>> {
    return this.http.get<PageEnvelope<EvidenceRow>>('/api/admin/evidence', { query, signal });
  }

  captureEvidence(body: {
    url?: string;
    content_base64?: string;
    content_type?: string;
    source_url?: string;
  }): Promise<EvidenceCaptureResult> {
    return this.http.post<EvidenceCaptureResult>('/api/admin/evidence/capture', body);
  }

  getEvidenceDownloadUrl(payloadId: number): string {
    return `${this.http.getBaseUrl()}/api/admin/evidence/${payloadId}`;
  }

  verifyEvidence(payloadId: number, reason = 'Operator integrity check'): Promise<EvidenceVerifyResponse> {
    return this.http.post<EvidenceVerifyResponse>(`/api/admin/evidence/${payloadId}/verify`, { reason });
  }

  getAutomationGates(signal?: AbortSignal): Promise<AutomationGatesResponse> {
    return this.http.get<AutomationGatesResponse>('/api/admin/automation-gates', { signal });
  }

  toggleAutomationGate(
    sourceKey: string,
    enabled: boolean
  ): Promise<{ source_key: string; auto_propose_enabled: boolean }> {
    return this.http.post(`/api/admin/automation-gates/${encodeURIComponent(sourceKey)}`, {
      enabled,
    });
  }

  getConnectors(signal?: AbortSignal): Promise<ConnectorsResponse> {
    return this.http.get<ConnectorsResponse>('/api/admin/connectors', { signal });
  }

  createConnector(body: {
    type: string;
    name: string;
    enabled: boolean;
    config: Record<string, unknown>;
  }): Promise<{ id: number }> {
    return this.http.post('/api/admin/connectors', body);
  }

  updateConnector(
    connectorId: number,
    body: { name: string; enabled: boolean; config: Record<string, unknown> }
  ): Promise<{ ok: boolean }> {
    return this.http.put(`/api/admin/connectors/${connectorId}`, body);
  }

  testConnector(connectorId: number): Promise<Record<string, unknown>> {
    return this.http.post(`/api/admin/connectors/${connectorId}/test`);
  }

  runConnector(connectorId: number): Promise<Record<string, unknown>> {
    return this.http.post(`/api/admin/connectors/${connectorId}/run`);
  }

  listConnectorRuns(connectorId: number, signal?: AbortSignal): Promise<ConnectorRunRow[]> {
    return this.http.get<ConnectorRunRow[]>(`/api/admin/connectors/${connectorId}/runs`, { signal });
  }

  listConnectorProposals(signal?: AbortSignal): Promise<ConnectorProposalRow[]> {
    return this.http.get<ConnectorProposalRow[]>('/api/admin/connectors/proposals', { signal });
  }

  promoteConnectorProposal(
    proposalId: number,
    body?: { evidence_copy?: string; checklist?: Record<string, boolean> }
  ): Promise<{ id: number }> {
    return this.http.post(`/api/admin/connectors/proposals/${proposalId}/promote`, body ?? {});
  }

  getPublicationCalendar(signal?: AbortSignal): Promise<PublicationCalendarResponse> {
    return this.http.get<PublicationCalendarResponse>('/api/admin/publication-calendar', { signal });
  }

  editMarket(
    marketId: number,
    body: {
      category: string;
      title: string;
      rules: string;
      source: string;
      closes_at: number;
      title_rw?: string;
      title_en?: string;
      title_fr?: string;
      rules_rw?: string;
      rules_en?: string;
      rules_fr?: string;
      event_id?: number | null;
      opens_at?: number;
      real_money_eligible?: boolean;
    }
  ): Promise<{ ok: boolean }> {
    return this.http.put(`/api/admin/markets/${marketId}`, body);
  }

  // ---- M5: Governance, Audit, Webhooks, API Keys & Settings ----
  listAuditV2(
    query: {
      source?: 'admin' | 'market' | 'all';
      actor_id?: number;
      action?: string;
      target_type?: string;
      target_id?: number;
      market_id?: number;
      outcome?: string;
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<AuditV2Row>> {
    return this.http.get<PageEnvelope<AuditV2Row>>('/api/admin/v2/audit', { query, signal });
  }

  listWebhooks(signal?: AbortSignal): Promise<WebhookRow[]> {
    return this.http.get<WebhookRow[]>('/api/admin/webhooks', { signal });
  }

  createWebhook(body: {
    url: string;
    secret: string;
    event_types: string[];
  }): Promise<{ id: number }> {
    return this.http.post('/api/admin/webhooks', body);
  }

  testWebhook(webhookId: number): Promise<WebhookDeliveryRow> {
    return this.http.post<WebhookDeliveryRow>(`/api/admin/webhooks/${webhookId}/test`);
  }

  listWebhookDeliveries(
    webhookId: number,
    query: { status?: string; event?: string; limit?: number; cursor?: string },
    signal?: AbortSignal
  ): Promise<PageEnvelope<WebhookDeliveryRow>> {
    return this.http.get<PageEnvelope<WebhookDeliveryRow>>(
      `/api/admin/webhooks/${webhookId}/deliveries`,
      { query, signal }
    );
  }

  listApiKeys(signal?: AbortSignal): Promise<ApiKeyRow[]> {
    return this.http.get<ApiKeyRow[]>('/api/admin/api-keys', { signal });
  }

  createApiKey(body: {
    name: string;
    scopes: string[];
    rate_limit: number;
  }): Promise<{ id: number; key: string }> {
    return this.http.post('/api/admin/api-keys', body);
  }

  revokeApiKey(keyId: number): Promise<{ ok: boolean }> {
    return this.http.delete(`/api/admin/api-keys/${keyId}`);
  }

  getApiKeyUsage(keyId: number, hours = 24, signal?: AbortSignal): Promise<ApiKeyUsageResponse> {
    return this.http.get<ApiKeyUsageResponse>(`/api/admin/api-keys/${keyId}/usage`, {
      query: { hours },
      signal,
    });
  }

  totpStepUp(code: string): Promise<StepUpResponse> {
    return this.http.post<StepUpResponse>('/api/admin/totp/step-up', { code });
  }

  getAdminRoles(signal?: AbortSignal): Promise<AdminRolesResponse> {
    return this.http.get<AdminRolesResponse>('/api/admin/roles', { signal });
  }

  setLogosEnabled(enabled: boolean): Promise<{ enabled: boolean }> {
    return this.http.post('/api/admin/settings/logos', { enabled });
  }

  // ---- Unified Data-to-Market Operating Model (v2) ----
  getSourcesOverview(signal?: AbortSignal): Promise<SourcesOverviewResponse> {
    return this.http.get<SourcesOverviewResponse>('/api/admin/v2/sources/overview', { signal });
  }

  getMarketTemplates(
    query?: { category?: string; event_kind?: string },
    signal?: AbortSignal
  ): Promise<{ templates: MarketTemplateItem[] }> {
    return this.http.get<{ templates: MarketTemplateItem[] }>('/api/admin/v2/market-templates', {
      query,
      signal,
    });
  }

  listUnifiedEvents(
    query?: {
      q?: string;
      kind?: '' | 'fixture' | 'group';
      category?: string;
      competition?: string;
      source_key?: string;
      status?: string;
      eligibility?: string;
      matchweek?: number;
      sort?: string;
      limit?: number;
      offset?: number;
    },
    signal?: AbortSignal
  ): Promise<UnifiedEventsResponse> {
    return this.http.get<UnifiedEventsResponse>('/api/admin/v2/events', {
      query,
      signal,
    });
  }

  createMarketsFromEvent(
    kind: 'fixture' | 'group',
    entityId: number,
    body: {
      template_key: string;
      open_at?: number | null;
      closes_at?: number | null;
      real_money_eligible?: boolean;
      creation_mode?: 'draft' | 'auto';
    }
  ): Promise<CreateMarketsFromEventResponse> {
    return this.http.post<CreateMarketsFromEventResponse>(
      `/api/admin/v2/events/${kind}/${entityId}/create-markets`,
      body
    );
  }

  batchCreateMarketsFromEvents(body: {
    entity_ids?: number[];
    apply_to_filtered?: boolean;
    q?: string;
    category?: string;
    competition?: string;
    source_key?: string;
    status?: string;
    eligibility?: string;
    matchweek?: number;
    template_key?: string;
    creation_mode: 'draft' | 'auto';
    real_money_eligible?: boolean;
    include_finished?: boolean;
  }): Promise<BatchCreateMarketsResponse> {
    return this.http.post<BatchCreateMarketsResponse>(
      '/api/admin/v2/events/batch-create-markets',
      body
    );
  }

  createMarketFromObservation(
    obsId: number,
    body: {
      category: string;
      comparison: '>=' | '>' | '<=' | '<' | '==';
      thresholds: number[];
      title_override?: string;
      event_group_id?: number | null;
      create_event_group?: boolean;
      event_group_title?: string;
      mutually_exclusive?: boolean;
      initial_status: 'draft' | 'open' | 'closed';
      closes_at?: number | null;
      real_money_eligible?: boolean;
      period_override?: string;
    }
  ): Promise<CreateMarketFromObservationResponse> {
    return this.http.post<CreateMarketFromObservationResponse>(
      `/api/admin/v2/observations/${obsId}/create-market`,
      body
    );
  }

  // ---- Flexible Weather, Economic & Multi-Outcome Market Builder ----
  getWeatherCapabilities(
    query?: {
      station_key?: string;
      variable_key?: string;
      preset?: string;
      date?: string;
      month?: string;
      start_date?: string;
      end_date?: string;
      preview_forecast?: boolean;
    },
    signal?: AbortSignal
  ): Promise<WeatherCapabilitiesResponse> {
    return this.http.get<WeatherCapabilitiesResponse>('/api/admin/v2/weather/capabilities', {
      query,
      signal,
    });
  }

  scheduleWeatherMarkets(
    body: ScheduleWeatherMarketsPayload
  ): Promise<ScheduleMarketsResult & { resolved_window: WeatherResolvedWindow }> {
    return this.http.post('/api/admin/v2/weather/schedule', body);
  }

  getEconomicsCapabilities(
    query?: { indicator_key?: string; period?: string },
    signal?: AbortSignal
  ): Promise<EconomicsCapabilitiesResponse> {
    return this.http.get<EconomicsCapabilitiesResponse>('/api/admin/v2/economics/capabilities', {
      query,
      signal,
    });
  }

  scheduleEconomicsMarkets(
    body: ScheduleEconomicMarketsPayload
  ): Promise<ScheduleMarketsResult & { indicator: EconomicIndicatorInfo }> {
    return this.http.post('/api/admin/v2/economics/schedule', body);
  }

  createMultiOutcomeEvent(
    body: CreateMultiOutcomeEventPayload
  ): Promise<CreateMultiOutcomeEventResponse> {
    return this.http.post<CreateMultiOutcomeEventResponse>(
      '/api/admin/v2/events/create-with-markets',
      body
    );
  }

}
