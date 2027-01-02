import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronDown,
  Clock,
  Eye,
  EyeOff,
  Search,
  Share2,
  X,
} from 'lucide-react';
import {
  getAvailableCash,
  getReservedCash,
  PAYOUT,
} from '../shared/stateSelectors';
import { quoteCashout } from '../api/adapters/localExchangeFallback';
import {
  formatKigaliDate,
  formatMoney,
  type Locale,
} from '../i18n';
import type { Category, ExchangeState, Market, Side } from '../types';
import { useOptionalBackendBridge } from '../api/ExchangeServicesContext';
import type { BackendPortfolioResponse } from '../api/contracts';
import { getOutcomeLabel } from '../utils/marketWording';
import { getMarketPrices, isMarketOpenForTrading } from '../utils/marketPricing';
import { toTimestampMs } from '../utils/time';
import { ActivityDrawer } from './portfolio/ActivityDrawer';
import { CashBreakdownSheet } from './portfolio/CashBreakdownSheet';
import { getPortfolioCopy } from './portfolio/portfolioCopy';
import {
  buildPortfolioChartSeries,
  formatAvgPrice,
  formatCompactSigned,
  formatSignedPct,
  formatSignedRwf,
  getBadgeStyle,
  getCompactOutcomeLabel,
  getShortEventName,
  loadHideBalances,
  saveHideBalances,
} from './portfolio/portfolioMath';
import { PortfolioValueChart } from './portfolio/PortfolioValueChart';
import { PositionDetailView, type MarketOrderSnippet } from './portfolio/PositionDetailView';
import { SellPositionSheet } from './portfolio/SellPositionSheet';
import { SharePositionSheet } from './portfolio/SharePositionSheet';
import type {
  PortfolioActivityEntry,
  PortfolioPositionRow,
  PortfolioRange,
  PortfolioSortOption,
  PortfolioTab,
} from './portfolio/portfolioTypes';

export type { PortfolioTab };

interface PortfolioViewProps {
  state: ExchangeState;
  locale: Locale;
  initialTab?: PortfolioTab;
  onOpenMarket: (market: Market) => void;
  onCancelOrder: (orderId: string) => void;
  onCashout: (market: Market, side: Side) => void;
  onExecuteCashout?: (market: Market, side: Side, qty: number) => Promise<boolean>;
  onBrowseMarkets: () => void;
  onOpenDeposit?: () => void;
  onOpenWallet?: () => void;
  onSharePosition?: (marketId: string, shareText: string) => void;
}

const CATEGORY_LABELS: Record<Category, Record<Locale, string>> = {
  Economy: { en: 'Economy', fr: 'Économie', rw: 'Ubukungu' },
  Sports: { en: 'Sports', fr: 'Sports', rw: 'Imikino' },
  Culture: { en: 'Culture', fr: 'Culture', rw: 'Umuco' },
  'Weather & farming': { en: 'Weather', fr: 'Météo', rw: 'Ikirere' },
  Finance: { en: 'Finance', fr: 'Finance', rw: 'Imari' },
  Companies: { en: 'Companies', fr: 'Entreprises', rw: 'Ibigo' },
  'Tech & business': { en: 'Tech', fr: 'Tech', rw: 'Ikoranabuhanga' },
};

function getLocalizedTitle(
  item: {
    title?: string | null;
    title_en?: string | null;
    title_fr?: string | null;
    title_rw?: string | null;
  },
  locale: Locale,
  fallback = ''
): string {
  if (locale === 'fr' && item.title_fr) return item.title_fr;
  if (locale === 'rw' && item.title_rw) return item.title_rw;
  if (locale === 'en' && item.title_en) return item.title_en;
  return item.title || item.title_en || item.title_fr || item.title_rw || fallback;
}

function getLocalizedSideLabel(
  labels: { en: string; fr: string; rw: string } | null | undefined,
  side: Side,
  locale: Locale
): string {
  const authored = labels?.[locale]?.trim();
  if (authored) return authored;
  return side === 'yes'
    ? locale === 'fr' ? 'Oui' : locale === 'rw' ? 'Yego' : 'Yes'
    : locale === 'fr' ? 'Non' : locale === 'rw' ? 'Oya' : 'No';
}

