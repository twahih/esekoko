import type { Locale } from './i18n';

export type Side = 'yes' | 'no';
export type TimeInForce = 'gtc' | 'ioc';
export type MarketStatus = 'open' | 'closed' | 'determined' | 'disputed' | 'settled' | 'voided';
export type Category =
  | 'Economy'
  | 'Sports'
  | 'Culture'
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
  yesLabel?: LocalizedText;
  noLabel?: LocalizedText;
  yesCondition?: LocalizedText;
  noCondition?: LocalizedText;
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
  yesCostTotal: number | null;
  noCostTotal: number | null;
  yesFeeTotal?: number | null;
  noFeeTotal?: number | null;
  yesCostInclFee?: number | null;
  noCostInclFee?: number | null;
}

export interface MarketClarification {
  id: string;
  text: LocalizedText;
  createdAt: number;
}

export interface MarketGameMeta {
  id: string;
  sport: string;
  league: string;
  status: string;
  statusText: string;
  startTime: number | string | null;
  homeTeamName: string;
  awayTeamName: string;
  homeScore: string | number | null;
  awayScore: string | number | null;
  liveMinute: string | null;
  matchweek: number | null;
  season: string | null;
  providerRef: string | null;
  venue?: string | null;
}

export interface Market {
  id: string;
  eventId?: string;
  gameId?: string;
  contractType?: string;
  outcomeKey?: string;
  shortLabel?: LocalizedText;
  category: Category;
  title: LocalizedText;
  rules: LocalizedText;
  source: string;
  closesAt: number; // ms epoch
  openAt?: number | null; // ms epoch
  createdAt?: number | null; // ms epoch
  expectedPublicationAt?: number | null; // ms epoch
  latestDeterminationAt: number;
  delayPolicy: string;
  revisionPolicy: string;
  cancellationPolicy: string;
  status: MarketStatus;
  volumeContracts: number;
  humanVolumeContracts?: number;
  botVolumeContracts?: number;
  trendingRank?: number;
  seriesColor?: string;
  seriesCode?: string | null;
  comparison?: string | null;
  thresholdValue?: number | null;
  upperThresholdValue?: number | null;
  unit?: string | null;
  period?: string | null;
  releaseType?: string | null;
  eventTitle?: LocalizedText;
  eventKind?: string | null;
  eventStartsAt?: number | null;
  eventSourceKey?: string | null;
  eventMutuallyExclusive?: boolean;
  eventMetadata?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
  game?: MarketGameMeta | null;
  history: PricePoint[];
  clarifications: MarketClarification[];
  lastYesPrice: number; // 1..99
  lastTradeYes?: number | null; // explicit last executed YES trade price when known
  askYes?: number | null;
  askNo?: number | null;
  bestYesBid?: number | null;
  bestNoBid?: number | null;
  midpointYes?: number | null;
  bookState?: 'two_sided' | 'one_sided' | 'empty';
  yesLabel?: LocalizedText;
  noLabel?: LocalizedText;
  yesCondition?: LocalizedText;
  noCondition?: LocalizedText;
  wordingComplete?: boolean;
  wordingMissing?: string[];
  wordingReviewed?: boolean;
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
  eventKind?: string;
  externalRef?: string | null;
  startsAt?: number | null;
  sourceKey?: string | null;
  metadata?: Record<string, unknown>;
}

export interface StoredUser {
  id: string;
  name: string;
  phone: string;
  password: string; // local demo only — never for real production credentials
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
  kycStatus?: 'none' | 'pending' | 'verified';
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
  interestCount?: number;
  interestedByMe?: boolean;
  adminNote?: string;
  history?: SuggestionHistoryEntry[];
  notes?: SuggestionNote[];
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
  clusterId?: string;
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
  | { view: 'today'; tab?: 'for_you' | 'latest' | 'following' }
  | { view: 'story'; storyId: string }
  | { view: 'watch'; itemId?: string; videoId?: string; startSeconds?: number }
  | { view: 'following' }
  | { view: 'browse' }
  | { view: 'event'; eventId: string; marketId?: string }
  | { view: 'market'; marketId: string }
  | { view: 'suggestions'; tab?: 'explore' | 'submit'; suggestionId?: string }
  | { view: 'portfolio' }
  | { view: 'wallet' }
  | { view: 'watchlist' }
  | { view: 'account' }
  | { view: 'auth'; mode: 'signin' | 'signup' | 'reset' | 'signout' }
  | { view: 'legal'; page: 'terms' | 'rules' | 'privacy' | 'responsible-play' }
  | { view: 'help' }
  | {
      view: 'social';
      tab?: 'feed' | 'chats' | 'profile' | 'leaderboard';
      profileUserId?: string;
      profileHandle?: string;
    };

export type LocalePick = (text: LocalizedText, locale: Locale) => string;
