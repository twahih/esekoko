import { ControlSourcesClient } from './sourcesClient';
import type {
  TradingOverviewResponse,
  AdminOrderDetailResponse,
  AdminTradeDetailResponse,
  LiquidityProfileRow,
  LiquidityProfilePayload,
  LiquidityAssignPayload,
  LiquidityAssignResponse,
  LiquidityMarketsMatrixResponse,
  MarketLiquidityConfigPayload,
  LiquidityQuotePreviewRequest,
  LiquidityQuotePreviewResponse,
  TradingRiskCapacityResponse,
  TradingAuditItem,
} from './types/trading';

export class ControlTradingClient extends ControlSourcesClient {
  // ---- Trading Operations & Exchange-Wide Liquidity Management ----
  getTradingOverview(signal?: AbortSignal): Promise<TradingOverviewResponse> {
    return this.http.get<TradingOverviewResponse>('/api/admin/v2/trading/overview', { signal });
  }

  getOrderDetail(orderId: number): Promise<AdminOrderDetailResponse> {
    return this.http.get<AdminOrderDetailResponse>(`/api/admin/v2/orders/${orderId}`);
  }

  adminCancelOrder(orderId: number, reason: string): Promise<{ ok: boolean; order_id: number; status: string }> {
    return this.http.post(`/api/admin/v2/orders/${orderId}/cancel`, { reason });
  }

  getTradeDetail(tradeId: number): Promise<AdminTradeDetailResponse> {
    return this.http.get<AdminTradeDetailResponse>(`/api/admin/v2/trades/${tradeId}`);
  }

  listLiquidityProfiles(signal?: AbortSignal): Promise<{ profiles: LiquidityProfileRow[] }> {
    return this.http.get<{ profiles: LiquidityProfileRow[] }>('/api/admin/v2/liquidity/profiles', { signal });
  }

  createLiquidityProfile(body: LiquidityProfilePayload): Promise<{ profile: LiquidityProfileRow }> {
    return this.http.post<{ profile: LiquidityProfileRow }>('/api/admin/v2/liquidity/profiles', body);
  }

  updateLiquidityProfile(
    profileId: number,
    body: Partial<LiquidityProfilePayload> & { propagate?: boolean }
  ): Promise<{ profile: LiquidityProfileRow; propagated_markets: number }> {
    return this.http.put(`/api/admin/v2/liquidity/profiles/${profileId}`, body);
  }

  duplicateLiquidityProfile(profileId: number): Promise<{ profile: LiquidityProfileRow }> {
    return this.http.post(`/api/admin/v2/liquidity/profiles/${profileId}/duplicate`, {});
  }

  setLiquidityProfileStatus(
    profileId: number,
    status: 'active' | 'paused' | 'disabled',
    reason: string
  ): Promise<{ profile: LiquidityProfileRow; affected_markets: number }> {
    return this.http.post(`/api/admin/v2/liquidity/profiles/${profileId}/status`, { status, reason });
  }

  deleteLiquidityProfile(profileId: number): Promise<{ ok: boolean }> {
    return this.http.delete(`/api/admin/v2/liquidity/profiles/${profileId}`);
  }

  assignLiquidityProfile(body: LiquidityAssignPayload): Promise<LiquidityAssignResponse> {
    return this.http.post<LiquidityAssignResponse>('/api/admin/v2/liquidity/profiles/assign', body);
  }

  listLiquidityMarkets(
    query?: { category?: string; status?: string; search?: string; limit?: number },
    signal?: AbortSignal
  ): Promise<LiquidityMarketsMatrixResponse> {
    return this.http.get<LiquidityMarketsMatrixResponse>('/api/admin/v2/liquidity/markets', {
      query,
      signal,
    });
  }

  configureMarketLiquidityV2(
    marketId: number,
    body: MarketLiquidityConfigPayload
  ): Promise<{ ok: boolean; config: Record<string, unknown> }> {
    return this.http.post(`/api/admin/v2/liquidity/markets/${marketId}`, body);
  }

  marketLiquidityAction(
    marketId: number,
    action: 'pause' | 'resume' | 'refresh',
    reason?: string
  ): Promise<{ ok: boolean; config: Record<string, unknown> }> {
    return this.http.post(`/api/admin/v2/liquidity/markets/${marketId}/${action}`, {
      reason: reason ?? `Operator ${action} liquidity`,
    });
  }

  previewLiquidityQuotes(
    body: LiquidityQuotePreviewRequest
  ): Promise<LiquidityQuotePreviewResponse> {
    return this.http.post<LiquidityQuotePreviewResponse>('/api/admin/v2/liquidity/preview', body);
  }

  getTradingRiskCapacity(signal?: AbortSignal): Promise<TradingRiskCapacityResponse> {
    return this.http.get<TradingRiskCapacityResponse>('/api/admin/v2/trading/risk', { signal });
  }

  setMarketTradingLimits(
    marketId: number,
    body: { max_order_size: number | null; halt_reason: string; reason: string }
  ): Promise<{ ok: boolean; market: { id: number; max_order_size: number | null; halt_reason: string } }> {
    return this.http.post(`/api/admin/v2/trading/markets/${marketId}/limits`, body);
  }

  getTradingAudit(limit = 50, signal?: AbortSignal): Promise<{ items: TradingAuditItem[] }> {
    return this.http.get<{ items: TradingAuditItem[] }>('/api/admin/v2/trading/audit', {
      query: { limit },
      signal,
    });
  }

}
