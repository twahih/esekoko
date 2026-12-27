import type { Locale } from './i18n';

export type Side = 'yes' | 'no';
export type TimeInForce = 'gtc' | 'ioc';
export type MarketStatus = 'open' | 'closed' | 'determined' | 'disputed' | 'settled' | 'voided';
export type Category =
  | 'Economy'
  | 'Sports'
  | 'Weather & farming'
  | 'Finance'
  | 'Companies'
  | 'Tech & business';

export type PaymentMethod = 'momo' | 'airtel' | 'bank' | 'card';

export type SuggestionCategory =
  | 'Politics'
  | 'Economy'
  | 'Sports'
  | 'Business'
  | 'Technology'
  | 'Society'
  | 'Other';

export type SuggestionStatus =
  | 'submitted'
  | 'under_review'
  | 'needs_clarification'
  | 'approved'
  | 'rejected'
  | 'listed'
  | 'withdrawn';

export interface LocalizedText {
  en: string;
  rw: string;
  fr: string;
}

export interface PricePoint {
  ts: number;
  yes: number;
}

export interface Order {
  id: string;
  userId: string;
  marketId: string;
  side: Side;
  price: number; // 1..99 RWF
  qty: number;
  remaining: number;
  status: 'open' | 'filled' | 'cancelled';
  createdAt: number;
}

export interface Trade {
  id: string;
  marketId: string;
  yesPrice: number; // implied YES price of trade
  takerSide: Side;
  qty: number;
  createdAt: number;
}

export interface LedgerEntry {
  id: string;
  kind: 'deposit' | 'withdraw' | 'trade' | 'fee' | 'netting' | 'settlement';
  amount: number; // signed RWF
  ref: string;
  marketTitle?: string;
  method?: PaymentMethod;
  accountHint?: string;
  createdAt: number;
}

export interface Position {
  marketId: string;
  yes: number;
  no: number;
  yesCostTotal: number;
  noCostTotal: number;
}

export interface MarketClarification {
  id: string;
 text: LocalizedText;
  createdAt: number;
}

export interface Market {
  id: string;
  eventId?: string;
  shortLabel?: LocalizedText;
  category: Category;
  title: LocalizedText;
  rules: LocalizedText;
  source: string;
  closesAt: number; // ms epoch
  latestDeterminationAt: number;
  delayPolicy: string;
  revisionPolicy: string;
  cancellationPolicy: string;
  status: MarketStatus;
  volumeContracts: number;
  trendingRank?: number;
  seriesColor?: string;
  history: PricePoint[];
  clarifications: MarketClarification[];
  lastYesPrice: number; // 1..99
}

export interface MarketEvent {
  id: string;
  category: Category;
  title: LocalizedText;
  kicker: LocalizedText;
  description: LocalizedText;
  mutuallyExclusive: boolean;
  marketIds: string[];
  featured?: boolean;
}

export interface StoredUser {
  id: string;
  name: string;
  phone: string;
  password: string; // local demo only â€” never for real production credentials
  isAdmin: boolean;
  createdAt: number;
}

export interface UserAccount {
  id: string;
  name: string;
  phone: string;
  isAdmin: boolean;
  balance: number; // integer RWF
  dailyDepositLimit: number;
  depositedToday: number;
  onBreak: boolean;
  signedIn: boolean;
  phoneVerified?: boolean;
}

export interface MarketSuggestion {
  id: string;
  question: string;
  description: string;
  category: SuggestionCategory;
  closingDate?: string; // YYYY-MM-DD optional
  resolutionSource?: string;
  determinationCriteria: string;
  submitterId: string;
  submitterName: string;
  status: SuggestionStatus;
  rejectionReason?: string;
  clarificationRequest?: string;
  submitterResponse?: string;
  linkedMarketId?: string;
  convertedByAdminId?: string;
  convertedByAdminName?: string;
  createdAt: number;
  updatedAt: number;
}

export interface SuggestionInterest {
  suggestionId: string;
  userId: string;
  createdAt: number;
}

export interface SuggestionHistoryEntry {
  id: string;
  suggestionId: string;
  actorId: string;
  actorName: string;
  fromStatus: SuggestionStatus | null;
  toStatus: SuggestionStatus;
  note: string;
  createdAt: number;
}

export interface SuggestionNote {
  id: string;
  suggestionId: string;
  adminId: string;
  adminName: string;
 text: string;
  createdAt: number;
}

export interface AppNotification {
  id: string;
  userId: string;
  suggestionId?: string;
  marketId?: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: number;
}

export type AlertDirection = 'above' | 'below';
export type AlertStatus = 'active' | 'triggered' | 'paused';

export interface PriceAlert {
  id: string;
  userId: string;
  marketId: string;
  marketTitle: string;
  side: Side;
  direction: AlertDirection;
  targetProbability: number; // integer 1..99
  createdAt: number;
  triggeredAt?: number;
  status: AlertStatus;
  pushEnabled: boolean;
}

export interface UserWalletSnapshot {
  balance: number;
  dailyDepositLimit: number;
  depositedToday: number;
  onBreak: boolean;
  positions: Record<string, Position>;
  ledger: LedgerEntry[];
}

export interface ExchangeState {
  version: number;
  user: UserAccount;
  accounts: StoredUser[];
  accountWallets?: Record<string, UserWalletSnapshot>;
  events: MarketEvent[];
  markets: Market[];
  orders: Order[];
  trades: Trade[];
  positions: Record<string, Position>;
  ledger: LedgerEntry[];
  feePerContract: number;
  // Community Market Suggestions (separate entities, zero coupling to order book)
  suggestions: MarketSuggestion[];
  suggestionInterests: SuggestionInterest[];
  suggestionHistory: SuggestionHistoryEntry[];
  suggestionNotes: SuggestionNote[];
  notifications: AppNotification[];
}

export interface BuyQuote {
  marketId: string;
  side: Side;
  amount: number;
  maxPrice: number;
  contracts: number;
  averagePrice: number | null;
  estimatedCost: number;
  maxCost: number;
  fee: number;
  payout: number;
  profit: number;
}

export interface CashoutQuote {
  marketId: string;
  side: Side;
  requested: number;
  contracts: number;
  averagePrice: number | null;
  fee: number;
  receive: number;
  unfilled: number;
}

export interface OrderResult {
  ok: boolean;
  error?: string;
  orderId?: string;
  filled: number;
  resting: number;
  cancelled: number;
  nettedPairs: number;
  nettedAmount: number;
  totalSpent: number;
  totalFees: number;
  state: ExchangeState;
}

export type ActiveRoute =
  | { view: 'home' }
  | { view: 'event'; eventId: string; marketId?: string }
  | { view: 'market'; marketId: string }
  | { view: 'suggestions'; tab?: 'explore' | 'submit'; suggestionId?: string }
  | { view: 'admin-suggestions' }
  | { view: 'admin-ops' }
  | { view: 'portfolio' }
  | { view: 'wallet' }
  | { view: 'account' }
  | { view: 'auth'; mode: 'signin' | 'signup' | 'reset' | 'signout' | 'admin-login' }
  | { view: 'legal'; page: 'terms' | 'rules' | 'privacy' | 'responsible-play' };

export type LocalePick = (text: LocalizedText, locale: Locale) => string;