export const PortfolioView: React.FC<PortfolioViewProps> = ({
  state,
  locale,
  initialTab = 'open',
  onOpenMarket,
  onCancelOrder,
  onCashout,
  onExecuteCashout,
  onBrowseMarkets,
  onOpenDeposit,
  onOpenWallet,
  onSharePosition,
}) => {
  const bridge = useOptionalBackendBridge();
  const isBackendMode = bridge?.services.core.kind === 'backend';
  const copy = useMemo(() => getPortfolioCopy(locale), [locale]);

  const [activeTab, setActiveTab] = useState<'open' | 'orders' | 'settled'>(
    initialTab === 'history' ? 'open' : initialTab
  );
  const [activityOpen, setActivityOpen] = useState(initialTab === 'history');
  const [cashSheetOpen, setCashSheetOpen] = useState(false);
  const [hideBalances, setHideBalances] = useState<boolean>(() => loadHideBalances());
  const [chartRange, setChartRange] = useState<PortfolioRange>('1M');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [sortBy, setSortBy] = useState<PortfolioSortOption>('newest');
  const [query, setQuery] = useState('');

  const [backendPortfolio, setBackendPortfolio] = useState<BackendPortfolioResponse | null>(null);
  const [portfolioError, setPortfolioError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const [selectedRowKey, setSelectedRowKey] = useState<string | null>(null);
  const [mobileDetailOpen, setMobileDetailOpen] = useState(false);
  const [sellRow, setSellRow] = useState<PortfolioPositionRow | null>(null);
  const [shareTarget, setShareTarget] = useState<{
    row: PortfolioPositionRow;
    settledResult?: {
      won: boolean;
      refunded?: boolean;
      returnPct?: number | null;
      pnl?: number | null;
    };
  } | null>(null);

  const listSectionRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (initialTab === 'history') {
      setActivityOpen(true);
      setActiveTab('open');
    } else {
      setActiveTab(initialTab);
    }
  }, [initialTab]);

  // Listen for order/trade/settlement updates to keep ledger crisp
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onOrderUpdate = () => setRefreshTick((n) => n + 1);
    window.addEventListener('esekoko:order-updated', onOrderUpdate);
    return () => window.removeEventListener('esekoko:order-updated', onOrderUpdate);
  }, []);

  const fetchPortfolio = useCallback(async () => {
    if (!isBackendMode || !bridge || !state.user.signedIn) {
      setBackendPortfolio(null);
      setPortfolioError(null);
      return;
    }
    try {
      const res = await bridge.services.core.getPortfolio();
      if (res.ok && res.data) {
        setBackendPortfolio(res.data);
        setPortfolioError(null);
      } else if (!res.ok) {
        setPortfolioError(res.error ?? copy.errorLoading);
      }
    } catch {
      setPortfolioError(copy.errorLoading);
    }
  }, [isBackendMode, bridge, state.user.signedIn, copy.errorLoading]);

  useEffect(() => {
    void fetchPortfolio();
  }, [
    fetchPortfolio,
    refreshTick,
    state.user.balance,
    state.orders.length,
    state.ledger.length,
  ]);

  const toggleHideBalances = () => {
    setHideBalances((prev) => {
      const next = !prev;
      saveHideBalances(next);
      return next;
    });
  };

  const fmt = (value: number | null | undefined) => {
    if (hideBalances) return '••••';
    if (value === null || value === undefined || !Number.isFinite(value)) return '—';
    return formatMoney(Math.round(value), locale);
  };

  const fmtSigned = (value: number | null | undefined) => {
    if (hideBalances) return '••••';
    return formatSignedRwf(value, locale);
  };

  const available = backendPortfolio ? backendPortfolio.available : getAvailableCash(state);
  const reserved =
    backendPortfolio && typeof backendPortfolio.reserved === 'number'
      ? backendPortfolio.reserved
      : getReservedCash(state);
  const pendingDeposits = backendPortfolio?.pending_deposits ?? 0;
  const pendingWithdrawals = backendPortfolio?.pending_withdrawals ?? 0;
  const withdrawable = Math.max(0, available - pendingWithdrawals);

  const backendPosMap = useMemo(() => {
    const map = new Map<string, BackendPortfolioResponse['positions'][number]>();
    if (backendPortfolio) {
      for (const p of backendPortfolio.positions) {
        map.set(String(p.id), p);
      }
    }
    return map;
  }, [backendPortfolio]);

  // Map marketId -> newest trade timestamp for "Newest" sort
  const newestTradeByMarket = useMemo(() => {
    const map = new Map<string, number>();
    if (backendPortfolio?.trade_history) {
      for (const t of backendPortfolio.trade_history) {
        const key = String(t.market_id);
        const ts = toTimestampMs(t.created) ?? 0;
        if (ts > (map.get(key) ?? 0)) map.set(key, ts);
      }
    } else {
      for (const t of state.trades) {
        const key = String(t.marketId);
        if (t.createdAt > (map.get(key) ?? 0)) map.set(key, t.createdAt);
      }
    }
    return map;
  }, [backendPortfolio, state.trades]);

  // Build normalized open position rows using fee-inclusive cost everywhere
  const positionRows = useMemo<PortfolioPositionRow[]>(() => {
    const rows: PortfolioPositionRow[] = [];

    for (const pos of Object.values(state.positions)) {
      const market = state.markets.find((m) => m.id === pos.marketId);
      if (!market) continue;
      const bp = backendPosMap.get(String(market.id));
      const prices = getMarketPrices(state, market);
      const isOpen = isMarketOpenForTrading(market);

      const singleSideHeld = (pos.yes > 0) !== (pos.no > 0);
      const markYes = bp
        ? (typeof bp.chance === 'number' && Number.isFinite(bp.chance) ? bp.chance : null)
        : prices.chancePct;

      for (const side of ['yes', 'no'] as const) {
        const qty = side === 'yes' ? pos.yes : pos.no;
        if (qty <= 0) continue;

        const reservedSell = bp
          ? side === 'yes' ? (bp.reserved_yes ?? 0) : (bp.reserved_no ?? 0)
          : state.orders
              .filter(
                (o) =>
                  o.marketId === market.id &&
                  o.side === (side === 'yes' ? 'no' : 'yes') &&
                  o.status === 'open'
              )
              .reduce((sum, o) => sum + o.remaining, 0);

        const availableToSell = bp
          ? side === 'yes'
            ? (bp.available_yes_to_sell ?? Math.max(0, qty - reservedSell))
            : (bp.available_no_to_sell ?? Math.max(0, qty - reservedSell))
          : Math.max(0, qty - reservedSell);

        // Cost excluding buy fees (for 1-decimal avg entry price!)
        const costExFeeRaw = bp
          ? side === 'yes'
            ? (bp.yes_cost_total ?? (singleSideHeld ? bp.cost_total ?? null : null))
            : (bp.no_cost_total ?? (singleSideHeld ? bp.cost_total ?? null : null))
          : side === 'yes'
            ? (pos.yesCostTotal ?? null)
            : (pos.noCostTotal ?? null);

        const feesPaidRaw = bp
          ? side === 'yes'
            ? (bp.yes_fee_total ?? null)
            : (bp.no_fee_total ?? null)
          : side === 'yes'
            ? (pos.yesFeeTotal ?? null)
            : (pos.noFeeTotal ?? null);

        // Total cost INCLUDING buy fees — used for EVERY P/L, profit, and max loss calculation
        const totalCostRaw = bp
          ? side === 'yes'
            ? (bp.yes_cost_incl_fee ??
                (costExFeeRaw !== null && feesPaidRaw !== null
                  ? costExFeeRaw + feesPaidRaw
                  : singleSideHeld ? (bp.cost_paid_total ?? null) : costExFeeRaw))
            : (bp.no_cost_incl_fee ??
                (costExFeeRaw !== null && feesPaidRaw !== null
                  ? costExFeeRaw + feesPaidRaw
                  : singleSideHeld ? (bp.cost_paid_total ?? null) : costExFeeRaw))
          : side === 'yes'
            ? (pos.yesCostInclFee ?? (costExFeeRaw !== null ? costExFeeRaw + (feesPaidRaw ?? 0) : null))
            : (pos.noCostInclFee ?? (costExFeeRaw !== null ? costExFeeRaw + (feesPaidRaw ?? 0) : null));

        const feesPaid =
          feesPaidRaw !== null
            ? feesPaidRaw
            : totalCostRaw !== null && costExFeeRaw !== null
              ? Math.max(0, totalCostRaw - costExFeeRaw)
              : null;

        // Exact unrounded average contract price (e.g. 53.6, never rounded to 54)
        const avgPrice =
          costExFeeRaw !== null && qty > 0 ? costExFeeRaw / qty : null;

        const markPrice =
          markYes !== null && markYes > 0 && markYes < PAYOUT
            ? side === 'yes' ? markYes : PAYOUT - markYes
            : null;

        // Market value = qty × markPrice (only when a valid mark price exists!)
        const marketValue = markPrice !== null ? Math.round(qty * markPrice) : null;

        // Unrealized P/L = Market value − Total cost (FEES INCLUDED)
        const unrealizedPnl =
          marketValue !== null && totalCostRaw !== null
            ? Math.round(marketValue - totalCostRaw)
            : null;
        const unrealizedPnlPct =
          unrealizedPnl !== null && totalCostRaw !== null && totalCostRaw > 0
            ? (unrealizedPnl / totalCostRaw) * 100
            : null;

        // Cash-out estimate = Σ(bid × fillable) − sell fees
        const bpCashout = bp && bp.cashout && (bp.cashout.side === side || singleSideHeld) ? bp.cashout : null;
        const localQuote = bpCashout
          ? { marketId: market.id, side, requested: Math.max(0, availableToSell), contracts: 0, averagePrice: null, fee: 0, receive: 0, unfilled: Math.max(0, availableToSell) }
          : quoteCashout(state, market.id, side, Math.max(0, availableToSell));

        const cashoutContracts = bpCashout ? bpCashout.contracts : localQuote.contracts;
        const cashoutEstimate =
          bpCashout
            ? bpCashout.contracts > 0 ? bpCashout.receive : null
            : localQuote.contracts > 0 ? localQuote.receive : null;
        const cashoutFee =
          bpCashout ? (bpCashout.fee ?? 0) : localQuote.fee;
        const cashoutPartial =
          bp && bpCashout
            ? Boolean(bp.cashout_partial) || (bpCashout.unfilled ?? 0) > 0
            : availableToSell > 0 && localQuote.contracts < availableToSell;

        const cashoutCostBasis =
          totalCostRaw !== null && cashoutContracts > 0 && qty > 0
            ? Math.round((totalCostRaw * cashoutContracts) / qty)
            : null;
        const cashoutPnl =
          cashoutEstimate !== null && cashoutCostBasis !== null
            ? cashoutEstimate - cashoutCostBasis
            : null;
        const cashoutPnlPct =
          cashoutPnl !== null && cashoutCostBasis !== null && cashoutCostBasis > 0
            ? (cashoutPnl / cashoutCostBasis) * 100
            : null;

        const bestBid =
          side === 'yes' ? prices.bestYesBid : prices.bestNoBid;

        const payoutIfRight = qty * PAYOUT;
        const profitIfRight =
          totalCostRaw !== null ? Math.round(payoutIfRight - totalCostRaw) : null;
        const mostYouCanLose = totalCostRaw !== null ? Math.round(totalCostRaw) : null;

        const eventName = getShortEventName(market.title[locale]);
        const outcomeName = getOutcomeLabel(market, side, locale);

        rows.push({
          key: `${market.id}:${side}`,
          eventKey: market.eventId || market.game?.id || market.id,
          eventName,
          outcomeName,
          market,
          side,
          qty,
          availableToSell,
          reservedSell,
          avgPrice,
          costExFee: costExFeeRaw,
          feesPaid,
          totalCost: totalCostRaw,
          markPrice,
          marketValue,
          unrealizedPnl,
          unrealizedPnlPct,
          bestBid,
          cashoutEstimate,
          cashoutFee,
          cashoutContracts,
          cashoutPartial,
          cashoutPnl,
          cashoutPnlPct,
          payoutIfRight,
          profitIfRight,
          mostYouCanLose,
          isOpenForTrading: isOpen,
          statusLabel: isOpen ? copy.openForTrading : copy.awaitingResult,
          closesAt: market.closesAt ?? 0,
          newestTs: newestTradeByMarket.get(String(market.id)) ?? 0,
        });
      }
    }

    return rows;
  }, [state, backendPosMap, locale, copy.openForTrading, copy.awaitingResult, newestTradeByMarket]);

  // Portfolio header arithmetic (guarantees portfolio === available + reserved + positionsMarketValue)
  const localPositionsValue = useMemo(
    () => positionRows.reduce((sum, r) => sum + (r.marketValue ?? 0), 0),
    [positionRows]
  );
  const positionsMarketValue =
    backendPortfolio && typeof backendPortfolio.marked_value === 'number'
      ? backendPortfolio.marked_value
      : localPositionsValue;

  const totalCashoutEstimate = useMemo(() => {
    if (backendPortfolio && typeof backendPortfolio.cashout_value === 'number') {
      return backendPortfolio.cashout_value;
    }
    const vals = positionRows.filter((r) => r.cashoutEstimate !== null);
    if (vals.length === 0) return null;
    return vals.reduce((sum, r) => sum + (r.cashoutEstimate ?? 0), 0);
  }, [backendPortfolio, positionRows]);

  const totalFeesPaid =
    backendPortfolio?.fees_paid ??
    positionRows.reduce((sum, r) => sum + (r.feesPaid ?? 0), 0);

  const realizedPnl =
    backendPortfolio?.realized_pnl ??
    backendPortfolio?.settled_realized_pnl ??
    0;

  // Portfolio value = Available + Reserved + Market value
  const portfolioValue =
    backendPortfolio && typeof backendPortfolio.equity === 'number'
      ? backendPortfolio.equity
      : available + reserved + positionsMarketValue;

  // Net return = Portfolio − Net deposits
  const netDeposits =
    backendPortfolio?.net_deposits ??
    backendPortfolio?.total_deposits ??
    null;

  const netReturn =
    netDeposits !== null
      ? Math.round(portfolioValue - netDeposits)
      : backendPortfolio?.equity_change ?? null;

  const netReturnPct =
    netReturn !== null && netDeposits !== null && netDeposits > 0
      ? (netReturn / netDeposits) * 100
      : null;

  const isReturnPositive = (netReturn ?? 0) >= 0;

  // Open resting limit orders
  const pendingOrders = useMemo(() => {
    if (backendPortfolio?.orders) {
      return backendPortfolio.orders
        .filter((o) => !o.status || o.status === 'open')
        .map((o) => ({
          id: String(o.id),
          marketId: String(o.market_id),
          side: o.side,
          sideLabel: getLocalizedSideLabel(
            o.side === 'yes' ? o.yes_label : o.no_label,
            o.side,
            locale
          ),
          price: o.price,
          qty: o.qty ?? o.remaining,
          remaining: o.remaining,
          reservedEstimate: o.reserved_estimate ?? o.remaining * o.price,
          created: toTimestampMs(o.created) ?? 0,
          title: getLocalizedTitle(o, locale),
          status: o.status ?? 'open',
        }));
    }
    return state.orders
      .filter((o) => o.userId === state.user.id && o.status === 'open')
      .map((o) => {
        const m = state.markets.find((mk) => mk.id === o.marketId);
        return {
          id: o.id,
          marketId: o.marketId,
          side: o.side,
          sideLabel: m ? getOutcomeLabel(m, o.side, locale) : o.side.toUpperCase(),
          price: o.price,
          qty: o.qty,
          remaining: o.remaining,
          reservedEstimate: o.remaining * (o.price + state.feePerContract),
          created: o.createdAt,
          title: m?.title[locale] ?? o.marketId,
          status: o.status,
        };
      });
  }, [backendPortfolio, state.orders, state.markets, state.user.id, state.feePerContract, locale]);

  // Closed / settled positions
  const settledItems = useMemo(() => {
    if (backendPortfolio?.settled) {
      return backendPortfolio.settled.map((s) => {
        const m = state.markets.find((mk) => String(mk.id) === String(s.id));
        const outcome = s.determination?.outcome ?? (s.status === 'voided' ? 'void' : null);
        const title = getLocalizedTitle(s, locale, m?.title[locale] ?? `Market #${s.id}`);
        const refunded = outcome === 'void' || s.status === 'voided';
        const won = !refunded && s.profit_loss > 0;
        return {
          id: String(s.id),
          marketId: String(s.id),
          market: m ?? null,
          title,
          outcome,
          won,
          refunded,
          pnl: s.profit_loss,
          payout: s.payout ?? 0,
          ts: toTimestampMs(s.determination?.approved_at ?? m?.closesAt ?? Date.now()) ?? Date.now(),
        };
      });
    }
    return [];
  }, [backendPortfolio, state.markets, locale]);

  // Compact Activity entries matching mockup #5
  const activityEntries = useMemo<PortfolioActivityEntry[]>(() => {
    const entries: PortfolioActivityEntry[] = [];

    if (backendPortfolio?.activity && backendPortfolio.activity.length > 0) {
      for (const a of backendPortfolio.activity) {
        const ts = toTimestampMs(a.created) ?? 0;
        const sideLabel = a.side
          ? getLocalizedSideLabel(a.side === 'yes' ? a.yes_label : a.no_label, a.side, locale)
          : '';
        const marketTitle = getLocalizedTitle(a, locale);
        const isCash = a.kind === 'deposit' || a.kind === 'withdraw' || a.kind === 'withdrawal';

        let title = marketTitle || a.kind;
        let detail = '';
        let amount = a.amount;
        let kind: PortfolioActivityEntry['kind'] = 'other';

        if (a.kind === 'buy') {
          kind = 'buy';
          title = `${locale === 'fr' ? 'Acheté' : locale === 'rw' ? 'Waguze' : 'Bought'} ${sideLabel || getShortEventName(marketTitle)}`;
          const grossCost = Math.abs(a.cost_paid ?? a.amount);
          const feeVal = a.fee ?? 0;
          const unitPrice = a.contracts && grossCost > 0
            ? (grossCost - feeVal) / a.contracts
            : null;
          const parts: string[] = [];
          if (a.contracts) parts.push(`${a.contracts}${unitPrice !== null ? ` at ${formatAvgPrice(unitPrice)}` : ''}`);
          if (feeVal) parts.push(`${copy.fee.toLowerCase()} ${Math.round(feeVal)}`);
          detail = parts.join(' · ') || getShortEventName(marketTitle);
          amount = -grossCost;
        } else if (a.kind === 'cashout') {
          kind = 'sell';
          title = `${locale === 'fr' ? 'Vendu' : locale === 'rw' ? 'Wagurishije' : 'Sold'} ${sideLabel || getShortEventName(marketTitle)}`;
          const netVal = Math.abs(a.net_receive ?? a.amount);
          const feeVal = a.fee ?? 0;
          const unitPrice = a.contracts && netVal > 0
            ? (netVal + feeVal) / a.contracts
            : null;
          const parts: string[] = [];
          if (a.contracts) parts.push(`${a.contracts}${unitPrice !== null ? ` at ${formatAvgPrice(unitPrice)}` : ''}`);
          if (feeVal) parts.push(`${copy.fee.toLowerCase()} ${Math.round(feeVal)}`);
          if (a.pnl !== null && a.pnl !== undefined) parts.push(`P/L ${formatCompactSigned(a.pnl)}`);
          detail = parts.join(' · ') || getShortEventName(marketTitle);
          amount = netVal;
        } else if (a.kind === 'deposit') {
          kind = 'deposit';
          title = copy.deposit;
          detail = 'MTN MoMo · completed';
          amount = Math.abs(a.amount);
        } else if (a.kind === 'signup') {
          kind = 'deposit';
          title = locale === 'fr' ? 'Solde de départ' : locale === 'rw' ? 'Amafaranga yo gutangira' : 'Starter balance';
          detail = locale === 'fr' ? 'Crédit de bienvenue · terminé' : locale === 'rw' ? 'Ikaze · byarangiye' : 'Play-money credit · completed';
          amount = Math.abs(a.amount);
        } else if (a.kind === 'withdraw' || a.kind === 'withdrawal') {
          kind = 'withdrawal';
          title = copy.withdraw;
          detail = 'MTN MoMo · completed';
          amount = -Math.abs(a.amount);
        } else if (a.kind === 'settlement') {
          kind = 'settlement';
          title = `${copy.won}: ${getShortEventName(marketTitle)}`;
          detail = a.pnl != null ? `P/L ${formatCompactSigned(a.pnl)}` : copy.closedTitle;
          amount = a.amount;
        } else if (a.kind === 'fee') {
          kind = 'fee';
          title = copy.fee;
          detail = getShortEventName(marketTitle);
          amount = -Math.abs(a.amount);
        }

        entries.push({
          key: a.id,
          kind,
          category: isCash ? 'cash' : 'trade',
          ts,
          title,
          detail,
          amount,
          amountLabel: formatCompactSigned(amount),
          positive: amount >= 0,
          referenceId: a.id,
          marketTitle: marketTitle || undefined,
          qty: a.contracts ?? undefined,
          fee: a.fee ?? undefined,
          status: 'completed',
        });
      }
    } else {
      // Offline / local mock fallback
      for (const l of state.ledger) {
        const isCash = l.kind === 'deposit' || l.kind === 'withdraw';
        const desc = l.marketTitle || l.ref;
        entries.push({
          key: l.id,
          kind:
            l.kind === 'deposit'
              ? 'deposit'
              : l.kind === 'withdraw'
                ? 'withdrawal'
                : l.kind === 'settlement'
                  ? 'settlement'
                  : l.kind === 'fee'
                    ? 'fee'
                    : 'other',
          category: isCash ? 'cash' : 'trade',
          ts: l.createdAt,
          title:
            l.kind === 'deposit'
              ? copy.deposit
              : l.kind === 'withdraw'
                ? copy.withdraw
                : l.kind === 'fee'
                  ? copy.fee
                  : desc,
          detail: l.kind === 'deposit' || l.kind === 'withdraw' ? 'completed' : desc,
          amount: l.amount,
          amountLabel: formatCompactSigned(l.amount),
          positive: l.amount >= 0,
          referenceId: l.id,
          marketTitle: l.marketTitle,
          status: 'completed',
        });
      }
    }

    return entries.sort((a, b) => b.ts - a.ts);
  }, [backendPortfolio, state.ledger, locale, copy]);

  // Portfolio value chart series (1D, 1W, 1M, All)
  const chartPoints = useMemo(
    () =>
      buildPortfolioChartSeries({
        currentEquity: portfolioValue,
        range: chartRange,
        activity: activityEntries,
        positions: positionRows,
      }),
    [portfolioValue, chartRange, activityEntries, positionRows]
  );

  // Available categories from held positions
  const heldCategories = useMemo(() => {
    const set = new Set<Category>();
    for (const r of positionRows) set.add(r.market.category);
    return Array.from(set);
  }, [positionRows]);

  // Filter & sort positions
  const filteredRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = positionRows.filter((r) => {
      if (categoryFilter !== 'all' && r.market.category !== categoryFilter) return false;
      if (q) {
        const hay = `${r.eventName} ${r.outcomeName} ${r.market.title[locale]}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'value') return (b.marketValue ?? -1) - (a.marketValue ?? -1);
      if (sortBy === 'pnl') return (b.unrealizedPnl ?? -Infinity) - (a.unrealizedPnl ?? -Infinity);
      if (sortBy === 'payout') return b.payoutIfRight - a.payoutIfRight;
      if (sortBy === 'closing') {
        const ca = a.closesAt > 0 ? a.closesAt : Number.MAX_SAFE_INTEGER;
        const cb = b.closesAt > 0 ? b.closesAt : Number.MAX_SAFE_INTEGER;
        return ca - cb;
      }
      return b.newestTs - a.newestTs || (b.marketValue ?? 0) - (a.marketValue ?? 0);
    });
  }, [positionRows, categoryFilter, query, sortBy, locale]);

  // Group several outcomes of the same event together
  const groupedRows = useMemo(() => {
    const groups: Array<{ eventKey: string; eventName: string; rows: PortfolioPositionRow[] }> = [];
    const byKey = new Map<string, { eventKey: string; eventName: string; rows: PortfolioPositionRow[] }>();
    for (const r of filteredRows) {
      let grp = byKey.get(r.eventKey);
      if (!grp) {
        const cleanEventName =
          r.market.eventTitle?.[locale]?.trim() || r.eventName;
        grp = { eventKey: r.eventKey, eventName: cleanEventName, rows: [] };
        byKey.set(r.eventKey, grp);
        groups.push(grp);
      }
      grp.rows.push(r);
    }
    return groups;
  }, [filteredRows]);

  // Currently selected position (desktop side panel or mobile full-screen view)
  const selectedRow = useMemo(() => {
    if (selectedRowKey) {
      const found = positionRows.find((r) => r.key === selectedRowKey);
      if (found) return found;
    }
    return positionRows[0] ?? null;
  }, [selectedRowKey, positionRows]);

  const ordersForSelectedMarket = useMemo<MarketOrderSnippet[]>(() => {
    if (!selectedRow) return [];
    return pendingOrders
      .filter((o) => o.marketId === selectedRow.market.id)
      .map((o) => ({
        id: o.id,
        side: o.sideLabel,
        price: o.price,
        qty: o.qty,
        remaining: o.remaining,
        status: o.status,
        created: o.created,
      }));
  }, [selectedRow, pendingOrders]);

  const handleOpenRow = (row: PortfolioPositionRow) => {
    setSelectedRowKey(row.key);
    setMobileDetailOpen(true);
  };

  const handleExecuteSell = async (market: Market, side: Side, qty: number): Promise<boolean> => {
    if (onExecuteCashout) {
      const ok = await onExecuteCashout(market, side, qty);
      if (ok) setRefreshTick((n) => n + 1);
      return ok;
    }
    onCashout(market, side);
    return true;
  };

  const sortLabelMap: Record<PortfolioSortOption, string> = {
    newest: copy.sortNewest,
    value: copy.sortValue,
    pnl: copy.sortPnl,
    payout: copy.sortPayout,
    closing: copy.sortClosing,
  };

  const handleOpenDepositAction = () => {
    if (onOpenDeposit) onOpenDeposit();
    else onOpenWallet?.();
  };

  const handleOpenWithdrawAction = () => {
    if (onOpenWallet) onOpenWallet();
    else onOpenDeposit?.();
  };

  const renderPositionRow = (row: PortfolioPositionRow, nested = false) => {
    const badge = getBadgeStyle(row.outcomeName || row.eventName);
    const compactPick = getCompactOutcomeLabel(row.outcomeName, row.side, locale);
    const isActiveDesktop = selectedRow?.key === row.key;
    const isClosedTrading = !row.isOpenForTrading;

    const pnlColor =
      row.unrealizedPnl === null
        ? 'text-[var(--muted)]'
        : row.unrealizedPnl > 0
          ? 'text-[#00875F] dark:text-[#2EE6A6]'
          : row.unrealizedPnl < 0
            ? 'text-[#D92D20] dark:text-[#F87171]'
            : 'text-[var(--muted)]';

    return (
      <button
        key={row.key}
        type="button"
        onClick={() => handleOpenRow(row)}
        data-testid={`position-row-${row.market.id}-${row.side}`}
        className={`flex w-full items-center gap-3 py-3.5 text-left transition-colors hover:bg-[var(--field)]/45 lg:rounded-[12px] lg:px-3 ${
          nested ? 'pl-3' : ''
        } ${isActiveDesktop ? 'lg:bg-[var(--field)]/75' : ''}`}
      >
        <span
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${badge.className}`}
          aria-hidden="true"
        >
          {badge.initial}
        </span>

        <div className="min-w-0 flex-1">
          <div className="truncate text-[15px] font-bold leading-snug text-[var(--text)]">
            {nested ? compactPick : row.eventName}
          </div>
          <div className="mt-0.5 truncate text-xs font-medium text-[var(--muted)]">
            {row.avgPrice !== null
              ? `${compactPick} · ${row.qty} at ${formatAvgPrice(row.avgPrice)}`
              : `${compactPick} · ${row.qty}`}
          </div>
        </div>

        <div className="shrink-0 text-right">
          <div className="text-[15px] font-extrabold leading-snug proportional-nums text-[var(--text)]">
            {hideBalances ? '••••' : row.marketValue !== null ? formatMoney(row.marketValue, locale) : '—'}
          </div>
          <div className={`mt-0.5 text-xs font-bold proportional-nums ${isClosedTrading ? 'text-[var(--muted)]' : pnlColor}`}>
            {isClosedTrading
              ? copy.awaitingResult
              : hideBalances
                ? '••••'
                : row.unrealizedPnl !== null
                  ? formatSignedRwf(row.unrealizedPnl, locale)
                  : `${copy.payoutIfRight} ${formatMoney(row.payoutIfRight, locale)}`}
          </div>
        </div>
      </button>
    );
  };

  return (
    <div className="mx-auto w-full max-w-[1180px] px-4 pb-24 pt-2 sm:px-6 lg:pb-12 lg:pt-6">
      {/* Mobile full-screen Position Detail (pushes cleanly over list) */}
      {mobileDetailOpen && selectedRow && (
        <div className="lg:hidden">
          <PositionDetailView
            row={selectedRow}
            locale={locale}
            copy={copy}
            hideBalances={hideBalances}
            ordersInMarket={ordersForSelectedMarket}
            onBack={() => setMobileDetailOpen(false)}
            onShare={() => setShareTarget({ row: selectedRow })}
            onBuyMore={() => onOpenMarket(selectedRow.market)}
            onSell={() => setSellRow(selectedRow)}
            onCancelOrder={onCancelOrder}
            onOpenMarket={() => onOpenMarket(selectedRow.market)}
          />
        </div>
      )}

      {/* Main Portfolio screen (hidden on mobile only when Position Detail is open) */}
      <div className={`${mobileDetailOpen && selectedRow ? 'hidden lg:grid' : 'grid'} gap-8 lg:grid-cols-[minmax(0,1.28fr)_minmax(340px,0.72fr)] lg:items-start`}>
        {/* LEFT / PRIMARY COLUMN */}
        <div className="min-w-0">
          {/* Header matching Mockup #1 */}
          <div className="flex items-center justify-between gap-2" data-testid="portfolio-hero-card">
            <div className="flex items-center gap-2">
              <h1 className="text-[24px] font-extrabold leading-none tracking-[-0.03em] text-[var(--text)] sm:text-[28px]">
                {copy.portfolio}
              </h1>
              <button
                type="button"
                onClick={toggleHideBalances}
                aria-label={hideBalances ? copy.showBalances : copy.hideBalances}
                data-testid="toggle-hide-balances"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--text)] transition-colors hover:bg-[var(--field)]"
              >
                {hideBalances ? <EyeOff className="h-[19px] w-[19px]" /> : <Eye className="h-[19px] w-[19px]" />}
              </button>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setActivityOpen(true)}
                aria-label={copy.activity}
                data-testid="open-activity-button"
                className="flex h-9 w-9 items-center justify-center rounded-full text-[var(--text)] transition-colors hover:bg-[var(--field)]"
              >
                <Clock className="h-[19px] w-[19px]" />
              </button>
              <button
                type="button"
                onClick={handleOpenWithdrawAction}
                className="hidden h-10 rounded-full border border-[var(--line)] bg-[var(--field)] px-4 text-sm font-bold text-[var(--text)] transition-colors hover:bg-[var(--surface-subtle)] sm:inline-flex sm:items-center"
              >
                {copy.withdraw}
              </button>
              <button
                type="button"
                onClick={handleOpenDepositAction}
                className="btn-crystal-primary inline-flex h-9 items-center rounded-full bg-[var(--primary)] px-4 text-sm font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)] sm:h-10 sm:px-5"
              >
                {copy.deposit}
              </button>
            </div>
          </div>

          {/* Refresh error banner */}
          {portfolioError && (
            <div className="mt-3 flex items-center justify-between gap-3 rounded-[12px] border border-[#D92D20]/30 bg-[#D92D20]/10 px-3.5 py-2.5 text-xs font-semibold text-[#D92D20] dark:text-[#F87171]">
              <span className="truncate">{portfolioError}</span>
              <button
                type="button"
                onClick={() => void fetchPortfolio()}
                className="shrink-0 rounded-full border border-current px-2.5 py-1 text-[11px] font-bold hover:opacity-80"
              >
                {copy.retry}
              </button>
            </div>
          )}

          {/* Hero Portfolio Value & Signed Return */}
          <div className="mt-4">
            <div
              className="text-[36px] font-extrabold leading-none tracking-[-0.03em] proportional-nums text-[var(--text)] sm:text-[42px]"
              data-testid="portfolio-total-value"
            >
              {fmt(portfolioValue)}
            </div>
            <div
              className={`mt-1.5 text-sm font-bold proportional-nums ${
                netReturn === null
                  ? 'text-[var(--muted)]'
                  : isReturnPositive
                    ? 'text-[#00875F] dark:text-[#2EE6A6]'
                    : 'text-[#D92D20] dark:text-[#F87171]'
              }`}
              data-testid="portfolio-net-return"
            >
              {hideBalances
                ? '••••'
                : netReturn !== null
                  ? `${formatSignedRwf(netReturn, locale)}${netReturnPct !== null ? ` (${formatSignedPct(netReturnPct, 2)})` : ''}`
                  : '—'}
            </div>
          </div>

          {/* Portfolio Value Chart (1D, 1W, 1M, All) */}
          <div className="mt-3">
            <PortfolioValueChart
              points={chartPoints}
              range={chartRange}
              onRangeChange={setChartRange}
              positive={isReturnPositive}
              depositHint={copy.depositMarkerHint}
            />
          </div>

          {/* Tappable 3-Column Summary Strip (Positions / Cash / Reserved) */}
          <div className="mt-5 grid grid-cols-3 gap-2 border-b border-[var(--line)] pb-4">
            <button
              type="button"
              onClick={() => {
                setActiveTab('open');
                listSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className="rounded-[10px] py-1 text-left transition-colors hover:bg-[var(--field)]/45 sm:px-2"
            >
              <div className="text-xs font-medium text-[var(--muted)]">{copy.positions}</div>
              <div className="mt-0.5 text-[15px] font-extrabold proportional-nums text-[var(--text)] sm:text-base">
                {fmt(positionsMarketValue)}
              </div>
            </button>

            <button
              type="button"
              onClick={() => setCashSheetOpen(true)}
              data-testid="open-cash-breakdown"
              className="rounded-[10px] py-1 text-left transition-colors hover:bg-[var(--field)]/45 sm:px-2"
            >
              <div className="text-xs font-medium text-[var(--muted)]">{copy.cash}</div>
              <div className="mt-0.5 text-[15px] font-extrabold proportional-nums text-[var(--text)] sm:text-base">
                {fmt(available)}
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                setActiveTab('orders');
                listSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
              }}
              className="rounded-[10px] py-1 text-left transition-colors hover:bg-[var(--field)]/45 sm:px-2"
            >
              <div className="text-xs font-medium text-[var(--muted)]">{copy.reserved}</div>
              <div className="mt-0.5 text-[15px] font-extrabold proportional-nums text-[var(--text)] sm:text-base">
                {fmt(reserved)}
              </div>
            </button>
          </div>

          {/* Open / Pending / Closed Underline Tabs */}
          <div ref={listSectionRef} className="mt-4 flex items-center gap-6 border-b border-[var(--line)]">
            {(
              [
                { key: 'open', label: copy.tabOpen, count: positionRows.length },
                { key: 'orders', label: copy.tabPending, count: pendingOrders.length },
                { key: 'settled', label: copy.tabClosed, count: settledItems.length },
              ] as const
            ).map((tab) => {
              const active = activeTab === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setActiveTab(tab.key)}
                  data-testid={`portfolio-tab-${tab.key}`}
                  className={`relative flex items-center gap-1.5 pb-2.5 text-sm font-extrabold transition-colors ${
                    active ? 'text-[var(--text)]' : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <span>{tab.label}</span>
                  {tab.count > 0 && (
                    <span className="text-xs font-semibold text-[var(--muted)]">{tab.count}</span>
                  )}
                  {active && (
                    <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-[var(--text)]" />
                  )}
                </button>
              );
            })}
          </div>

          {/* TAB: OPEN POSITIONS */}
          {activeTab === 'open' && (
            <div className="mt-3">
              {/* Clean non-truncating controls (never cut off at 390px!) */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2">
                <div className="relative">
                  <select
                    value={categoryFilter}
                    onChange={(e) => setCategoryFilter(e.target.value)}
                    aria-label={copy.allCategories}
                    className="h-9 appearance-none rounded-full bg-[var(--field)]/75 pl-3 pr-7 text-xs font-bold text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/35"
                  >
                    <option value="all">{copy.allCategories}</option>
                    {heldCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {CATEGORY_LABELS[cat]?.[locale] ?? cat}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                </div>

                <div className="relative ml-auto">
                  <select
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as PortfolioSortOption)}
                    aria-label={sortLabelMap[sortBy]}
                    data-testid="portfolio-sort-select"
                    className="h-9 appearance-none rounded-full bg-[var(--field)]/75 pl-3 pr-7 text-xs font-bold text-[var(--text)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/35"
                  >
                    {(['newest', 'value', 'pnl', 'payout', 'closing'] as PortfolioSortOption[]).map((opt) => (
                      <option key={opt} value={opt}>
                        {sortLabelMap[opt]}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                </div>

                {positionRows.length >= 2 && (
                  <div className="relative w-full sm:w-auto sm:min-w-[200px]">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                    <input
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={copy.searchPlaceholder}
                      className="h-9 w-full rounded-full border border-[var(--line)] bg-[var(--field)]/55 pl-8 pr-8 text-xs font-medium text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--primary)] focus:outline-none"
                    />
                    {query && (
                      <button
                        type="button"
                        onClick={() => setQuery('')}
                        aria-label={copy.close}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[var(--muted)] hover:text-[var(--text)]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                )}
              </div>

              {filteredRows.length === 0 ? (
                <div className="py-12 text-center">
                  <p className="text-sm font-bold text-[var(--text)]">{copy.noOpenPositions}</p>
                  <button
                    type="button"
                    onClick={onBrowseMarkets}
                    className="btn-crystal-primary mt-4 inline-flex h-10 items-center rounded-full bg-[var(--primary)] px-5 text-sm font-extrabold text-[var(--on-primary)] hover:bg-[var(--primary-hover)]"
                  >
                    {copy.browseMarkets}
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-[var(--line)]">
                  {groupedRows.map((group) =>
                    group.rows.length === 1 ? (
                      renderPositionRow(group.rows[0])
                    ) : (
                      <div key={group.eventKey} className="py-2">
                        <div className="px-1 pb-1 text-xs font-bold uppercase tracking-wide text-[var(--muted)]">
                          {group.eventName}
                        </div>
                        <div className="divide-y divide-[var(--line)]/60">
                          {group.rows.map((row) => renderPositionRow(row, true))}
                        </div>
                      </div>
                    )
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB: PENDING ORDERS */}
          {activeTab === 'orders' && (
            <div className="mt-3">
              {pendingOrders.length === 0 ? (
                <div className="py-12 text-center text-sm text-[var(--muted)]">
                  {copy.noOpenOrders}
                </div>
              ) : (
                <div className="divide-y divide-[var(--line)]">
                  {pendingOrders.map((o) => {
                    const badge = getBadgeStyle(o.sideLabel || o.title);
                    return (
                      <div key={o.id} className="flex items-center gap-3 py-3.5">
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${badge.className}`}
                        >
                          {badge.initial}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-bold text-[var(--text)]">
                            {getShortEventName(o.title)}
                          </div>
                          <div className="mt-0.5 truncate text-xs text-[var(--muted)]">
                            {o.sideLabel} · {o.remaining} at {o.price} · {copy.reserved} {fmt(o.reservedEstimate)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onCancelOrder(o.id)}
                          className="shrink-0 rounded-full border border-[var(--line)] px-3.5 py-1.5 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]"
                        >
                          {copy.cancelOrder}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* TAB: CLOSED / SETTLED */}
          {activeTab === 'settled' && (
            <div className="mt-3">
              {settledItems.length === 0 ? (
                <div className="py-12 text-center text-sm text-[var(--muted)]">
                  {copy.noClosedPositions}
                </div>
              ) : (
                <div className="divide-y divide-[var(--line)]">
                  {settledItems.map((s) => {
                    const badge = getBadgeStyle(s.title);
                    const statusText = s.refunded ? copy.refunded : s.won ? copy.won : copy.lost;
                    const pnlClass = s.refunded
                      ? 'text-[var(--muted)]'
                      : s.pnl > 0
                        ? 'text-[#00875F] dark:text-[#2EE6A6]'
                        : s.pnl < 0
                          ? 'text-[#D92D20] dark:text-[#F87171]'
                          : 'text-[var(--muted)]';
                    return (
                      <div key={s.id} className="flex items-center gap-3 py-3.5">
                        <span
                          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-extrabold ${badge.className}`}
                        >
                          {badge.initial}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-bold text-[var(--text)]">
                            {getShortEventName(s.title)}
                          </div>
                          <div className="mt-0.5 text-xs text-[var(--muted)]">
                            {statusText} · {formatKigaliDate(s.ts, locale)}
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2.5">
                          <div className="text-right">
                            <div className={`text-sm font-extrabold proportional-nums ${pnlClass}`}>
                              {fmtSigned(s.pnl)}
                            </div>
                          </div>
                          {s.market && (
                            <button
                              type="button"
                              aria-label={copy.share}
                              onClick={() => {
                                const synthRow: PortfolioPositionRow = {
                                  key: `${s.market!.id}:settled`,
                                  eventKey: s.market!.id,
                                  eventName: getShortEventName(s.title),
                                  outcomeName: statusText,
                                  market: s.market!,
                                  side: s.outcome === 'no' ? 'no' : 'yes',
                                  qty: 0,
                                  availableToSell: 0,
                                  reservedSell: 0,
                                  avgPrice: null,
                                  costExFee: null,
                                  feesPaid: null,
                                  totalCost: null,
                                  markPrice: null,
                                  marketValue: null,
                                  unrealizedPnl: s.pnl,
                                  unrealizedPnlPct: null,
                                  bestBid: null,
                                  cashoutEstimate: null,
                                  cashoutFee: null,
                                  cashoutContracts: 0,
                                  cashoutPartial: false,
                                  cashoutPnl: null,
                                  cashoutPnlPct: null,
                                  payoutIfRight: s.payout,
                                  profitIfRight: null,
                                  mostYouCanLose: null,
                                  isOpenForTrading: false,
                                  statusLabel: statusText,
                                  closesAt: s.ts,
                                  newestTs: s.ts,
                                };
                                setShareTarget({
                                  row: synthRow,
                                  settledResult: {
                                    won: s.won,
                                    refunded: s.refunded,
                                    pnl: s.pnl,
                                  },
                                });
                              }}
                              className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
                            >
                              <Share2 className="h-4 w-4" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* RIGHT COLUMN (DESKTOP STICKY INSPECTOR) */}
        <aside className="hidden lg:sticky lg:top-20 lg:block">
          {selectedRow ? (
            <div className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] p-5">
              <PositionDetailView
                row={selectedRow}
                locale={locale}
                copy={copy}
                hideBalances={hideBalances}
                ordersInMarket={ordersForSelectedMarket}
                onBack={() => setSelectedRowKey(null)}
                onShare={() => setShareTarget({ row: selectedRow })}
                onBuyMore={() => onOpenMarket(selectedRow.market)}
                onSell={() => setSellRow(selectedRow)}
                onCancelOrder={onCancelOrder}
                onOpenMarket={() => onOpenMarket(selectedRow.market)}
                inline
              />
            </div>
          ) : (
            <div className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] p-5">
              <h2 className="text-base font-extrabold text-[var(--text)]">{copy.portfolio}</h2>
              <div className="mt-4 divide-y divide-[var(--line)] border-y border-[var(--line)] text-sm">
                <div className="flex justify-between py-3">
                  <span className="text-[var(--muted)]">{copy.cashOutEstimate}</span>
                  <span className="font-bold proportional-nums text-[var(--text)]">{fmt(totalCashoutEstimate)}</span>
                </div>
                <div className="flex justify-between py-3">
                  <span className="text-[var(--muted)]">{copy.realizedPnl}</span>
                  <span className="font-bold proportional-nums text-[var(--text)]">{fmtSigned(realizedPnl)}</span>
                </div>
                <div className="flex justify-between py-3">
                  <span className="text-[var(--muted)]">{copy.feesPaid}</span>
                  <span className="font-bold proportional-nums text-[var(--text)]">{fmt(totalFeesPaid)}</span>
                </div>
                <div className="flex justify-between py-3">
                  <span className="text-[var(--muted)]">{copy.withdrawable}</span>
                  <span className="font-bold proportional-nums text-[var(--text)]">{fmt(withdrawable)}</span>
                </div>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setActivityOpen(true)}
                  className="h-11 rounded-full border border-[var(--line)] bg-[var(--field)] px-4 text-xs font-extrabold text-[var(--text)] hover:bg-[var(--surface-subtle)]"
                >
                  {copy.activity}
                </button>
                <button
                  type="button"
                  onClick={onBrowseMarkets}
                  className="btn-crystal-primary h-11 rounded-full bg-[var(--primary)] px-4 text-xs font-extrabold text-[var(--on-primary)] hover:bg-[var(--primary-hover)]"
                >
                  {copy.browseMarkets}
                </button>
              </div>
            </div>
          )}
        </aside>
      </div>

      {/* Sheets & Drawers */}
      <CashBreakdownSheet
        open={cashSheetOpen}
        onClose={() => setCashSheetOpen(false)}
        locale={locale}
        copy={copy}
        hideBalances={hideBalances}
        availableCash={available}
        reservedCash={reserved}
        pendingDeposits={pendingDeposits}
        pendingWithdrawals={pendingWithdrawals}
        withdrawable={withdrawable}
        onOpenPendingOrders={() => setActiveTab('orders')}
        onDeposit={handleOpenDepositAction}
        onWithdraw={handleOpenWithdrawAction}
      />

      <ActivityDrawer
        open={activityOpen}
        onClose={() => setActivityOpen(false)}
        locale={locale}
        copy={copy}
        hideBalances={hideBalances}
        entries={activityEntries}
        closingBalance={available}
      />

      <SellPositionSheet
        open={sellRow !== null}
        onClose={() => setSellRow(null)}
        state={state}
        locale={locale}
        copy={copy}
        row={sellRow}
        onExecuteSellNow={handleExecuteSell}
        onOpenLimitSell={(market, side) => onCashout(market, side)}
      />

      <SharePositionSheet
        open={shareTarget !== null}
        onClose={() => setShareTarget(null)}
        locale={locale}
        copy={copy}
        row={shareTarget?.row ?? null}
        settledResult={shareTarget?.settledResult}
        onShared={(msg) => {
          if (shareTarget && onSharePosition) {
            onSharePosition(shareTarget.row.market.id, msg);
          }
        }}
      />
    </div>
  );
};
