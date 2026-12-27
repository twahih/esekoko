export interface Market {
  id: number;
  event_id: number | null;
  category: string;
  title: string;
  title_rw: string;
  title_en: string;
  title_fr: string;
  rules: string;
  rules_rw: string;
  rules_en: string;
  rules_fr: string;
  source: string;
  closes_at: number;
  open_at: number;
  expected_publication_at: number | null;
  latest_determination_at: number | null;
  delay_policy: string;
  revision_policy: string;
  cancellation_policy: string;
  void_due: boolean;
  outcome: string | null;
  evidence: string | null;
  event_title: string | null;
  event_title_rw: string | null;
  event_title_en: string | null;
  event_title_fr: string | null;
  event_mutually_exclusive: boolean;
  status: string;
  volume: number;
  last: number | null;
  ask_yes: number | null;
  ask_no: number | null;
}

export interface MarketDetail extends Market {
  book: { yes: [number, number][]; no: [number, number][] };
  history: [number, number][];
  determination: {
    id: number;
    outcome: string;
    observed_value: string;
    source_url: string;
    evidence_copy: string;
    proposed_at: number;
    approved_at: number | null;
    dispute_until: number | null;
    status: string;
  } | null;
  viewer_has_traded: boolean;
  viewer_disputed: boolean;
  can_dispute: boolean;
  disputes: { id: number; status: string; reason: string; created: number }[];
  audit: { action: string; from_status: string | null; to_status: string | null; created: number }[];
  clarifications: {
    text: string;
    text_rw: string;
    text_en: string;
    text_fr: string;
    created: number;
    author_name: string;
  }[];
}

export interface MarketEvent {
  id: number;
  category: string;
  title: string;
  title_rw: string;
  title_en: string;
  title_fr: string;
  description: string;
  description_rw: string;
  description_en: string;
  description_fr: string;
  mutually_exclusive: boolean;
  markets: Market[];
}

export interface AppConfig {
  mode: "play" | "real";
  fee: number;
  licence: string;
  brand: {
    name: string;
    default_locale: "rw" | "en" | "fr";
    locales: ("rw" | "en" | "fr")[];
    logo: { light: string; dark: string };
  };
}

export interface Account {
  id: number;
  name: string;
  balance: number;
  available: number;
  is_admin: boolean;
  phone?: string;
  deposit_limit?: number;
  excluded_until?: number;
  kyc_status?: string;
  phone_verified?: boolean;
  payments?: { id: number; direction: string; amount: number; status: string }[];
}

export interface Portfolio {
  balance: number;
  available: number;
  value: number;
  profit_loss: number;
  positions: Array<Market & {
    yes: number;
    no: number;
    chance: number;
    mark_value: number;
    cashout: { contracts: number; receive: number } | null;
  }>;
  orders: Array<{
    id: number;
    market_id: number;
    side: "yes" | "no";
    price: number;
    remaining: number;
    title: string;
    title_rw: string;
    title_en: string;
    title_fr: string;
    market_status: string;
  }>;
  settled: Array<Market & {
    profit_loss: number;
    determination: {
      outcome: string;
      observed_value: string;
      source_url: string;
      evidence_copy: string;
      approved_at: number;
    } | null;
  }>;
}

export interface Notification {
  id: string;
  type: "filled" | "closing_soon" | "settled";
  market_id: number;
  title: string;
  title_rw: string;
  title_en: string;
  title_fr: string;
  created: number;
  quantity?: number;
  price?: number;
  outcome?: string;
  evidence?: string;
  status?: string;
}

export interface AdminAccount {
  id: number;
  name: string;
  phone: string;
  role: "owner" | "market_creator" | "resolver" | "support" | "finance" | "read_only";
  totp_enabled: boolean;
}

export interface AdminDashboard {
  active_users: number;
  volume: number;
  open_interest: number;
  fees: number;
  bot_profit_loss: number;
  pending_tasks: Record<string, number>;
  integrations: Record<string, { provider: string; status: string }>;
  ledger: {
    zero_sum: boolean;
    balances_match: boolean;
    user_mismatches: number;
    system_mismatches: number;
  };
}

export interface AdminUser {
  id: number;
  phone: string;
  name: string;
  is_admin: boolean;
  admin_role: string;
  kyc_status: string;
  balance: number;
  deposit_limit: number;
  excluded_until: number;
  created: number;
}

