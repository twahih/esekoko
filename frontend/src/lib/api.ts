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
  disputes: { status: string; reason: string; created: number }[];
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

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, {
    credentials: "include",
    ...init,
    headers: {
      ...(init?.body ? { "Content-Type": "application/json" } : {}),
      ...init?.headers,
    },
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
