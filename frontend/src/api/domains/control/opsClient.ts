import { ControlMarketsClient } from './marketsClient';
import type {
  PageEnvelope,
  LedgerEntryRow,
  LedgerDetailResponse,
  PaymentRow,
  AdjustmentRow,
  FinanceInvestigationsResponse,
  FinanceAccountsResponse,
  AdminUserRow,
  AdminUserDetailResponse,
  OrderRow,
  TradeRow,
  AdminRiskResponse,
  LiquidityStatusResponse,
  ModerationQueueRow,
  SupportMessageRow,
  ModerationAuditRow,
} from './types/core';

export class ControlOpsClient extends ControlMarketsClient {
  // ---- M3: Financial Integrity & Ledger ----
  getFinanceInvestigations(
    largeThreshold = 100_000,
    signal?: AbortSignal
  ): Promise<FinanceInvestigationsResponse> {
    return this.http.get<FinanceInvestigationsResponse>('/api/admin/finance/investigations', {
      query: { large_threshold: largeThreshold },
      signal,
    });
  }

  getFinanceOverview(signal?: AbortSignal): Promise<FinanceAccountsResponse> {
    return this.http.get<FinanceAccountsResponse>('/api/admin/finance', { signal });
  }

  runReconcile(): Promise<{ results: Array<Record<string, unknown>> }> {
    return this.http.post('/api/admin/reconcile');
  }