export interface AdminUserDetail {
  user: AdminUser;
  positions: Array<{ market_id: number; yes: number; no: number; title: string; status: string }>;
  ledger: Array<{ id: number; amount: number; kind: string; ref: string | null; created: number }>;
  orders: Array<{ id: number; market_id: number; side: string; price: number; remaining: number; status: string; title: string }>;
}

export interface AdminFinance {
  accounts: Array<{ name: string; balance: number }>;
  ledger: Array<{
    id: number;
    user_id: number | null;
    account: string;
    amount: number;
    kind: string;
    ref: string | null;
    created: number;
    user_name: string | null;
  }>;
  payments: Array<{
    id: number;
    user_id: number;
    direction: string;
    amount: number;
    reference: string;
    status: string;
    created: number;
    user_name: string;
  }>;
}

export interface AdminRisk {
  trades: Array<{
    id: number;
    market_id: number;
    yes_price: number;
    qty: number;
    created: number;
    previous_price: number | null;
    title: string;
    closes_at: number;
    taker_user: number;
    maker_user: number;
    taker_name: string;
    maker_name: string;
  }>;
  limits: Array<{
    user_id: number;
    market_id: number;
    position_limit: number;
    reason: string;
    user_name: string;
    market_title: string;
  }>;
  positions: Array<{
    user_id: number;
    market_id: number;
    yes: number;
    no: number;
    user_name: string;
    market_title: string;
  }>;
  emergency_stop: boolean;
}

export interface AdminSettings {
  mode: "play" | "real";
  fee: number;
  dispute_window_seconds: number;
  payment_provider: string;
  emergency_stop: boolean;
  liquidity_enabled: boolean;
}

export interface ConnectorField {
  key: string;
  label: string;
  type: "text" | "url" | "secret" | "number" | "select";
  required: boolean;
  options?: string[];
}

export interface ConnectorDefinition {
  id: string;
  category: string;
  name: string;
  description: string;
  status: "verified" | "unverified" | "planned";
  schema: ConnectorField[];
  secret_fields: string[];
}

export interface ConnectorInstance {
  id: number;
  type: string;
  name: string;
  enabled: boolean;
  config: Record<string, string | number | boolean>;
  last_run_at: number | null;
  last_error: string | null;
  next_run_at: number;
  created: number;
  updated: number;
}

export interface ConnectorRun {
  id: number;
  connector_id: number;
  status: string;
  started_at: number;
  completed_at: number | null;
  last_error: string | null;
  result: string | null;
}

export interface ConnectorProposal {
  id: number;
  connector_id: number;
  market_id: number;
  proposed_outcome: "yes" | "no";
  observed_value: string;
  raw_response: string;
  source_url: string;
  status: string;
  created: number;
  type: string;
  name: string;
}

export interface AdminWebhook {
  id: number;
  url: string;
  event_types: string;
  enabled: boolean;
  created: number;
}

export interface AdminApiKey {
  id: number;
  name: string;
  prefix: string;
  scopes: string;
  rate_limit: number;
  enabled: boolean;
  created: number;
  last_used_at: number | null;
}

export interface AdminAudit {
  admin: Array<{
    id: number;
    actor_id: number;
    action: string;
    target_type: string;
    target_id: number | null;
    details: string;
    created: number;
    actor_name: string | null;
  }>;
  market: Array<{
    id: number;
    market_id: number;
    action: string;
    from_status: string | null;
    to_status: string | null;
    details: string;
    created: number;
    actor_name: string | null;
  }>;
}

