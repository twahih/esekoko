import { ControlApiBase } from './baseClient';
import type {
  PageEnvelope,
  MarketCatalogRow,
  MarketDetailResponse,
  BulkMarketLifecycleResponse,
  NewMarketPayload,
  EventGroupItem,
  NewEventPayload,
  NbaAdminGameRow,
  RplMatchesResponse,
  SuggestionItem,
  SuggestionListResponse,
  DeterminationRow,
  AwaitingDeterminationMarketRow,
  DisputeRow,
} from './types/core';

export class ControlMarketsClient extends ControlApiBase {
  // ---- M2: Markets & Events ----
  listMarketsV2(
    query: {
      q?: string;
      status?: string;
      category?: string;
      source?: string;
      sort?: 'id_desc' | 'closes_asc' | 'closes_desc';
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<MarketCatalogRow>> {
    return this.http.get<PageEnvelope<MarketCatalogRow>>('/api/admin/v2/markets', {
      query,
      signal,
    });
  }

  getMarketDetail(marketId: number, signal?: AbortSignal): Promise<MarketDetailResponse> {
    return this.http.get<MarketDetailResponse>(`/api/markets/${marketId}`, { signal });
  }

  createMarket(body: NewMarketPayload): Promise<{ id: number; status: string }> {
    return this.http.post('/api/admin/markets', body);
  }

  updateMarket(marketId: number, body: NewMarketPayload): Promise<{ status: string }> {
    return this.http.put(`/api/admin/markets/${marketId}`, body);
  }

  cloneMarket(
    marketId: number,
    body: { opens_at: number; closes_at: number }
  ): Promise<{ id: number; status: string }> {
    return this.http.post(`/api/admin/markets/${marketId}/clone`, body);
  }

  importMarketsCsv(csv_text: string): Promise<{ ids: number[] }> {
    return this.http.post('/api/admin/markets/import', { csv_text });
  }

  scheduleMarket(
    marketId: number,
    body: { opens_at: number; closes_at: number }
  ): Promise<{ status: string }> {
    return this.http.post(`/api/admin/markets/${marketId}/schedule`, body);
  }

  publishMarket(
    marketId: number,
    body?: {
      publish_mode?: 'open_now' | 'schedule';
      opens_at?: number;
      closes_at?: number;
      review_wording?: boolean;
    }
  ): Promise<{ status: string; open_at?: number; closes_at?: number }> {
    return this.http.post(`/api/admin/markets/${marketId}/publish`, body ?? { publish_mode: 'open_now' });
  }

  suggestMarketWording(marketId: number): Promise<{ market_id: number; suggestion: Record<string, string> }> {
    return this.http.get(`/api/admin/markets/${marketId}/wording-suggestion`);
  }

  updateMarketWording(
    marketId: number,
    body: {
      yes_label_en: string;
      yes_label_fr: string;
      yes_label_rw: string;
      no_label_en: string;
      no_label_fr: string;
      no_label_rw: string;
      yes_condition_en: string;
      yes_condition_fr: string;
      yes_condition_rw: string;
      no_condition_en: string;
      no_condition_fr: string;
      no_condition_rw: string;
    }
  ): Promise<{ status: string; wording_complete: boolean; wording_reviewed: boolean }> {
    return this.http.post(`/api/admin/markets/${marketId}/wording`, body);
  }

  openMarket(marketId: number): Promise<{ status: string }> {
    return this.http.post(`/api/admin/markets/${marketId}/open`);
  }

  pauseMarket(marketId: number): Promise<{ status: string }> {
    return this.http.post(`/api/admin/markets/${marketId}/pause`);
  }

  resumeMarket(marketId: number): Promise<{ status: string }> {
    return this.http.post(`/api/admin/markets/${marketId}/resume`);
  }

  closeMarket(marketId: number): Promise<{ status: string }> {
    return this.http.post(`/api/admin/markets/${marketId}/close`);
  }

  bulkMarketLifecycle(body: {
    market_ids: number[];
    action: 'publish' | 'pause' | 'resume' | 'close';
    reason?: string;
  }): Promise<BulkMarketLifecycleResponse> {
    return this.http.post<BulkMarketLifecycleResponse>('/api/admin/v2/markets/bulk-lifecycle', body);
  }

  getStreamUrl(): string {
    return `${this.http.getBaseUrl()}/api/admin/v2/stream`;
  }

  addClarification(
    marketId: number,
    body: { text: string; text_rw: string; text_en: string; text_fr: string }
  ): Promise<{ id: number }> {
    return this.http.post(`/api/admin/markets/${marketId}/clarifications`, body);
  }

  listEvents(signal?: AbortSignal): Promise<EventGroupItem[]> {
    return this.http.get<EventGroupItem[]>('/api/events', { signal });
  }

  createEvent(body: NewEventPayload): Promise<{ id: number }> {
    return this.http.post('/api/admin/events', body);
  }

  // ---- M2: NBA & RPL Supply ----
  listNbaMarkets(signal?: AbortSignal): Promise<NbaAdminGameRow[]> {
    return this.http.get<NbaAdminGameRow[]>('/api/admin/nba/markets', { signal });
  }

  publishNbaMarkets(body: {
    game_ids: number[];
    fair_price: number;
    spread: number;
    size: number;
    inventory_cap: number;
    max_loss: number;
  }): Promise<{ published: Array<{ game_id: number; market_id: number }>; updated: Array<{ game_id: number; market_id: number }> }> {
    return this.http.post('/api/admin/nba/markets/publish', body);
  }

  setNbaLiveRisk(position_limit: number): Promise<Record<string, unknown>> {
    return this.http.post('/api/admin/nba/live-risk', { position_limit });
  }

  listRplMatches(signal?: AbortSignal): Promise<RplMatchesResponse> {
    return this.http.get<RplMatchesResponse>('/api/rpl/matches', { signal });
  }

  runRplOperator(body: {
    target: 'fixtures' | 'standings';
    html_text?: string;
    fetch_remote?: boolean;
    sync_kickoffs?: boolean;
    dry_run?: boolean;
  }): Promise<Record<string, unknown>> {
    return this.http.post('/api/admin/sources/rpl/run', body);
  }

  // ---- M2: Suggestions ----
  listSuggestions(
    query: { category?: string; status?: string; q?: string; page?: number; page_size?: number },
    signal?: AbortSignal
  ): Promise<SuggestionListResponse> {
    return this.http.get<SuggestionListResponse>('/api/suggestions', { query, signal });
  }

  updateSuggestion(
    suggestionId: number,
    body: {
      status?: string;
      admin_note?: string;
      note_visibility?: 'internal' | 'public';
      published_market_id?: number;
    }
  ): Promise<SuggestionItem> {
    return this.http.patch<SuggestionItem>(`/api/suggestions/${suggestionId}`, body);
  }

  // ---- M3: Resolutions & Disputes ----
  listDeterminations(
    query: {
      status?: string;
      market_id?: number;
      cross_check_status?: string;
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<DeterminationRow>> {
    return this.http.get<PageEnvelope<DeterminationRow>>('/api/admin/determinations', {
      query,
      signal,
    });
  }

  listAwaitingDeterminations(
    query?: { limit?: number; cursor?: string; include_total?: boolean },
    signal?: AbortSignal
  ): Promise<PageEnvelope<AwaitingDeterminationMarketRow>> {
    return this.http.get<PageEnvelope<AwaitingDeterminationMarketRow>>('/api/admin/determinations/awaiting', {
      query,
      signal,
    });
  }

  proposeDetermination(
    marketId: number,
    body: {
      outcome: string;
      observed_value: string;
      source_url: string;
      evidence_copy: string;
      raw_payload_id?: number | null;
      secondary_source?: string;
      secondary_value?: string;
      mismatch_override_reason?: string;
    }
  ): Promise<Record<string, unknown>> {
    return this.http.post(`/api/admin/markets/${marketId}/determine`, body);
  }

  approveDetermination(
    marketId: number,
    determinationId: number
  ): Promise<{ status: string; dispute_until: number }> {
    return this.http.post(`/api/admin/markets/${marketId}/determinations/${determinationId}/approve`);
  }

  rejectDetermination(
    marketId: number,
    determinationId: number,
    reason: string
  ): Promise<{ status: string }> {
    return this.http.post(`/api/admin/markets/${marketId}/determinations/${determinationId}/reject`, {
      reason,
    });
  }

  approveDeterminationsBulk(
    items: Array<{ market_id: number; determination_id: number }>
  ): Promise<{ approved: Array<{ market_id: number; determination_id: number; dispute_until: number }> }> {
    return this.http.post('/api/admin/determinations/approve-bulk', { items });
  }

  listDisputes(
    query: { status?: string; market_id?: number; limit?: number; cursor?: string; include_total?: boolean },
    signal?: AbortSignal
  ): Promise<PageEnvelope<DisputeRow>> {
    return this.http.get<PageEnvelope<DisputeRow>>('/api/admin/disputes', { query, signal });
  }

  decideDispute(
    marketId: number,
    disputeId: number,
    body: { action: 'dismiss' | 'uphold'; reason: string }
  ): Promise<{ status: string }> {
    return this.http.post(`/api/admin/markets/${marketId}/disputes/${disputeId}`, body);
  }

}