  listLedger(
    query: {
      user_id?: number;
      account?: string;
      kind?: string;
      ref?: string;
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<LedgerEntryRow>> {
    return this.http.get<PageEnvelope<LedgerEntryRow>>('/api/admin/ledger', { query, signal });
  }

  getLedgerDetail(entryId: number, signal?: AbortSignal): Promise<LedgerDetailResponse> {
    return this.http.get<LedgerDetailResponse>(`/api/admin/ledger/${entryId}`, { signal });
  }

  listPayments(
    query: {
      status?: string;
      direction?: string;
      rail?: string;
      user_id?: number;
      reference?: string;
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<PaymentRow>> {
    return this.http.get<PageEnvelope<PaymentRow>>('/api/admin/payments', { query, signal });
  }

  listAdjustments(
    query: { status?: string; market_id?: number; user_id?: number; limit?: number; cursor?: string; include_total?: boolean },
    signal?: AbortSignal
  ): Promise<PageEnvelope<AdjustmentRow>> {
    return this.http.get<PageEnvelope<AdjustmentRow>>('/api/admin/adjustments', { query, signal });
  }

  proposeAdjustment(
    marketId: number,
    body: { user_id: number; amount: number; reason: string }
  ): Promise<{ id: number; status: string }> {
    return this.http.post(`/api/admin/markets/${marketId}/adjustments`, body);
  }

  approveAdjustment(
    marketId: number,
    adjustmentId: number
  ): Promise<Record<string, unknown>> {
    return this.http.post(`/api/admin/markets/${marketId}/adjustments/${adjustmentId}/approve`);
  }

  // ---- M4: Users & Accounts ----
  listUsersV2(
    query: {
      q?: string;
      kyc_status?: string;
      role?: string;
      is_admin?: 0 | 1;
      suspended?: boolean;
      sort?: 'created_desc' | 'id_desc';
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<AdminUserRow>> {
    return this.http.get<PageEnvelope<AdminUserRow>>('/api/admin/v2/users', { query, signal });
  }

  getUserDetail(userId: number, signal?: AbortSignal): Promise<AdminUserDetailResponse> {
    return this.http.get<AdminUserDetailResponse>(`/api/admin/users/${userId}`, { signal });
  }

  decideKyc(
    userId: number,
    decision: 'approve' | 'reject',
    reason = ''
  ): Promise<{ ok: boolean; status: string }> {
    return this.http.post(`/api/admin/kyc/${userId}/${decision}`, { reason });
  }

  setUserDepositLimit(
    userId: number,
    body: { deposit_limit: number; reason: string }
  ): Promise<{ deposit_limit: number }> {
    return this.http.post(`/api/admin/users/${userId}/limits`, body);
  }

  suspendUser(
    userId: number,
    body: { days: number; reason: string }
  ): Promise<{ excluded_until: number }> {
    return this.http.post(`/api/admin/users/${userId}/suspend`, body);
  }

  assignAdminRole(
    userId: number,
    body: { role: string; reason: string }
  ): Promise<{ role: string }> {
    return this.http.post(`/api/admin/users/${userId}/role`, body);
  }

  // ---- M4: Trading Supervision, Risk & Liquidity ----
  listOrders(
    query: {
      market_id?: number;
      user_id?: number;
      status?: string;
      side?: string;
      is_bot?: 0 | 1;
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<OrderRow>> {
    return this.http.get<PageEnvelope<OrderRow>>('/api/admin/orders', { query, signal });
  }

  listTrades(
    query: {
      market_id?: number;
      user_id?: number;
      bot_only?: boolean;
      limit?: number;
      cursor?: string;
      include_total?: boolean;
    },
    signal?: AbortSignal
  ): Promise<PageEnvelope<TradeRow>> {
    return this.http.get<PageEnvelope<TradeRow>>('/api/admin/trades', { query, signal });
  }

  getRiskOverview(signal?: AbortSignal): Promise<AdminRiskResponse> {
    return this.http.get<AdminRiskResponse>('/api/admin/risk', { signal });
  }

  setRiskLimit(body: {
    user_id: number;
    market_id: number;
    position_limit: number;
    reason: string;
  }): Promise<{ ok: boolean }> {
    return this.http.post('/api/admin/risk/limits', body);
  }

  setEmergencyStop(body: { enabled: boolean; reason: string }): Promise<{ enabled: boolean }> {
    return this.http.post('/api/admin/risk/emergency-stop', body);
  }

  getLiquidityStatus(signal?: AbortSignal): Promise<LiquidityStatusResponse> {
    return this.http.get<LiquidityStatusResponse>('/api/admin/liquidity', { signal });
  }

  configureLiquidityMarket(body: {
    market_id: number;
    fair_price: number;
    spread: number;
    size: number;
    inventory_cap: number;
    max_loss: number;
  }): Promise<{ ok: boolean }> {
    return this.http.post('/api/admin/liquidity/markets', body);
  }

  setLiquidityEnabled(enabled: boolean): Promise<{ enabled: boolean }> {
    return this.http.post('/api/admin/liquidity/enabled', { enabled });
  }

  // ---- M4: Moderation & Support ----
  listModerationQueue(signal?: AbortSignal): Promise<ModerationQueueRow[]> {
    return this.http.get<ModerationQueueRow[]>('/api/admin/moderation/queue', { signal });
  }

  hideSocialPost(postId: number, reason: string): Promise<{ ok: boolean; status: string }> {
    return this.http.post(`/api/admin/moderation/posts/${postId}/hide`, { reason });
  }

  restoreSocialPost(postId: number, reason: string): Promise<{ ok: boolean; status: string }> {
    return this.http.post(`/api/admin/moderation/posts/${postId}/restore`, { reason });
  }

  dismissSocialReport(reportId: number, reason: string): Promise<{ ok: boolean; status: string }> {
    return this.http.post(`/api/admin/moderation/reports/${reportId}/dismiss`, { reason });
  }

  hideModerationCluster(
    clusterId: number,
    reason: string
  ): Promise<{ ok: boolean; status: string }> {
    return this.http.post(`/api/admin/moderation/clusters/${clusterId}/hide`, { reason });
  }

  restoreModerationCluster(
    clusterId: number,
    reason: string
  ): Promise<{ ok: boolean; status: string }> {
    return this.http.post(`/api/admin/moderation/clusters/${clusterId}/restore`, { reason });
  }

  suspendSocialUser(
    userId: number,
    body: { reason: string; days: number }
  ): Promise<{ ok: boolean; excluded_until: number }> {
    return this.http.post(`/api/admin/moderation/users/${userId}/suspend`, body);
  }

  listSupportMessages(signal?: AbortSignal): Promise<SupportMessageRow[]> {
    return this.http.get<SupportMessageRow[]>('/api/admin/support/messages', { signal });
  }

  resolveSupportMessage(
    messageId: number,
    body: { status: 'in_progress' | 'resolved'; admin_note: string }
  ): Promise<{ ok: boolean; id: number; status: string }> {
    return this.http.post(`/api/admin/support/messages/${messageId}/resolve`, body);
  }

  listModerationAudit(
    query: { limit?: number; cursor?: string },
    signal?: AbortSignal
  ): Promise<PageEnvelope<ModerationAuditRow>> {
    return this.http.get<PageEnvelope<ModerationAuditRow>>('/api/admin/moderation/audit', {
      query,
      signal,
    });
  }

}