export interface Quote {
  contracts: number;
  average_price: number | null;
  estimated_cost: number;
  max_cost: number;
  fee: number;
  payout: number;
  profit: number;
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(message: string, status: number, code: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

let csrfToken = "";

async function ensureCsrf() {
  if (csrfToken) return;
  const response = await fetch("/api/csrf", { credentials: "include" });
  if (!response.ok) throw new ApiError("Could not create CSRF token", response.status, "csrf");
  const body = await response.json() as { token: string };
  csrfToken = body.token;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method ?? "GET").toUpperCase();
  const headers = new Headers(init?.headers);
  if (["POST", "PUT", "PATCH", "DELETE"].includes(method)) {
    await ensureCsrf();
    headers.set("X-CSRF-Token", csrfToken);
  }
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(path, {
    credentials: "include",
    ...init,
    headers,
  });
  const bodyText = await response.text();
  let body: unknown = bodyText;
  if (bodyText) {
    try {
      body = JSON.parse(bodyText) as unknown;
    } catch {
      body = bodyText;
    }

  }
  if (!response.ok) {
    const responseBody = typeof body === "object" && body !== null ? body : null;
    const code = responseBody && "code" in responseBody && typeof responseBody.code === "string"
      ? responseBody.code
      : response.status === 401
        ? "auth_required"
        : response.status === 403
          ? "permission_denied"
          : response.status === 404
            ? "not_found"
            : response.status === 409
              ? "conflict"
              : response.status === 422
                ? "invalid_request"
                : response.status === 429
                  ? "rate_limited"
                  : response.status >= 500
                    ? "server_error"
                    : "request_failed";
    throw new ApiError(response.statusText || "Request failed", response.status, code);
  }
  return body as T;
}

export function getConfig() {
  return request<AppConfig>("/api/config");
}

export function getEvents() {
  return request<MarketEvent[]>("/api/events");
}

export function getMarkets() {
  return request<Market[]>("/api/markets");
}

export function getMarket(marketId: number) {
  return request<MarketDetail>(`/api/markets/${marketId}`);
}

export async function getAccount(): Promise<Account | null> {
  try {
    return await request<Account>("/api/me");
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export function getPortfolio() {
  return request<Portfolio>("/api/portfolio");
}

export function getNotifications() {
  return request<Notification[]>("/api/notifications");
}

export function registerAccount(input: { name: string; phone: string; password: string; adult: boolean }) {
  return request<{ ok: boolean }>("/api/register", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function loginAccount(input: { phone: string; password: string }) {
  return request<{ ok: boolean }>("/api/login", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function startPhoneVerification() {
  return request<{ ok: boolean; code?: string }>("/api/phone-verification/start", {
    method: "POST",
  });
}

export function verifyPhone(code: string) {
  return request<{ ok: boolean }>("/api/phone-verification/verify", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
}

export function requestPasswordReset(phone: string) {
  return request<{ ok: boolean; token?: string }>("/api/password-reset/request", {
    method: "POST",
    body: JSON.stringify({ phone }),
  });
}

export function confirmPasswordReset(token: string, password: string) {
  return request<{ ok: boolean }>("/api/password-reset/confirm", {
    method: "POST",
    body: JSON.stringify({ token, password }),
  });
}

export function logoutAccount() {
  return request<{ ok: boolean }>("/api/logout", { method: "POST" });
}

export function getQuote(marketId: number, side: "yes" | "no", amount: number, maxPrice: number) {
  return request<Quote>("/api/quote", {
    method: "POST",
    body: JSON.stringify({ market_id: marketId, side, amount, max_price: maxPrice }),
  });
}

export function placeQuickBet(
  marketId: number,
  side: "yes" | "no",
  amount: number,
  maxPrice: number,
) {
  return request<{ contracts: number }>("/api/quick-bets", {
    method: "POST",
    body: JSON.stringify({ market_id: marketId, side, amount, max_price: maxPrice }),
  });
}

export function placeLimitOrder(
  marketId: number,
  side: "yes" | "no",
  price: number,
  quantity: number,
) {
  return request<{ resting: number; filled: number }>("/api/orders", {
    method: "POST",
    body: JSON.stringify({ market_id: marketId, side, price, qty: quantity }),
  });
}

export function cashOut(marketId: number, side: "yes" | "no", quantity: number) {
  return request<{ contracts: number; receive: number; unfilled: number }>("/api/positions/cashout", {
    method: "POST",
    body: JSON.stringify({ market_id: marketId, side, qty: quantity }),
  });
}

export function fileDispute(marketId: number, reason: string) {
  return request<{ id: number; status: string }>(`/api/markets/${marketId}/disputes`, {
    method: "POST",
    body: JSON.stringify({ reason }),
  });
}

export function cancelOrder(orderId: number) {
  return request<{ ok: boolean }>(`/api/orders/${orderId}`, { method: "DELETE" });
}

export function setDepositLimit(amount: number) {
  return request<{ ok: boolean }>("/api/limits/deposit", {
    method: "POST",
    body: JSON.stringify({ amount }),
  });
}

export function excludeAccount(days: number) {
  return request<{ excluded_until: number }>("/api/limits/exclude", {
    method: "POST",
    body: JSON.stringify({ days }),
  });
}

export function makePayment(direction: "deposit" | "withdraw", amount: number) {
  return request<{ id: number; status: string }>(direction === "deposit" ? "/api/deposit" : "/api/withdraw", {
    method: "POST",
    body: JSON.stringify({ amount }),
  });
}

export function refreshPayment(paymentId: number) {
  return request<{ id: number; status: string }>(`/api/payments/${paymentId}/refresh`, {
    method: "POST",
  });
}

export async function getAdminAccount(): Promise<AdminAccount | null> {
  try {
    return await request<AdminAccount>("/api/admin/me");
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

export function adminLogin(input: { phone: string; password: string; totp_code?: string }) {
  return request<{ ok: boolean; role: string }>("/api/admin/login", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function adminLogout() {
  return request<{ ok: boolean }>("/api/logout", { method: "POST" });
}

export function setupTotp() {
  return request<{ secret: string; uri: string }>("/api/admin/totp/setup", { method: "POST" });
}

export function enableTotp(code: string) {
  return request<{ ok: boolean }>("/api/admin/totp/enable", {
    method: "POST",
    body: JSON.stringify({ code }),
  });
}

export function getAdminDashboard() {
  return request<AdminDashboard>("/api/admin/dashboard");
}

export function getAdminMarkets() {
  return request<Market[]>("/api/admin/markets");
}

export function createAdminMarket(input: Record<string, unknown>) {
  return request<{ id: number; status: string }>("/api/admin/markets", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function editAdminMarket(marketId: number, input: Record<string, unknown>) {
  return request<{ status: string }>(`/api/admin/markets/${marketId}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function cloneAdminMarket(marketId: number, opensAt: number, closesAt: number) {
  return request<{ id: number; status: string }>(`/api/admin/markets/${marketId}/clone`, {
    method: "POST",
    body: JSON.stringify({ opens_at: opensAt, closes_at: closesAt }),
  });
}

export function importAdminMarkets(csvText: string) {
  return request<{ ids: number[] }>("/api/admin/markets/import", {
    method: "POST",
    body: JSON.stringify({ csv_text: csvText }),
  });
}

export function scheduleAdminMarket(marketId: number, opensAt: number, closesAt: number) {
  return request<{ status: string }>(`/api/admin/markets/${marketId}/schedule`, {
    method: "POST",
    body: JSON.stringify({ opens_at: opensAt, closes_at: closesAt }),
  });
}

export function pauseAdminMarket(marketId: number) {
  return request<{ status: string }>(`/api/admin/markets/${marketId}/pause`, { method: "POST" });
}

export function resumeAdminMarket(marketId: number) {
  return request<{ status: string }>(`/api/admin/markets/${marketId}/resume`, { method: "POST" });
}

export function closeAdminMarket(marketId: number) {
  return request<{ status: string }>(`/api/admin/markets/${marketId}/close`, { method: "POST" });
}

export function proposeAdminDetermination(
  marketId: number,
  input: { outcome: string; observed_value: string; source_url: string; evidence_copy: string },
) {
  return request<{ id: number; status: string }>(`/api/admin/markets/${marketId}/determine`, {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function approveAdminDetermination(marketId: number, determinationId: number) {
  return request<{ status: string; dispute_until: number }>(
    `/api/admin/markets/${marketId}/determinations/${determinationId}/approve`,
    { method: "POST" },
  );
}

export function rejectAdminDetermination(marketId: number, determinationId: number, reason: string) {
  return request<{ status: string }>(
    `/api/admin/markets/${marketId}/determinations/${determinationId}/reject`,
    { method: "POST", body: JSON.stringify({ reason }) },
  );
}

export function decideAdminDispute(
  marketId: number,
  disputeId: number,
  action: "dismiss" | "uphold",
  reason: string,
) {
  return request<{ status: string }>(`/api/admin/markets/${marketId}/disputes/${disputeId}`, {
    method: "POST",
    body: JSON.stringify({ action, reason }),
  });
}

export function getAdminUsers(query = "") {
  return request<AdminUser[]>(`/api/admin/users?q=${encodeURIComponent(query)}`);
}

export function getAdminUser(userId: number) {
  return request<AdminUserDetail>(`/api/admin/users/${userId}`);
}

export function setAdminUserLimit(userId: number, depositLimit: number, reason: string) {
  return request<{ deposit_limit: number }>(`/api/admin/users/${userId}/limits`, {
    method: "POST",
    body: JSON.stringify({ deposit_limit: depositLimit, reason }),
  });
}

export function suspendAdminUser(userId: number, days: number, reason: string) {
  return request<{ excluded_until: number }>(`/api/admin/users/${userId}/suspend`, {
    method: "POST",
    body: JSON.stringify({ days, reason }),
  });
}

export function assignAdminRole(userId: number, role: string, reason: string) {
  return request<{ role: string }>(`/api/admin/users/${userId}/role`, {
    method: "POST",
    body: JSON.stringify({ role, reason }),
  });
}

export function getAdminFinance() {
  return request<AdminFinance>("/api/admin/finance");
}

export function getAdminRisk() {
  return request<AdminRisk>("/api/admin/risk");
}

export function setAdminRiskLimit(input: {
  user_id: number;
  market_id: number;
  position_limit: number;
  reason: string;
}) {
  return request<{ ok: boolean }>("/api/admin/risk/limits", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function setEmergencyStop(enabled: boolean, reason: string) {
  return request<{ enabled: boolean }>("/api/admin/risk/emergency-stop", {
    method: "POST",
    body: JSON.stringify({ enabled, reason }),
  });
}

export function getAdminSettings() {
  return request<AdminSettings>("/api/admin/settings");
}

export function getAdminConnectors() {
  return request<{ registry: ConnectorDefinition[]; instances: ConnectorInstance[] }>(
    "/api/admin/connectors");
}

export function saveAdminConnector(input: {
  type: string;
  name: string;
  enabled: boolean;
  config: Record<string, string | number | boolean>;
}) {
  return request<{ id: number }>("/api/admin/connectors", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function updateAdminConnector(
  connectorId: number,
  input: {
    name: string;
    enabled: boolean;
    config: Record<string, string | number | boolean>;
  },
) {
  return request<{ ok: boolean }>(`/api/admin/connectors/${connectorId}`, {
    method: "PUT",
    body: JSON.stringify(input),
  });
}

export function testAdminConnector(connectorId: number) {
  return request<{ ok: boolean; status?: string; detail?: string; value?: string; proposed_outcome?: string }>(
    `/api/admin/connectors/${connectorId}/test`, { method: "POST" });
}

export function runAdminConnector(connectorId: number) {
  return request<Record<string, unknown>>(`/api/admin/connectors/${connectorId}/run`, {
    method: "POST",
  });
}

export function getAdminConnectorRuns(connectorId: number) {
  return request<ConnectorRun[]>(`/api/admin/connectors/${connectorId}/runs`);
}

export function getAdminConnectorProposals() {
  return request<ConnectorProposal[]>("/api/admin/connectors/proposals");
}

export function getAdminWebhooks() {
  return request<AdminWebhook[]>("/api/admin/webhooks");
}

export function saveAdminWebhook(input: {
  url: string;
  secret: string;
  event_types: string[];
}) {
  return request<{ id: number }>("/api/admin/webhooks", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function testAdminWebhook(webhookId: number) {
  return request<{ status: string; attempts: number; last_error: string | null }>(
    `/api/admin/webhooks/${webhookId}/test`, { method: "POST" });
}

export function getAdminApiKeys() {
  return request<AdminApiKey[]>("/api/admin/api-keys");
}

export function createAdminApiKey(input: {
  name: string;
  scopes: string[];
  rate_limit: number;
}) {
  return request<{ id: number; key: string }>("/api/admin/api-keys", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function revokeAdminApiKey(keyId: number) {
  return request<{ ok: boolean }>(`/api/admin/api-keys/${keyId}`, { method: "DELETE" });
}

export function getAdminAudit() {
  return request<AdminAudit>("/api/admin/audit");
}

export function getAdminLiquidity() {
  return request<{
    enabled: boolean;
    balance: number;
    markets: Array<{
      market_id: number;
      title: string;
      fair_price: number;
      spread: number;
      size: number;
      inventory_cap: number;
      max_loss: number;
      loss_used: number;
      remaining_headroom: number;
    }>;
  }>("/api/admin/liquidity");
}

export function configureAdminLiquidity(input: {
  market_id: number;
  fair_price: number;
  spread: number;
  size: number;
  inventory_cap: number;
  max_loss: number;
}) {
  return request<{ ok: boolean }>("/api/admin/liquidity/markets", {
    method: "POST",
    body: JSON.stringify(input),
  });
}

export function toggleAdminLiquidity(enabled: boolean) {
  return request<{ enabled: boolean }>("/api/admin/liquidity/kill", {
    method: "POST",
    body: JSON.stringify({ enabled }),
  });
}
