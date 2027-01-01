import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  Download,
  Info,
  Plus,
  Search,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  getAvailableCash,
  getReservedCash,
  PAYOUT,
  quoteCashout,
} from '../engine';
import {
  formatKigaliDate,
  formatKigaliTime,
  formatMoney,
  formatNumber,
  formatPrice,
  translate,
  type Locale,
} from '../i18n';
import type { ExchangeState, Market, Side } from '../types';
import { useOptionalBackendBridge } from '../api/ExchangeServicesContext';
import type { BackendPortfolioResponse } from '../api/contracts';
import {
  formatHistorySentence,
  formatPositionPickSentence,
  formatPositionStatusLine,
  getOutcomeLabel,
} from '../utils/marketWording';
import { getMarketPrices, isMarketOpenForTrading } from '../utils/marketPricing';
import { toTimestampMs } from '../utils/time';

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
}

export type PortfolioTab = 'open' | 'orders' | 'settled' | 'history';
type SortOption = 'value' | 'pnl' | 'payout' | 'title';
type ActivityFilter = 'all' | 'trades' | 'cash';

interface PortfolioCopy {
  title: string;
  totalEquity: string;
  netReturn: string;
  unrealizedPnl: string;
  realizedPnl: string;
  maxPayoutOpen: string;
  availableCash: string;
  lockedInOrders: string;
  openPositionsLabel: string;
  howCalculated: string;
  hideBreakdown: string;
  tabOpen: string;
  tabOrders: string;
  tabSettled: string;
  tabActivity: string;
  addFunds: string;
  viewOrders: string;
  searchPositions: string;
  searchActivity: string;
  sortValue: string;
  sortPnl: string;
  sortPayout: string;
  sortMarket: string;
  avgPaid: string;
  paidInclFees: string;
  cashoutCol: string;
  cashoutPnl: string;
  cashoutValueHero: string;
  costPaidHero: string;
  advancedLabel: string;
  hideAdvanced: string;
  mark: string;
  value: string;
  toWin: string;
  pnl: string;
  details: string;
  trade: string;
  reservedInOrders: string;
  openOrdersTitle: string;
  noOpenOrders: string;
  openOrdersExplainer: string;
  noSettled: string;
  recentActivity: string;
  exportCsv: string;
  proAudit: string;
  simpleFeed: string;
  filterAll: string;
  filterTrades: string;
  filterCash: string;
  confirmCashout: string;
  checkingQuote: string;
  customSell: string;
  cancel: string;
  cashingOut: string;
}

const COPY: Record<Locale, PortfolioCopy> = {
  en: {
    title: 'Portfolio & Positions',
    totalEquity: 'Total equity',
    netReturn: 'Net return',
    unrealizedPnl: 'Unrealized P/L',
    realizedPnl: 'Realized P/L',
    maxPayoutOpen: 'Max payout',
    availableCash: 'Available cash',
    lockedInOrders: 'Locked in orders',
    openPositionsLabel: 'Open positions',
    howCalculated: 'Equity breakdown',
    hideBreakdown: 'Hide breakdown',
    tabOpen: 'Positions',
    tabOrders: 'Open orders',
    tabSettled: 'Settled',
    tabActivity: 'Activity',
    addFunds: 'Add funds',
    viewOrders: 'View open orders',
    searchPositions: 'Filter positions by market...',
    searchActivity: 'Search activity, orders, or ledger...',
    sortValue: 'Cash-out value',
    sortPnl: 'Cash-out P/L',
    sortPayout: 'Max payout',
    sortMarket: 'Market A–Z',
    avgPaid: 'Entry / Paid',
    paidInclFees: 'Paid (incl. fees)',
    cashoutCol: 'Cash-out (after fees)',
    cashoutPnl: 'Cash-out P/L',
    cashoutValueHero: 'Cash-out value',
    costPaidHero: 'Cost paid (incl. fees)',
    advancedLabel: 'Advanced (Mark)',
    hideAdvanced: 'Hide Mark',
    mark: 'Mark',
    value: 'Value',
    toWin: 'Max payout',
    pnl: 'P/L',
    details: 'Details',
    trade: 'Trade',
    reservedInOrders: 'Locked in orders',
    openOrdersTitle: 'Resting limit orders',
    noOpenOrders: 'No open limit orders locking your cash or contracts.',
    openOrdersExplainer: 'Resting GTC limit orders lock RWF or contracts until filled or canceled.',
    noSettled: 'No settled or voided positions yet.',
    recentActivity: 'Account timeline',
    exportCsv: 'Export CSV',
    proAudit: 'Order & ledger audit',
    simpleFeed: 'Hide audit tables',
    filterAll: 'All',
    filterTrades: 'Trades',
    filterCash: 'Cash & payouts',
    confirmCashout: 'Confirm cash out',
    checkingQuote: 'Checking live cash-out amount…',
    customSell: 'Custom qty / Limit sell',
    cancel: 'Cancel',
    cashingOut: 'Cashing out…',
  },
  fr: {
    title: 'Portefeuille & Positions',
    totalEquity: 'Valeur totale',
    netReturn: 'Rendement net',
    unrealizedPnl: 'G/P latent',
    realizedPnl: 'G/P réalisé',
    maxPayoutOpen: 'Gain max',
    availableCash: 'Espèces disponibles',
    lockedInOrders: 'Bloqué en ordres',
    openPositionsLabel: 'Positions ouvertes',
    howCalculated: 'Détail du solde',
    hideBreakdown: 'Masquer le détail',
    tabOpen: 'Positions',
    tabOrders: 'Ordres ouverts',
    tabSettled: 'Réglés',
    tabActivity: 'Activité',
    addFunds: 'Déposer',
    viewOrders: 'Voir les ordres',
    searchPositions: 'Filtrer par marché...',
    searchActivity: 'Rechercher activité, ordres ou registre...',
    sortValue: 'Valeur de retrait',
    sortPnl: 'G/P au retrait',
    sortPayout: 'Gain max',
    sortMarket: 'Marché A–Z',
    avgPaid: 'Entrée / Payé',
    paidInclFees: 'Payé (frais incl.)',
    cashoutCol: 'Cash-out (net de frais)',
    cashoutPnl: 'G/P au retrait',
    cashoutValueHero: 'Valeur cash-out',
    costPaidHero: 'Coût payé (frais incl.)',
    advancedLabel: 'Avancé (Cours)',
    hideAdvanced: 'Masquer le cours',
    mark: 'Mark',
    value: 'Valeur',
    toWin: 'Gain max',
    pnl: 'G/P',
    details: 'Détails',
    trade: 'Négocier',
    reservedInOrders: 'Bloqué en ordres',
    openOrdersTitle: 'Ordres à cours limité en attente',
    noOpenOrders: 'Aucun ordre ouvert bloquant vos fonds ou contrats.',
    openOrdersExplainer: 'Les ordres GTC réservent des RWF ou contrats jusqu’à exécution ou annulation.',
    noSettled: 'Aucune position réglée ou annulée pour le moment.',
    recentActivity: 'Chronologie du compte',
    exportCsv: 'Exporter CSV',
    proAudit: 'Audit ordres & registre',
    simpleFeed: 'Masquer l’audit',
    filterAll: 'Tout',
    filterTrades: 'Transactions',
    filterCash: 'Dépôts & gains',
    confirmCashout: 'Confirmer le retrait',
    checkingQuote: 'Calcul du montant en direct…',
    customSell: 'Quantité / Ordre limité',
    cancel: 'Annuler',
    cashingOut: 'Exécution…',
  },
  rw: {
    title: 'Imyanya & Umutungo',
    totalEquity: 'Umutungo wose',
    netReturn: 'Inyungu rusange',
    unrealizedPnl: 'Inyungu itarabarwa',
    realizedPnl: 'Inyungu yabazwe',
    maxPayoutOpen: 'Igishobora kuvamo',
    availableCash: 'Amafaranga ahari',
    lockedInOrders: 'Afungiwe mu mabwiriza',
    openPositionsLabel: 'Imyanya ifunguye',
    howCalculated: 'Uko bibarwa',
    hideBreakdown: 'Hisha ibisobanuro',
    tabOpen: 'Imyanya',
    tabOrders: 'Amabwiriza afunguye',
    tabSettled: 'Byarishyuwe',
    tabActivity: 'Amateka',
    addFunds: 'Bitsa',
    viewOrders: 'Reba amabwiriza',
    searchPositions: 'Shakisha isoko...',
    searchActivity: 'Shakisha amateka cyangwa ibikorwa...',
    sortValue: 'Agaciro ko kugurisha',
    sortPnl: 'Inyungu yo kugurisha',
    sortPayout: 'Igishobora kuvamo',
    sortMarket: 'Isoko A–Z',
    avgPaid: 'Igiciro / Yishyuwe',
    paidInclFees: 'Byishyuwe (n’ikiguzi)',
    cashoutCol: 'Cash-out (nyuma y’ikiguzi)',
    cashoutPnl: 'Inyungu ya cash-out',
    cashoutValueHero: 'Agaciro ka cash-out',
    costPaidHero: 'Ikiguzi cyishyuwe',
    advancedLabel: 'Ibikomeye (Igiciro)',
    hideAdvanced: 'Hisha igiciro',
    mark: 'Mark',
    value: 'Agaciro',
    toWin: 'Igishobora kuvamo',
    pnl: 'Inyungu',
    details: 'Ibisobanuro',
    trade: 'Gura / Gurisha',
    reservedInOrders: 'Birafungiwe',
    openOrdersTitle: 'Amabwiriza ategereje ku isoko',
    noOpenOrders: 'Nta mabwiriza afunguye afunze amafaranga cyangwa kontaro zawe.',
    openOrdersExplainer: 'Amabwiriza ya GTC afunga RWF cyangwa kontaro kugeza igihe yuzuye cyangwa ahagaritswe.',
    noSettled: 'Nta myanya irarangira cyangwa yahagaritswe.',
    recentActivity: 'Ibikorwa bya konti',
    exportCsv: 'Kuramo CSV',
    proAudit: 'Igenzura ry’amabwiriza',
    simpleFeed: 'Hisha igenzura',
    filterAll: 'Byose',
    filterTrades: 'Ubucuruzi',
    filterCash: 'Kubitsa & ibihembo',
    confirmCashout: 'Emeza kugurisha',
    checkingQuote: 'Turimo kureba agaciro ko kugurisha…',
    customSell: 'Hindura umubare / Limit',
    cancel: 'Hagarika',
    cashingOut: 'Birimo kugurishwa…',
  },
};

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
}) => {
  const c = COPY[locale];
  const bridge = useOptionalBackendBridge();
  const isBackendMode = bridge?.services.core.kind === 'backend';

  const [activeTab, setActiveTab] = useState<PortfolioTab>(initialTab);
  const [showAuditTables, setShowAuditTables] = useState(false);
  const [showReconciliation, setShowReconciliation] = useState(false);
  const [showAdvancedMarks, setShowAdvancedMarks] = useState(false);
  const [sideFilter, setSideFilter] = useState<'all' | Side>('all');
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all');
  const [query, setQuery] = useState('');
  const [sortBy, setSortBy] = useState<SortOption>('value');
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [backendPortfolio, setBackendPortfolio] = useState<BackendPortfolioResponse | null>(null);
  const [selectedDetailMarketId, setSelectedDetailMarketId] = useState<string | null>(null);
  const [cashoutConfirm, setCashoutConfirm] = useState<{
    market: Market;
    side: Side;
    qty: number;
    requestedQty: number;
    amount: number | null;
    fee: number | null;
    costPaid: number | null;
    pnl: number | null;
    unfilled: number;
    reservedSell: number;
    loading: boolean;
    executing: boolean;
    error: string | null;
  } | null>(null);

  const sortMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setActiveTab(initialTab);
  }, [initialTab]);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (sortMenuRef.current && !sortMenuRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSortMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [sortMenuOpen]);

  useEffect(() => {
    let active = true;
    if (!isBackendMode || !bridge || !state.user.signedIn) {
      setBackendPortfolio(null);
      return;
    }
    void (async () => {
      const res = await bridge.services.core.getPortfolio();
      if (active && res.ok && res.data) {
        setBackendPortfolio(res.data);
      }
    })();
    return () => {
      active = false;
    };
  }, [isBackendMode, bridge, state.user.signedIn, state.user.balance, state.orders.length, state.ledger.length]);

  const available = backendPortfolio ? backendPortfolio.available : getAvailableCash(state);
  const reserved =
    backendPortfolio && typeof backendPortfolio.reserved === 'number'
      ? backendPortfolio.reserved
      : getReservedCash(state);

  const backendPosMap = useMemo(() => {
    const map = new Map<string, BackendPortfolioResponse['positions'][number]>();
    if (backendPortfolio) {
      for (const p of backendPortfolio.positions) {
        map.set(String(p.id), p);
      }
    }
    return map;
  }, [backendPortfolio]);

  const positionRows = useMemo(
    () =>
      Object.values(state.positions).flatMap((pos) => {
        const market = state.markets.find((m) => m.id === pos.marketId);
        if (!market) return [];
        const bp = backendPosMap.get(String(market.id));
        const prices = getMarketPrices(state, market);
        const markYes = bp ? bp.chance : market.lastYesPrice;
        const singleSideHeld = (pos.yes > 0) !== (pos.no > 0);
        const rows: Array<{
          key: string;
          market: Market;
          side: Side;
          qty: number;
          availableToSell: number;
          reservedSell: number;
          avgCost: number | null;
          costTotal: number | null;
          paidInclFee: number | null;
          bestBid: number | null;
          cashoutReceive: number | null;
          cashoutFee: number | null;
          cashoutPnl: number | null;
          cashoutPnlPct: number | null;
          cashoutPartial: boolean;
          markPrice: number;
          value: number;
          maxPayout: number;
          pnl: number | null;
          pnlPct: number | null;
        }> = [];
        const localReservedYes = state.orders
          .filter(
            (o) =>
              o.userId === state.user.id &&
              o.marketId === market.id &&
              o.status === 'open' &&
              o.side === 'no' &&
              o.remaining > 0
          )
          .reduce((sum, o) => sum + o.remaining, 0);
        const localReservedNo = state.orders
          .filter(
            (o) =>
              o.userId === state.user.id &&
              o.marketId === market.id &&
              o.status === 'open' &&
              o.side === 'yes' &&
              o.remaining > 0
          )
          .reduce((sum, o) => sum + o.remaining, 0);

        const buildSideRow = (side: Side, qty: number, costTotal: number | null, costInclFeeRaw: number | null | undefined, reservedLocal: number) => {
          const markPrice = side === 'yes' ? markYes : PAYOUT - markYes;
          const val = qty * markPrice;
          const hasCost = costTotal !== null;
          const avg = hasCost ? Math.round(costTotal! / qty) : null;
          const paidInclFee =
            (side === 'yes' ? bp?.yes_cost_incl_fee : bp?.no_cost_incl_fee) ??
            costInclFeeRaw ??
            (hasCost ? costTotal! + qty * state.feePerContract : null);
          const pnl = hasCost ? Math.round(val - costTotal!) : null;
          const pnlPct =
            hasCost && costTotal! > 0 && pnl !== null ? (pnl / costTotal!) * 100 : null;
          const reservedSell =
            (side === 'yes' ? bp?.reserved_yes : bp?.reserved_no) ?? Math.min(qty, reservedLocal);
          const availableToSell =
            (side === 'yes' ? bp?.available_yes_to_sell : bp?.available_no_to_sell) ??
            Math.max(0, qty - reservedSell);
          const bestBid = bp
            ? (side === 'yes' ? bp.best_yes_bid ?? null : bp.best_no_bid ?? null)
            : (side === 'yes' ? prices.bestYesBid : prices.bestNoBid);

          let cashoutReceive: number | null = null;
          let cashoutFee: number | null = null;
          let cashoutPartial = false;
          if (!isBackendMode) {
            const cq = quoteCashout(state, market.id, side, availableToSell > 0 ? availableToSell : qty);
            if (cq.contracts > 0) {
              cashoutReceive = cq.receive;
              cashoutFee = cq.fee;
              cashoutPartial = cq.unfilled > 0;
            } else if (bestBid !== null) {
              const targetQty = availableToSell > 0 ? availableToSell : qty;
              cashoutReceive = Math.max(0, targetQty * (bestBid - state.feePerContract));
              cashoutFee = targetQty * state.feePerContract;
            }
          } else if (bp) {
            if (
              singleSideHeld &&
              bp.cashout &&
              (bp.cashout.side === undefined || bp.cashout.side === side)
            ) {
              cashoutReceive = bp.cashout.contracts > 0 ? bp.cashout.receive : null;
              cashoutFee = bp.cashout.fee ?? null;
              cashoutPartial = Boolean(bp.cashout_partial || (bp.cashout.unfilled ?? 0) > 0);
            } else if (singleSideHeld && typeof bp.cashout_value === 'number') {
              cashoutReceive = bp.cashout_value;
              cashoutPartial = Boolean(bp.cashout_partial);
            } else if (bestBid !== null) {
              const targetQty = availableToSell > 0 ? availableToSell : qty;
              cashoutReceive = Math.max(0, targetQty * (bestBid - state.feePerContract));
              cashoutFee = targetQty * state.feePerContract;
            }
          }

          const cashoutPnl =
            bp && singleSideHeld && typeof bp.cashout_pnl === 'number'
              ? bp.cashout_pnl
              : cashoutReceive !== null && paidInclFee !== null
                ? Math.round(cashoutReceive - paidInclFee)
                : null;
          const cashoutPnlPct =
            cashoutPnl !== null && paidInclFee !== null && paidInclFee > 0
              ? (cashoutPnl / paidInclFee) * 100
              : null;

          rows.push({
            key: `${pos.marketId}_${side}`,
            market,
            side,
            qty,
            availableToSell,
            reservedSell,
            avgCost: avg,
            costTotal,
            paidInclFee,
            bestBid,
            cashoutReceive,
            cashoutFee,
            cashoutPnl,
            cashoutPnlPct,
            cashoutPartial,
            markPrice,
            value: val,
            maxPayout: qty * PAYOUT,
            pnl,
            pnlPct,
          });
        };

        if (pos.yes > 0) {
          buildSideRow('yes', pos.yes, pos.yesCostTotal, pos.yesCostInclFee, localReservedYes);
        }
        if (pos.no > 0) {
          buildSideRow('no', pos.no, pos.noCostTotal, pos.noCostInclFee, localReservedNo);
        }
        return rows;
      }),
    [state, backendPosMap, isBackendMode]
  );

  const filteredPositions = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = positionRows.filter((r) => {
      const matchSide = sideFilter === 'all' || r.side === sideFilter;
      const matchQ =
        !q ||
        r.market.title[locale].toLowerCase().includes(q) ||
        r.market.category.toLowerCase().includes(q) ||
        getOutcomeLabel(r.market, r.side, locale).toLowerCase().includes(q);
      return matchSide && matchQ;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'pnl') {
        const aVal = a.cashoutPnl ?? a.pnl ?? -1e12;
        const bVal = b.cashoutPnl ?? b.pnl ?? -1e12;
        return bVal - aVal;
      }
      if (sortBy === 'payout') return b.maxPayout - a.maxPayout;
      if (sortBy === 'title') return a.market.title[locale].localeCompare(b.market.title[locale]);
      return (b.cashoutReceive ?? b.value) - (a.cashoutReceive ?? a.value);
    });
  }, [positionRows, sideFilter, query, locale, sortBy]);

  // Fixed: never read `backendPortfolio.value` (which equals equity = cash + reserved + positions!)
  const positionsValue =
    backendPortfolio && typeof backendPortfolio.marked_value === 'number'
      ? backendPortfolio.marked_value
      : positionRows.reduce((sum, r) => sum + r.value, 0);
  const maxOpenPayout = positionRows.reduce((sum, r) => sum + r.maxPayout, 0);

  const costBasisComplete = backendPortfolio
    ? backendPortfolio.cost_basis_complete !== false
    : positionRows.every((r) => r.costTotal !== null && r.pnl !== null);
  const totalCost = positionRows.every((r) => r.costTotal !== null)
    ? positionRows.reduce((sum, r) => sum + (r.costTotal ?? 0), 0)
    : null;
  const totalPaidInclFees =
    backendPortfolio && typeof backendPortfolio.cost_paid_total === 'number'
      ? backendPortfolio.cost_paid_total
      : positionRows.every((r) => r.paidInclFee !== null)
        ? positionRows.reduce((sum, r) => sum + (r.paidInclFee ?? 0), 0)
        : null;
  const totalCashoutValue =
    backendPortfolio && typeof backendPortfolio.cashout_value === 'number'
      ? backendPortfolio.cashout_value
      : positionRows.some((r) => r.cashoutReceive !== null)
        ? positionRows.reduce((sum, r) => sum + (r.cashoutReceive ?? 0), 0)
        : null;
  const totalCashoutPnl =
    backendPortfolio && typeof backendPortfolio.cashout_pnl === 'number'
      ? backendPortfolio.cashout_pnl
      : totalCashoutValue !== null && totalPaidInclFees !== null
        ? totalCashoutValue - totalPaidInclFees
        : null;
  const totalUnrealizedPnl = backendPortfolio
    ? (backendPortfolio.unrealized_pnl ?? null)
    : costBasisComplete
      ? positionRows.reduce((sum, r) => sum + (r.pnl ?? 0), 0)
      : null;
  const settledRealizedPnl = backendPortfolio?.settled_realized_pnl ?? 0;
  const nettingRealizedPnl = backendPortfolio?.netting_realized_pnl ?? null;
  const feesPaid = backendPortfolio?.fees_paid ?? null;
  const totalDeposits = backendPortfolio?.total_deposits ?? null;
  const equityChange = backendPortfolio?.equity_change ?? null;
  const realizedPnl =
    backendPortfolio?.realized_pnl ?? settledRealizedPnl + (nettingRealizedPnl ?? 0);
  const totalPnlPct =
    totalCost !== null && totalCost > 0 && totalUnrealizedPnl !== null
      ? (totalUnrealizedPnl / totalCost) * 100
      : null;
  const totalCashoutPnlPct =
    totalPaidInclFees !== null && totalPaidInclFees > 0 && totalCashoutPnl !== null
      ? (totalCashoutPnl / totalPaidInclFees) * 100
      : null;
  const totalEquity = backendPortfolio?.equity ?? available + reserved + positionsValue;
  const equityReturnPct =
    totalDeposits !== null && totalDeposits > 0 && equityChange !== null
      ? (equityChange / totalDeposits) * 100
      : null;

  const allocDenom = Math.max(1, available + reserved + positionsValue);
  const availablePct = Math.round((available / allocDenom) * 100);
  const reservedPct = Math.round((reserved / allocDenom) * 100);
  const positionsPct = Math.max(0, 100 - availablePct - reservedPct);

  const openOrders = backendPortfolio
    ? backendPortfolio.orders
    : state.orders
        .filter((o) => o.userId === state.user.id && o.status === 'open')
        .map((o) => {
          const market = state.markets.find((m) => m.id === o.marketId);
          return {
            id: Number(o.id),
            rawId: o.id,
            market_id: Number(o.marketId),
            side: o.side,
            price: o.price,
            qty: o.qty,
            remaining: o.remaining,
            filled: o.qty - o.remaining,
            status: o.status,
            time_in_force: 'gtc',
            post_only: false,
            reserved_estimate: o.remaining * (o.price + state.feePerContract),
            created: o.createdAt,
            title: market ? market.title[locale] : o.marketId,
            market_status: market?.status ?? 'open',
          };
        });

  const orderHistory = backendPortfolio?.order_history ?? [];
  const tradeHistory = backendPortfolio?.trade_history ?? [];
  const settledRows = backendPortfolio?.settled ?? [];

  const filteredTrades = useMemo(() => {
    const q = query.trim().toLowerCase();
    return tradeHistory.filter((t) => !q || t.title.toLowerCase().includes(q));
  }, [tradeHistory, query]);

  const filteredOrderHistory = useMemo(() => {
    const q = query.trim().toLowerCase();
    return orderHistory.filter((o) => !q || o.title.toLowerCase().includes(q));
  }, [orderHistory, query]);

  // Unified chronological timeline using backend activity feed when available, or executed trades + ledger
  const unifiedActivity = useMemo(() => {
    const q = query.trim().toLowerCase();
    type ActivityItem = {
      kind: 'trade' | 'cash' | string;
      key: string;
      ts: number;
      text: string;
      detail?: string;
      role?: string;
      side?: Side;
      amountLabel: string;
      positive: boolean;
    };

    const items: ActivityItem[] = [];

    if (backendPortfolio?.activity && backendPortfolio.activity.length > 0) {
      for (const act of backendPortfolio.activity) {
        const isTrade = act.kind === 'buy' || act.kind === 'sell' || act.kind === 'cashout';
        const isCash =
          act.kind === 'deposit' ||
          act.kind === 'withdraw' ||
          act.kind === 'withdrawal' ||
          act.kind === 'signup' ||
          act.kind === 'settlement' ||
          act.kind === 'settlement-adjustment' ||
          act.kind === 'refund' ||
          act.kind === 'void_refund' ||
          act.kind === 'cashout';
        if (activityFilter === 'trades' && !isTrade) continue;
        if (activityFilter === 'cash' && !isCash) continue;

        const localizedText =
          locale === 'fr' ? act.text_fr : locale === 'rw' ? act.text_rw : act.text_en;
        const searchable = `${localizedText} ${act.title ?? ''} ${act.kind}`.toLowerCase();
        if (q && !searchable.includes(q)) continue;

        const detailParts: string[] = [];
        if (act.net_receive != null) {
          detailParts.push(
            locale === 'fr'
              ? `Net ${formatMoney(act.net_receive, locale)}`
              : locale === 'rw'
                ? `Byakiriwe ${formatMoney(act.net_receive, locale)}`
                : `Net ${formatMoney(act.net_receive, locale)}`
          );
        }
        if (act.fee != null && act.fee > 0) {
          detailParts.push(
            locale === 'fr'
              ? `Frais ${formatMoney(act.fee, locale)}`
              : locale === 'rw'
                ? `Ikiguzi ${formatMoney(act.fee, locale)}`
                : `Fee ${formatMoney(act.fee, locale)}`
          );
        }
        if (act.cost_paid != null) {
          detailParts.push(
            locale === 'fr'
              ? `Coût ${formatMoney(act.cost_paid, locale)}`
              : locale === 'rw'
                ? `Byishyuwe ${formatMoney(act.cost_paid, locale)}`
                : `Cost ${formatMoney(act.cost_paid, locale)}`
          );
        }
        if (act.pnl != null) {
          detailParts.push(
            `${locale === 'fr' ? 'G/P' : locale === 'rw' ? 'Inyungu' : 'P/L'} ${act.pnl > 0 ? '+' : act.pnl < 0 ? '−' : ''}${formatMoney(Math.abs(act.pnl), locale)}`
          );
        }

        items.push({
          kind: act.kind,
          key: `act-${act.id}`,
          ts: toTimestampMs(act.created) ?? 0,
          text: localizedText,
          detail: detailParts.length > 0 ? detailParts.join(' · ') : undefined,
          side: act.side === 'no' ? 'no' : act.side === 'yes' ? 'yes' : undefined,
          amountLabel: `${act.amount > 0 ? '+' : act.amount < 0 ? '−' : ''}${formatMoney(Math.abs(act.amount), locale)}`,
          positive: act.amount > 0,
        });
      }
      return items.sort((a, b) => b.ts - a.ts);
    }

    if (activityFilter !== 'cash') {
      for (const t of filteredTrades) {
        const m = state.markets.find((mk) => String(mk.id) === String(t.market_id));
        const outcomeLabel = m
          ? getOutcomeLabel(m, t.side === 'no' ? 'no' : 'yes', locale)
          : t.side === 'no'
            ? translate(locale, 'answer.no')
            : translate(locale, 'answer.yes');
        const ts = toTimestampMs(t.created) ?? 0;
        const tradeText =
          locale === 'fr'
            ? `Exécuté ${formatNumber(t.qty, locale)} « ${outcomeLabel} » @ ${formatPrice(t.exec_price, locale)} · ${t.title}`
            : locale === 'rw'
              ? `Byuzuye ${formatNumber(t.qty, locale)} « ${outcomeLabel} » @ ${formatPrice(t.exec_price, locale)} · ${t.title}`
              : `Filled ${formatNumber(t.qty, locale)} ${outcomeLabel} @ ${formatPrice(t.exec_price, locale)} · ${t.title}`;
        items.push({
          kind: 'trade',
          key: `trade-${t.id}`,
          ts,
          text: tradeText,
          role: t.role,
          side: t.side === 'no' ? 'no' : 'yes',
          amountLabel: `−${formatMoney(t.qty * t.exec_price, locale)}`,
          positive: false,
        });
      }
    }

    if (activityFilter !== 'trades') {
      for (const entry of state.ledger) {
        if (tradeHistory.length > 0 && (entry.kind === 'trade' || entry.kind === 'fee')) {
          continue;
        }
        const sentence = formatHistorySentence({
          kind: entry.kind === 'trade' ? 'buy' : entry.kind,
          marketTitle: entry.marketTitle,
          amountRwf: entry.amount,
          locale,
        });
        if (q && !sentence.toLowerCase().includes(q) && !(entry.marketTitle ?? '').toLowerCase().includes(q)) {
          continue;
        }
        items.push({
          kind: 'cash',
          key: `led-${entry.id}`,
          ts: toTimestampMs(entry.createdAt) ?? 0,
          text: sentence,
          amountLabel: `${entry.amount > 0 ? '+' : ''}${formatMoney(entry.amount, locale)}`,
          positive: entry.amount > 0,
        });
      }
    }

    return items.sort((a, b) => b.ts - a.ts);
  }, [backendPortfolio?.activity, activityFilter, filteredTrades, state.markets, state.ledger, tradeHistory.length, query, locale]);

  const yesWord = translate(locale, 'answer.yes');
  const noWord = translate(locale, 'answer.no');

  const openMarketsCount =
    backendPortfolio?.counts?.open_positions ??
    new Set(positionRows.map((r) => r.market.id)).size;
  const openOrdersCount = backendPortfolio?.counts?.open_orders ?? openOrders.length;
  const ordersTotalCount = backendPortfolio?.counts?.orders_total ?? orderHistory.length;
  const tradesTotalCount = backendPortfolio?.counts?.trades_total ?? tradeHistory.length;
  const ledgerTotalCount = backendPortfolio?.counts?.ledger_total ?? state.ledger.length;
  const settledTotalCount = backendPortfolio?.counts?.settled_total ?? settledRows.length;
  const activityTotalCount = unifiedActivity.length;

  const tabs: Array<{ id: PortfolioTab; label: string; count: number }> = [
    { id: 'open', label: c.tabOpen, count: openMarketsCount },
    { id: 'orders', label: c.tabOrders, count: openOrdersCount },
    { id: 'settled', label: c.tabSettled, count: settledTotalCount },
    { id: 'history', label: c.tabActivity, count: activityTotalCount },
  ];

  const sortLabels: Record<SortOption, string> = {
    value: c.sortValue,
    pnl: c.sortPnl,
    payout: c.sortPayout,
    title: c.sortMarket,
  };

  const requestCashoutConfirm = (row: (typeof positionRows)[number]) => {
    const qty = row.availableToSell;
    if (qty <= 0) return;
    const proportionalCostPaid =
      row.paidInclFee !== null && row.qty > 0
        ? Math.round((row.paidInclFee * qty) / row.qty)
        : null;
    if (!isBackendMode || !bridge) {
      const localQuote = quoteCashout(state, row.market.id, row.side, qty);
      const sellContracts = localQuote.contracts > 0 ? localQuote.contracts : qty;
      const sellCost =
        row.paidInclFee !== null && row.qty > 0
          ? Math.round((row.paidInclFee * sellContracts) / row.qty)
          : null;
      const receive = localQuote.contracts > 0 ? localQuote.receive : row.cashoutReceive;
      setCashoutConfirm({
        market: row.market,
        side: row.side,
        qty: localQuote.contracts > 0 ? localQuote.contracts : 0,
        requestedQty: qty,
        amount: receive,
        fee: localQuote.contracts > 0 ? localQuote.fee : null,
        costPaid: sellCost,
        pnl: receive !== null && sellCost !== null ? receive - sellCost : null,
        unfilled: localQuote.unfilled,
        reservedSell: row.reservedSell,
        loading: false,
        executing: false,
        error:
          localQuote.contracts === 0
            ? 'No instant buyer is available at the moment; place a custom limit sell order instead.'
            : null,
      });
      return;
    }
    setCashoutConfirm({
      market: row.market,
      side: row.side,
      qty,
      requestedQty: qty,
      amount: null,
      fee: null,
      costPaid: proportionalCostPaid,
      pnl: null,
      unfilled: 0,
      reservedSell: row.reservedSell,
      loading: true,
      executing: false,
      error: null,
    });
    void bridge.services.core.quoteCashout({ marketId: row.market.id, side: row.side, qty }).then((res) => {
      if (res.ok && res.data) {
        const filled = res.data.contracts;
        const sellCost =
          row.paidInclFee !== null && row.qty > 0 && filled > 0
            ? Math.round((row.paidInclFee * filled) / row.qty)
            : proportionalCostPaid;
        const receive = filled > 0 ? res.data.receive : null;
        setCashoutConfirm((cur) =>
          cur && cur.market.id === row.market.id && cur.side === row.side
            ? {
                ...cur,
                qty: filled,
                amount: receive,
                fee: res.data!.fee,
                costPaid: sellCost,
                pnl: receive !== null && sellCost !== null ? receive - sellCost : null,
                unfilled: res.data!.unfilled ?? Math.max(0, qty - filled),
                loading: false,
                error:
                  filled === 0
                    ? 'No instant buyer is available at the moment; place a custom limit sell order instead.'
                    : null,
              }
            : cur
        );
      } else {
        setCashoutConfirm((cur) =>
          cur && cur.market.id === row.market.id && cur.side === row.side
            ? {
                ...cur,
                amount: row.cashoutReceive,
                loading: false,
                error: res.error ?? 'Could not refresh live cash-out quote.',
              }
            : cur
        );
      }
    });
  };

  const exportCsv = () => {
    const csvCell = (val: string) => `"${val.replace(/"/g, '""')}"`;
    const header = ['Timestamp (Kigali)', 'Type', 'Summary', 'Details', 'Amount (RWF)'];
    const rows = unifiedActivity.map((item) => [
      csvCell(item.ts > 0 ? `${formatKigaliDate(item.ts, 'en')} ${formatKigaliTime(item.ts)}` : ''),
      csvCell(item.kind === 'trade' && item.role ? `Trade (${item.role})` : item.kind),
      csvCell(item.text),
      csvCell(item.detail ?? ''),
      csvCell(item.amountLabel),
    ]);
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `esekoko-activity-${new Date().toISOString().slice(0, 10)}.csv`;
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const selectedMarket = selectedDetailMarketId
    ? state.markets.find((m) => String(m.id) === selectedDetailMarketId) ?? null
    : null;
  const detailTrades = selectedDetailMarketId
    ? tradeHistory.filter((t) => String(t.market_id) === selectedDetailMarketId)
    : [];
  const detailOrders = selectedDetailMarketId
    ? orderHistory.filter((o) => String(o.market_id) === selectedDetailMarketId)
    : [];

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
      className="space-y-6 pb-24 lg:pb-12"
    >
      {/* Top Workspace Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="heading-tight text-2xl text-[var(--text)] sm:text-[30px]">
            {c.title}
          </h1>
          <p className="mt-1 text-sm text-[var(--muted)]">
            {translate(locale, 'home.explainer', { amount: formatMoney(PAYOUT, locale) })}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {onOpenDeposit && (
            <button
              type="button"
              onClick={onOpenDeposit}
              className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[8px] bg-[var(--primary)] px-3.5 text-xs font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{c.addFunds}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onBrowseMarkets}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3.5 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)] whitespace-nowrap"
          >
            <span>{translate(locale, 'portfolio.exploreMarkets')}</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* HERO: Single-Elevation Net Worth, Return & Capital Allocation Strip */}
      <section className="surface-crystal-static rounded-[12px]">
        <div className="grid grid-cols-1 gap-5 p-5 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:items-center">
          {/* Primary Equity Anchor */}
          <div>
            <div className="text-xs font-semibold text-[var(--muted)]">{c.totalEquity}</div>
            <div className="mt-1 flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="heading-tight text-[28px] leading-none tabular-nums text-[var(--text)] sm:text-[34px]">
                {formatMoney(totalEquity, locale)}
              </span>
              {equityChange !== null && (
                <span
                  className={`inline-flex items-center gap-1 text-xs font-bold tabular-nums ${
                    equityChange > 0
                      ? 'text-[var(--primary)]'
                      : equityChange < 0
                        ? 'text-[var(--no)]'
                        : 'text-[var(--muted)]'
                  }`}
                >
                  {equityChange > 0 ? (
                    <TrendingUp className="h-3.5 w-3.5" />
                  ) : equityChange < 0 ? (
                    <TrendingDown className="h-3.5 w-3.5" />
                  ) : null}
                  <span>
                    {equityChange > 0 ? '+' : ''}
                    {formatMoney(equityChange, locale)}
                    {equityReturnPct !== null
                      ? ` (${equityChange > 0 ? '+' : ''}${equityReturnPct.toFixed(1)}%)`
                      : ''}{' '}
                    {c.netReturn.toLowerCase()}
                  </span>
                </span>
              )}
            </div>

            {/* Proportional Capital Allocation Bar */}
            <div className="mt-4 space-y-2">
              <div className="flex h-2 w-full overflow-hidden rounded-full bg-[var(--field)]">
                <div
                  style={{ width: `${Math.max(available > 0 ? 2 : 0, availablePct)}%` }}
                  className="bg-[var(--primary)] transition-all"
                  title={`${c.availableCash}: ${formatMoney(available, locale)}`}
                />
                {reserved > 0 && (
                  <div
                    style={{ width: `${Math.max(2, reservedPct)}%` }}
                    className="bg-[#D97706] transition-all"
                    title={`${c.lockedInOrders}: ${formatMoney(reserved, locale)}`}
                  />
                )}
                {positionsValue > 0 && (
                  <div
                    style={{ width: `${Math.max(2, positionsPct)}%` }}
                    className="bg-[var(--yes)] transition-all"
                    title={`${c.openPositionsLabel}: ${formatMoney(positionsValue, locale)}`}
                  />
                )}
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-xs">
                <div className="flex items-center gap-1.5 tabular-nums">
                  <span className="h-2 w-2 rounded-xs bg-[var(--primary)]" />
                  <span className="text-[var(--muted)]">{c.availableCash}</span>
                  <strong className="text-[var(--text)]">{formatMoney(available, locale)}</strong>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTab('orders')}
                  className="flex items-center gap-1.5 tabular-nums transition-opacity hover:opacity-80"
                >
                  <span className="h-2 w-2 rounded-xs bg-[#D97706]" />
                  <span className="text-[var(--muted)]">{c.lockedInOrders}</span>
                  <strong className="text-[var(--text)]">{formatMoney(reserved, locale)}</strong>
                </button>
                <div className="flex items-center gap-1.5 tabular-nums">
                  <span className="h-2 w-2 rounded-xs bg-[var(--yes)]" />
                  <span className="text-[var(--muted)]">{c.openPositionsLabel}</span>
                  <strong className="text-[var(--text)]">{formatMoney(positionsValue, locale)}</strong>
                </div>
              </div>
            </div>
          </div>

          {/* Right P/L & Payout Breakdown Strip (hairline divided, no nested boxes) */}
          <div className="grid grid-cols-3 gap-4 border-t border-[var(--line)] pt-4 lg:border-l lg:border-t-0 lg:pl-6 lg:pt-0">
            <div>
              {totalCashoutPnl !== null ? (
                <>
                  <div className="text-[11px] font-semibold text-[var(--muted)]">{c.cashoutPnl}</div>
                  <div
                    className={`mt-1 text-base font-extrabold tabular-nums sm:text-lg ${
                      totalCashoutPnl > 0
                        ? 'text-[var(--primary)]'
                        : totalCashoutPnl < 0
                          ? 'text-[var(--no)]'
                          : 'text-[var(--text)]'
                    }`}
                  >
                    {`${totalCashoutPnl > 0 ? '+' : ''}${formatMoney(totalCashoutPnl, locale)}`}
                  </div>
                  <div className="mt-0.5 text-[11px] font-semibold tabular-nums text-[var(--muted)]">
                    {totalCashoutPnlPct !== null
                      ? `${totalCashoutPnl > 0 ? '+' : ''}${totalCashoutPnlPct.toFixed(1)}%`
                      : ''}
                    {totalCashoutValue !== null
                      ? `${totalCashoutPnlPct !== null ? ' · ' : ''}${c.cashoutValueHero}: ${formatMoney(totalCashoutValue, locale)}`
                      : ''}
                  </div>
                  {totalPaidInclFees !== null && (
                    <div className="mt-0.5 text-[10px] tabular-nums text-[var(--muted)]">
                      {c.costPaidHero}: {formatMoney(totalPaidInclFees, locale)}
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div className="text-[11px] font-semibold text-[var(--muted)]">{c.unrealizedPnl}</div>
                  <div
                    className={`mt-1 text-base font-extrabold tabular-nums sm:text-lg ${
                      totalUnrealizedPnl === null
                        ? 'text-[var(--muted)]'
                        : totalUnrealizedPnl > 0
                          ? 'text-[var(--primary)]'
                          : totalUnrealizedPnl < 0
                            ? 'text-[var(--no)]'
                            : 'text-[var(--text)]'
                    }`}
                  >
                    {totalUnrealizedPnl === null
                      ? 'unavailable'
                      : `${totalUnrealizedPnl > 0 ? '+' : ''}${formatMoney(totalUnrealizedPnl, locale)}`}
                  </div>
                  {totalPnlPct !== null && totalUnrealizedPnl !== null && (
                    <div className="mt-0.5 text-[11px] font-semibold tabular-nums text-[var(--muted)]">
                      {totalUnrealizedPnl > 0 ? '+' : ''}
                      {totalPnlPct.toFixed(1)}%
                    </div>
                  )}
                </>
              )}
            </div>

            <div>
              <div className="text-[11px] font-semibold text-[var(--muted)]">{c.realizedPnl}</div>
              <div
                className={`mt-1 text-base font-extrabold tabular-nums sm:text-lg ${
                  realizedPnl > 0
                    ? 'text-[var(--primary)]'
                    : realizedPnl < 0
                      ? 'text-[var(--no)]'
                      : 'text-[var(--text)]'
                }`}
              >
                {realizedPnl > 0 ? '+' : ''}
                {formatMoney(realizedPnl, locale)}
              </div>
              {backendPortfolio && (nettingRealizedPnl !== null || settledRealizedPnl !== 0) && (
                <div className="mt-0.5 text-[11px] tabular-nums text-[var(--muted)]">
                  Settled {settledRealizedPnl > 0 ? '+' : ''}
                  {formatMoney(settledRealizedPnl, locale)}
                  {nettingRealizedPnl !== null && nettingRealizedPnl !== 0
                    ? ` · Pairs ${nettingRealizedPnl > 0 ? '+' : ''}${formatMoney(nettingRealizedPnl, locale)}`
                    : ''}
                </div>
              )}
            </div>

            <div>
              <div className="text-[11px] font-semibold text-[var(--muted)]">{c.maxPayoutOpen}</div>
              <div className="mt-1 text-base font-extrabold tabular-nums text-[var(--text)] sm:text-lg">
                {formatMoney(maxOpenPayout, locale)}
              </div>
              {feesPaid !== null && (
                <div className="mt-0.5 text-[11px] tabular-nums text-[var(--muted)]">
                  Fees paid: {formatMoney(feesPaid, locale)}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Reconciliation Footer Toggle */}
        {(backendPortfolio && totalDeposits !== null) || !costBasisComplete ? (
          <div className="border-t border-[var(--line)] bg-[var(--surface-subtle)] px-5 py-2.5 text-[11px] text-[var(--muted)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 tabular-nums">
                <span className="font-semibold text-[var(--text)]">Equity =</span>
                <span>{formatMoney(available, locale)} cash</span>
                <span>+</span>
                <span>{formatMoney(reserved, locale)} reserved</span>
                <span>+</span>
                <span>{formatMoney(positionsValue, locale)} positions</span>
                <span>=</span>
                <span className="font-bold text-[var(--text)]">{formatMoney(totalEquity, locale)}</span>
              </div>
              {backendPortfolio && totalDeposits !== null && (
                <button
                  type="button"
                  onClick={() => setShowReconciliation((v) => !v)}
                  className="inline-flex items-center gap-1 font-bold text-[var(--primary)] hover:underline"
                >
                  <Info className="h-3 w-3" />
                  <span>{showReconciliation ? c.hideBreakdown : c.howCalculated}</span>
                </button>
              )}
            </div>

            {showReconciliation && backendPortfolio && totalDeposits !== null && (
              <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 border-t border-[var(--line)]/60 pt-2 tabular-nums">
                <span className="font-semibold text-[var(--text)]">Net change =</span>
                <span>{formatMoney(totalDeposits, locale)} net deposits</span>
                <span>{realizedPnl >= 0 ? '+' : '−'}</span>
                <span>{formatMoney(Math.abs(realizedPnl), locale)} realized</span>
                <span>{(totalUnrealizedPnl ?? 0) >= 0 ? '+' : '−'}</span>
                <span>
                  {totalUnrealizedPnl === null
                    ? 'unavailable'
                    : `${formatMoney(Math.abs(totalUnrealizedPnl), locale)} unrealized`}
                </span>
                {feesPaid !== null && (
                  <>
                    <span>−</span>
                    <span>{formatMoney(feesPaid, locale)} fees</span>
                  </>
                )}
                <span>=</span>
                <span
                  className={`font-bold ${
                    (equityChange ?? 0) > 0
                      ? 'text-[var(--primary)]'
                      : (equityChange ?? 0) < 0
                        ? 'text-[var(--no)]'
                        : 'text-[var(--text)]'
                  }`}
                >
                  {equityChange !== null
                    ? `${equityChange > 0 ? '+' : ''}${formatMoney(equityChange, locale)}`
                    : '—'}
                </span>
              </div>
            )}

            {!costBasisComplete && (
              <div className="mt-1.5 text-[11px] font-medium text-[#B45309] dark:text-[#FBBF24]">
                Some historical positions do not have entry cost basis; unrealized P/L excludes those rows.
              </div>
            )}
          </div>
        ) : null}
      </section>

      {/* Section Tabs (Open Positions · Open Orders · Settled · Activity) */}
      <div className="no-scrollbar flex items-center gap-4 overflow-x-auto border-b border-[var(--line)] pr-2 sm:gap-6 sm:pr-0">
        {tabs.map((t) => {
          const active = activeTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveTab(t.id)}
              className={`relative flex shrink-0 items-center gap-1 whitespace-nowrap pb-2.5 pt-1 text-[13px] font-bold transition-colors sm:gap-1.5 sm:pb-3 sm:text-sm ${
                active ? 'text-[var(--text)]' : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <span>{t.label}</span>
              <span className="tabular-nums text-[11px] text-[var(--muted)] sm:text-xs">{t.count}</span>
              {active && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--primary)]" />
              )}
            </button>
          );
        })}
      </div>

      {/* TAB 1: OPEN POSITIONS */}
      {activeTab === 'open' && (
        <section className="surface-crystal-static overflow-hidden rounded-[12px]">
          {openOrdersCount > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] bg-[var(--surface-subtle)] px-4 py-2.5 text-xs">
              <span className="text-[var(--muted)]">
                <strong className="tabular-nums text-[var(--text)]">{openOrdersCount}</strong>{' '}
                open limit order{openOrdersCount === 1 ? '' : 's'} locking{' '}
                <strong className="tabular-nums text-[var(--text)]">{formatMoney(reserved, locale)}</strong>
              </span>
              <button
                type="button"
                onClick={() => setActiveTab('orders')}
                className="font-bold text-[var(--primary)] hover:underline"
              >
                {c.viewOrders} →
              </button>
            </div>
          )}

          {positionRows.length > 0 && (
            <div className="flex flex-col gap-2.5 border-b border-[var(--line)] px-4 py-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
              <div className="relative w-full min-w-0 sm:max-w-[320px] sm:flex-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={c.searchPositions}
                  className="h-9 w-full rounded-[8px] bg-[var(--field)] pl-8 pr-3 text-base text-[var(--text)] focus:outline-none sm:h-8 sm:rounded-[7px] sm:text-xs"
                />
              </div>
              <div className="flex w-full items-center justify-end gap-2 sm:w-auto">
                {/* Custom Sort Dropdown (no raw browser <select>) */}
                <div ref={sortMenuRef} className="relative w-full sm:w-auto">
                  <button
                    type="button"
                    aria-haspopup="menu"
                    aria-expanded={sortMenuOpen}
                    onClick={() => setSortMenuOpen((v) => !v)}
                    className="inline-flex h-9 w-full items-center justify-between gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs font-bold text-[var(--text)] hover:border-[var(--muted)]/60 whitespace-nowrap sm:h-8 sm:w-auto sm:justify-center sm:rounded-[7px] sm:px-2.5"
                  >
                    <span className="inline-flex items-center gap-1.5">
                      <span className="text-[var(--muted)] font-medium">Sort:</span>
                      <span>{sortLabels[sortBy]}</span>
                    </span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 text-[var(--muted)] transition-transform ${
                        sortMenuOpen ? 'rotate-180' : ''
                      }`}
                    />
                  </button>
                  {sortMenuOpen && (
                    <div
                      role="menu"
                      aria-label="Sort positions"
                      className="glass-popover absolute right-0 top-full z-30 mt-1.5 w-44 rounded-[10px] py-1"
                    >
                      {(['value', 'pnl', 'payout', 'title'] as const).map((opt) => (
                        <button
                          key={opt}
                          type="button"
                          role="menuitemradio"
                          aria-checked={sortBy === opt}
                          onClick={() => {
                            setSortBy(opt);
                            setSortMenuOpen(false);
                          }}
                          className={`flex w-full items-center justify-between px-3 py-2 text-left text-xs font-semibold transition-colors ${
                            sortBy === opt
                              ? 'bg-[var(--field)] text-[var(--text)]'
                              : 'text-[var(--text)]/90 hover:bg-[var(--field)]/70'
                          }`}
                        >
                          <span>{sortLabels[opt]}</span>
                          {sortBy === opt && (
                            <Check className="h-3.5 w-3.5 text-[#00875F] dark:text-[#2EE6A6]" />
                          )}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="inline-flex shrink-0 rounded-[7px] border border-[var(--line)] bg-[var(--field)] p-0.5 text-xs font-bold">
                  {(['all', 'yes', 'no'] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSideFilter(s)}
                      className={`h-7 rounded-[5px] px-2.5 transition-colors whitespace-nowrap ${
                        sideFilter === s
                          ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {s === 'all' ? c.filterAll : s === 'yes' ? yesWord : noWord}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => setShowAdvancedMarks((v) => !v)}
                  className={`inline-flex h-8 shrink-0 items-center rounded-[7px] border px-2.5 text-xs font-bold transition-colors whitespace-nowrap ${
                    showAdvancedMarks
                      ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {showAdvancedMarks ? c.hideAdvanced : c.advancedLabel}
                </button>
              </div>
            </div>
          )}

          {positionRows.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <p className="text-sm text-[var(--muted)]">{translate(locale, 'portfolio.noPositions')}</p>
              <button
                type="button"
                onClick={onBrowseMarkets}
                className="mt-4 h-10 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)]"
              >
                {translate(locale, 'portfolio.exploreMarkets')}
              </button>
            </div>
          ) : filteredPositions.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-[var(--muted)]">
              No positions match your search filter.
            </div>
          ) : (
            <div className="divide-y divide-[var(--line)]">
              {filteredPositions.map((row) => {
                const isMarketOpen = isMarketOpenForTrading(row.market);
                const canCashoutNow = isMarketOpen && row.availableToSell > 0;
                const statusLine = formatPositionStatusLine(row.market, locale);
                const displayCashout = row.cashoutReceive;
                const displayPnl = row.cashoutPnl ?? row.pnl;
                const displayPnlPct = row.cashoutPnlPct ?? row.pnlPct;
                return (
                  <div
                    key={row.key}
                    className="flex flex-col justify-between gap-4 px-4 py-4 lg:flex-row lg:items-center"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <button
                        type="button"
                        onClick={() => onOpenMarket(row.market)}
                        className="text-left text-sm font-bold leading-snug text-[var(--text)] hover:text-[var(--primary)] hover:underline"
                      >
                        {formatPositionPickSentence(row.market, row.side, row.qty, locale)}
                      </button>
                      <div className="text-xs text-[var(--muted)]">{row.market.title[locale]}</div>
                      <div className="text-[11px] font-semibold text-[var(--muted)]">
                        {statusLine}
                        {row.reservedSell > 0
                          ? ` · ${formatNumber(row.availableToSell, locale)} ready to sell, ${formatNumber(row.reservedSell, locale)} reserved`
                          : ''}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-x-5 gap-y-2.5 sm:grid-cols-4 lg:flex lg:items-center lg:gap-6">
                      <div className="text-left lg:text-right">
                        <div className="text-[11px] text-[var(--muted)]">{c.paidInclFees}</div>
                        <div className="text-xs font-bold tabular-nums text-[var(--text)] whitespace-nowrap">
                          {row.paidInclFee !== null ? formatMoney(row.paidInclFee, locale) : 'unavailable'}
                        </div>
                        {row.avgCost !== null && (
                          <div className="text-[10px] tabular-nums text-[var(--muted)]">
                            @ {formatPrice(row.avgCost, locale)}
                          </div>
                        )}
                      </div>
                      <div className="text-left lg:text-right">
                        <div className="text-[11px] text-[var(--muted)]">{c.cashoutCol}</div>
                        <div className="text-xs font-bold tabular-nums text-[var(--text)] whitespace-nowrap">
                          {displayCashout !== null
                            ? formatMoney(displayCashout, locale)
                            : locale === 'fr'
                              ? 'Aucun acheteur'
                              : locale === 'rw'
                                ? 'Nta muguzi'
                                : 'No buyers'}
                        </div>
                        {row.cashoutPartial && (
                          <div className="text-[10px] font-medium text-[#B45309] dark:text-[#FBBF24]">
                            {locale === 'fr'
                              ? 'Liquidité partielle'
                              : locale === 'rw'
                                ? 'Igice gusa'
                                : 'Partial liquidity'}
                          </div>
                        )}
                      </div>
                      <div className="text-left lg:text-right">
                        <div className="text-[11px] text-[var(--muted)]">{c.cashoutPnl}</div>
                        <div
                          className={`text-xs font-bold tabular-nums whitespace-nowrap ${
                            displayPnl === null
                              ? 'text-[var(--muted)]'
                              : displayPnl > 0
                                ? 'text-[var(--primary)]'
                                : displayPnl < 0
                                  ? 'text-[var(--no)]'
                                  : 'text-[var(--text)]'
                          }`}
                        >
                          {displayPnl === null
                            ? 'unavailable'
                            : `${displayPnl > 0 ? '+' : ''}${formatMoney(displayPnl, locale)}`}
                        </div>
                        {displayPnlPct !== null && displayPnl !== null && (
                          <div className="text-[10px] font-semibold tabular-nums text-[var(--muted)]">
                            {displayPnl > 0 ? '+' : ''}
                            {displayPnlPct.toFixed(1)}%
                          </div>
                        )}
                      </div>
                      <div className="text-left lg:text-right">
                        <div className="text-[11px] text-[var(--muted)]">{c.toWin}</div>
                        <div className="text-xs font-bold tabular-nums text-[var(--text)] whitespace-nowrap">
                          {formatMoney(row.maxPayout, locale)}
                        </div>
                      </div>
                      {showAdvancedMarks && (
                        <>
                          <div className="text-left lg:text-right">
                            <div className="text-[11px] text-[var(--muted)]">{c.mark}</div>
                            <div className="text-xs font-bold tabular-nums text-[var(--text)] whitespace-nowrap">
                              {formatPrice(row.markPrice, locale)}
                            </div>
                          </div>
                          <div className="text-left lg:text-right">
                            <div className="text-[11px] text-[var(--muted)]">{c.value}</div>
                            <div className="text-xs font-bold tabular-nums text-[var(--text)] whitespace-nowrap">
                              {formatMoney(row.value, locale)}
                            </div>
                          </div>
                        </>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectedDetailMarketId(String(row.market.id))}
                        className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                      >
                        {c.details}
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenMarket(row.market)}
                        className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                      >
                        {c.trade}
                      </button>
                      <button
                        type="button"
                        disabled={!canCashoutNow}
                        title={
                          row.availableToSell <= 0
                            ? c.reservedInOrders
                            : !isMarketOpen
                              ? statusLine
                              : undefined
                        }
                        onClick={() => requestCashoutConfirm(row)}
                        className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)] disabled:cursor-not-allowed disabled:opacity-45 whitespace-nowrap"
                      >
                        {row.availableToSell <= 0 && isMarketOpen
                          ? c.reservedInOrders
                          : translate(locale, 'trade.cashOut')}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 2: OPEN ORDERS (First-class visibility for resting GTC orders & reserved cash) */}
      {activeTab === 'orders' && (
        <section className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--line)] px-4 py-3">
            <div>
              <div className="text-xs font-bold text-[var(--text)]">
                {c.openOrdersTitle} ({openOrders.length})
              </div>
              <div className="text-[11px] text-[var(--muted)]">{c.openOrdersExplainer}</div>
            </div>
            <div className="text-xs font-semibold tabular-nums text-[var(--muted)]">
              {c.lockedInOrders}:{' '}
              <strong className="text-[var(--text)]">{formatMoney(reserved, locale)}</strong>
            </div>
          </div>

          {openOrders.length === 0 ? (
            <div className="px-4 py-12 text-center">
              <p className="text-sm text-[var(--muted)]">{c.noOpenOrders}</p>
              <button
                type="button"
                onClick={onBrowseMarkets}
                className="mt-4 h-10 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)]"
              >
                {translate(locale, 'portfolio.exploreMarkets')}
              </button>
            </div>
          ) : (
            <div className="divide-y divide-[var(--line)]">
              {openOrders.map((order) => {
                const market = state.markets.find((m) => String(m.id) === String(order.market_id));
                const qtyTotal = order.qty ?? order.remaining;
                const filledCount = order.filled ?? qtyTotal - order.remaining;
                const orderCreatedMs = toTimestampMs(order.created) ?? 0;
                return (
                  <div
                    key={order.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <button
                        type="button"
                        onClick={() => market && onOpenMarket(market)}
                        className="block max-w-full truncate text-left text-sm font-bold text-[var(--text)] hover:text-[var(--primary)] hover:underline"
                      >
                        {order.title}
                      </button>
                      <div className="flex flex-wrap items-center gap-x-2 text-xs tabular-nums">
                        <span
                          className={`font-extrabold uppercase ${
                            order.side === 'yes' ? 'text-[var(--yes)]' : 'text-[var(--no)]'
                          }`}
                        >
                          {order.side === 'yes' ? yesWord : noWord}
                        </span>
                        <span className="text-[var(--muted)]">·</span>
                        <span className="font-bold text-[var(--text)]">
                          {formatNumber(filledCount, locale)}/{formatNumber(qtyTotal, locale)} filled
                        </span>
                        <span className="text-[var(--muted)]">·</span>
                        <span className="text-[var(--text)]">
                          {formatNumber(order.remaining, locale)} resting @ {formatPrice(order.price, locale)}
                        </span>
                        <span className="text-[var(--muted)]">·</span>
                        <span className="uppercase text-[var(--muted)]">
                          {order.time_in_force ?? 'gtc'}
                          {order.post_only ? ' post-only' : ''}
                        </span>
                      </div>
                      <div className="text-[11px] tabular-nums text-[var(--muted)]">
                        {orderCreatedMs > 0
                          ? `${formatKigaliDate(orderCreatedMs, locale)} · ${formatKigaliTime(orderCreatedMs)}`
                          : ''}
                        {typeof order.reserved_estimate === 'number'
                          ? `${orderCreatedMs > 0 ? ' · ' : ''}Reserved ${formatMoney(order.reserved_estimate, locale)}`
                          : ''}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onCancelOrder(String(order.id))}
                      className="h-9 shrink-0 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-3.5 text-xs font-bold text-[var(--no)] hover:bg-[var(--no-bg)]"
                    >
                      {translate(locale, 'portfolio.cancelOrder')}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 3: SETTLED POSITIONS */}
      {activeTab === 'settled' && (
        <section className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
          {settledRows.length === 0 ? (
            <div className="px-4 py-12 text-center text-sm text-[var(--muted)]">
              {c.noSettled}
            </div>
          ) : (
            <div className="divide-y divide-[var(--line)]">
              {settledRows.map((s) => {
                const m = state.markets.find((mk) => String(mk.id) === String(s.id));
                return (
                  <div
                    key={s.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 text-xs"
                  >
                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => m && onOpenMarket(m)}
                        className="text-left font-bold text-[var(--text)] hover:text-[var(--primary)] hover:underline"
                      >
                        {s.title}
                      </button>
                      <div className="mt-0.5 text-[11px] uppercase text-[var(--muted)] tabular-nums">
                        Outcome: {s.outcome ?? s.status}
                        {typeof s.payout === 'number' ? ` · Payout ${formatMoney(s.payout, locale)}` : ''}
                        {typeof s.adjustments === 'number' && s.adjustments !== 0
                          ? ` · Adjustment ${s.adjustments > 0 ? '+' : ''}${formatMoney(s.adjustments, locale)}`
                          : ''}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                      <div
                        className={`text-sm font-extrabold tabular-nums ${
                          s.profit_loss > 0
                            ? 'text-[var(--primary)]'
                            : s.profit_loss < 0
                              ? 'text-[var(--no)]'
                              : 'text-[var(--text)]'
                        }`}
                      >
                        {s.profit_loss > 0 ? '+' : ''}
                        {formatMoney(s.profit_loss, locale)}
                      </div>
                      <button
                        type="button"
                        onClick={() => setSelectedDetailMarketId(String(s.id))}
                        className="h-8 rounded-[7px] border border-[var(--line)] bg-[var(--surface)] px-2.5 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                      >
                        {c.details}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* TAB 4: UNIFIED ACTIVITY & PRO AUDIT TABLES */}
      {activeTab === 'history' && (
        <div className="min-w-0 space-y-3.5 sm:space-y-4">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="flex w-full min-w-0 flex-col gap-2 sm:flex-1 sm:flex-row sm:items-center">
              <div className="relative w-full min-w-0 sm:max-w-[320px] sm:flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={c.searchActivity}
                  className="h-9 w-full rounded-[8px] border border-[var(--line)]/60 bg-[var(--field)] pl-9 pr-3 text-xs text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--primary)]/50 focus:outline-none sm:h-8 sm:rounded-[7px]"
                />
              </div>
              <div className="grid w-full grid-cols-3 rounded-[8px] border border-[var(--line)] bg-[var(--field)] p-0.5 text-[11px] font-bold sm:inline-flex sm:w-auto sm:shrink-0 sm:rounded-[7px] sm:text-xs">
                {(
                  [
                    ['all', c.filterAll],
                    ['trades', c.filterTrades],
                    ['cash', c.filterCash],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setActivityFilter(key)}
                    className={`h-8 min-w-0 truncate rounded-[6px] px-2 text-center transition-colors sm:h-7 sm:rounded-[5px] sm:px-2.5 sm:whitespace-nowrap ${
                      activityFilter === key
                        ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div
              className={`grid w-full gap-2 sm:flex sm:w-auto sm:shrink-0 sm:items-center ${
                unifiedActivity.length > 0 ? 'grid-cols-2' : 'grid-cols-1'
              }`}
            >
              {unifiedActivity.length > 0 && (
                <button
                  type="button"
                  onClick={exportCsv}
                  className="inline-flex h-9 min-w-0 items-center justify-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-2.5 text-[11px] font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)] sm:h-8 sm:px-3 sm:text-xs sm:whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
                  <span className="truncate">{c.exportCsv}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setShowAuditTables((v) => !v)}
                className="inline-flex h-9 min-w-0 items-center justify-center rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-2.5 text-[11px] font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)] sm:h-8 sm:px-3 sm:text-xs sm:whitespace-nowrap"
              >
                <span className="truncate">{showAuditTables ? c.simpleFeed : c.proAudit}</span>
              </button>
            </div>
          </div>

          {/* Unified Timeline */}
          <section className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] px-3.5 py-2.5 text-xs font-bold text-[var(--text)] sm:px-4">
              <span>{c.recentActivity}</span>
              <span className="tabular-nums text-[11px] font-semibold text-[var(--muted)]">
                {formatNumber(unifiedActivity.length, locale)}
              </span>
            </div>
            {unifiedActivity.length === 0 ? (
              <div className="px-4 py-10 text-center text-sm text-[var(--muted)]">
                {translate(locale, 'portfolio.ledgerEmpty')}
              </div>
            ) : (
              <div className="divide-y divide-[var(--line)]/60">
                {unifiedActivity.slice(0, 80).map((item) => {
                  const displayTitle =
                    item.text
                      .replace(/\s*·\s*[+\-−]?\s*(?:RWF\s*[\d.,\s]+|[\d.,\s]+\s*RWF)\s*$/i, '')
                      .trim() || item.text;
                  return (
                    <div
                      key={item.key}
                      className="flex items-start justify-between gap-3 px-3.5 py-3 text-xs sm:items-center sm:px-4"
                    >
                      <div className="flex min-w-0 flex-1 items-start gap-2.5 sm:items-center">
                        <span
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full sm:mt-0 sm:h-6 sm:w-6 ${
                            item.positive
                              ? 'bg-[var(--primary)]/12 text-[var(--primary)]'
                              : 'bg-[var(--field)] text-[var(--muted)]'
                          }`}
                        >
                          {item.positive ? (
                            <ArrowDownLeft className="h-3.5 w-3.5" />
                          ) : (
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          )}
                        </span>
                        <div className="min-w-0 flex-1">
                          <div className="break-words font-semibold leading-snug text-[var(--text)]">
                            {displayTitle}
                          </div>
                          <div className="mt-0.5 break-words text-[11px] leading-snug tabular-nums text-[var(--muted)]">
                            {item.ts > 0 ? `${formatKigaliDate(item.ts, locale)} · ${formatKigaliTime(item.ts)}` : ''}
                            {item.kind === 'trade' && item.role ? `${item.ts > 0 ? ' · ' : ''}${item.role}` : ''}
                            {item.detail ? `${item.ts > 0 || item.role ? ' · ' : ''}${item.detail}` : ''}
                          </div>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 pt-0.5 text-right text-xs font-bold tabular-nums whitespace-nowrap sm:pt-0 ${
                          item.positive ? 'text-[var(--primary)]' : 'text-[var(--text)]'
                        }`}
                      >
                        {item.amountLabel}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* Detailed Order & Ledger Audit Tables (stacked cards on mobile, full tables on desktop) */}
          {showAuditTables && (
            <div className="space-y-4">
              <div className="flex flex-col gap-1 text-[11px] leading-snug text-[var(--muted)] sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-2">
                <span>
                  Orders: <strong className="tabular-nums text-[var(--text)]">{formatNumber(ordersTotalCount, locale)}</strong>
                  {' · '}
                  Trades: <strong className="tabular-nums text-[var(--text)]">{formatNumber(tradesTotalCount, locale)}</strong>
                  {' · '}
                  Ledger: <strong className="tabular-nums text-[var(--text)]">{formatNumber(ledgerTotalCount, locale)}</strong>
                </span>
                <span>
                  One order can create multiple trades; each trade writes trade, optional matched-pair payout, and fee ledger entries.
                </span>
              </div>

              {tradeHistory.length > 0 && (
                <section className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
                  <div className="border-b border-[var(--line)] px-3.5 py-2.5 text-xs font-bold text-[var(--text)] sm:px-4">
                    Executed trades — maker / taker ({filteredTrades.length}
                    {tradesTotalCount > tradeHistory.length ? ` of ${formatNumber(tradesTotalCount, locale)} latest` : ''})
                  </div>
                  <div className="max-h-[300px] divide-y divide-[var(--line)]/60 overflow-y-auto sm:hidden">
                    {filteredTrades.map((t) => (
                      <div key={t.id} className="space-y-1 px-3.5 py-2.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <span className="min-w-0 flex-1 break-words font-semibold leading-snug text-[var(--text)]">
                            {t.title}
                          </span>
                          <span className="shrink-0 font-bold tabular-nums text-[var(--text)] whitespace-nowrap">
                            {formatPrice(t.exec_price, locale)}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px] tabular-nums text-[var(--muted)]">
                          <span>
                            <span className={`font-bold uppercase ${t.side === 'yes' ? 'text-[var(--yes)]' : 'text-[var(--no)]'}`}>
                              {t.side}
                            </span>
                            {' · '}
                            {t.role}
                            {' · '}
                            {formatNumber(t.qty, locale)} qty
                          </span>
                          <span>
                            {formatKigaliDate(t.created, locale)} · {formatKigaliTime(t.created)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="hidden max-h-[300px] overflow-x-auto overflow-y-auto sm:block">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 border-b border-[var(--line)] bg-[var(--surface-subtle)] text-[11px] font-bold text-[var(--muted)]">
                        <tr>
                          <th className="px-4 py-2">Time</th>
                          <th className="px-4 py-2">Market</th>
                          <th className="px-4 py-2">Side / Role</th>
                          <th className="px-4 py-2 text-right">Qty</th>
                          <th className="px-4 py-2 text-right">Price</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--line)]/60">
                        {filteredTrades.map((t) => (
                          <tr key={t.id} className="h-10">
                            <td className="px-4 tabular-nums text-[var(--muted)] whitespace-nowrap">
                              {formatKigaliDate(t.created, locale)} · {formatKigaliTime(t.created)}
                            </td>
                            <td className="px-4 font-medium text-[var(--text)] max-w-[260px] truncate">{t.title}</td>
                            <td className="px-4 uppercase font-bold">
                              <span className={t.side === 'yes' ? 'text-[var(--yes)]' : 'text-[var(--no)]'}>{t.side}</span>
                              <span className="ml-1.5 text-[var(--muted)] font-normal">{t.role}</span>
                            </td>
                            <td className="px-4 text-right tabular-nums text-[var(--text)]">{formatNumber(t.qty, locale)}</td>
                            <td className="px-4 text-right tabular-nums font-bold text-[var(--text)]">{formatPrice(t.exec_price, locale)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              {orderHistory.length > 0 && (
                <section className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
                  <div className="border-b border-[var(--line)] px-3.5 py-2.5 text-xs font-bold text-[var(--text)] sm:px-4">
                    Order history ({filteredOrderHistory.length}
                    {ordersTotalCount > orderHistory.length ? ` of ${formatNumber(ordersTotalCount, locale)} latest` : ''})
                  </div>
                  <div className="max-h-[300px] divide-y divide-[var(--line)]/60 overflow-y-auto sm:hidden">
                    {filteredOrderHistory.map((o) => (
                      <div key={o.id} className="space-y-1 px-3.5 py-2.5 text-xs">
                        <div className="flex items-start justify-between gap-2">
                          <span className="min-w-0 flex-1 break-words font-semibold leading-snug text-[var(--text)]">
                            {o.title}
                          </span>
                          <span className="shrink-0 capitalize text-[11px] font-semibold text-[var(--muted)] whitespace-nowrap">
                            {o.status}
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[11px] tabular-nums text-[var(--muted)]">
                          <span>
                            <span className={`font-bold uppercase ${o.side === 'yes' ? 'text-[var(--yes)]' : 'text-[var(--no)]'}`}>
                              {o.side}
                            </span>
                            {' · '}
                            {formatNumber(o.filled, locale)}/{formatNumber(o.qty, locale)} @ {formatPrice(o.price, locale)}
                          </span>
                          <span>
                            {formatKigaliDate(o.created, locale)} · {formatKigaliTime(o.created)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="hidden max-h-[300px] overflow-x-auto overflow-y-auto sm:block">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 border-b border-[var(--line)] bg-[var(--surface-subtle)] text-[11px] font-bold text-[var(--muted)]">
                        <tr>
                          <th className="px-4 py-2">Time</th>
                          <th className="px-4 py-2">Market</th>
                          <th className="px-4 py-2">Side</th>
                          <th className="px-4 py-2 text-right">Filled / Qty</th>
                          <th className="px-4 py-2 text-right">Price</th>
                          <th className="px-4 py-2">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--line)]/60">
                        {filteredOrderHistory.map((o) => (
                          <tr key={o.id} className="h-10">
                            <td className="px-4 tabular-nums text-[var(--muted)] whitespace-nowrap">
                              {formatKigaliDate(o.created, locale)} · {formatKigaliTime(o.created)}
                            </td>
                            <td className="px-4 font-medium text-[var(--text)] max-w-[260px] truncate">{o.title}</td>
                            <td className={`px-4 uppercase font-bold ${o.side === 'yes' ? 'text-[var(--yes)]' : 'text-[var(--no)]'}`}>
                              {o.side}
                            </td>
                            <td className="px-4 text-right tabular-nums text-[var(--text)]">
                              {formatNumber(o.filled, locale)} / {formatNumber(o.qty, locale)}
                            </td>
                            <td className="px-4 text-right tabular-nums text-[var(--text)]">{formatPrice(o.price, locale)}</td>
                            <td className="px-4 capitalize text-[var(--muted)]">{o.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </section>
              )}

              <section className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
                <div className="border-b border-[var(--line)] px-3.5 py-2.5 text-xs font-bold text-[var(--text)] sm:px-4">
                  Cash ledger ({Math.min(state.ledger.length, 50)}
                  {ledgerTotalCount > Math.min(state.ledger.length, 50) ? ` of ${formatNumber(ledgerTotalCount, locale)} latest` : ''})
                </div>
                {state.ledger.length === 0 ? (
                  <div className="px-4 py-8 text-center text-sm text-[var(--muted)]">
                    {translate(locale, 'portfolio.ledgerEmpty')}
                  </div>
                ) : (
                  <>
                    <div className="max-h-[320px] divide-y divide-[var(--line)]/60 overflow-y-auto sm:hidden">
                      {state.ledger.slice(0, 50).map((entry) => (
                        <div key={entry.id} className="flex items-start justify-between gap-3 px-3.5 py-2.5 text-xs">
                          <div className="min-w-0 flex-1">
                            <div className="break-words font-semibold text-[var(--text)]">
                              {translate(locale, `ledger.${entry.kind}` as never)}
                            </div>
                            <div className="mt-0.5 text-[11px] tabular-nums text-[var(--muted)]">
                              {formatKigaliDate(entry.createdAt, locale)} · {formatKigaliTime(entry.createdAt)}
                            </div>
                          </div>
                          <span
                            className={`shrink-0 text-right font-bold tabular-nums whitespace-nowrap ${
                              entry.amount > 0 ? 'text-[var(--primary)]' : 'text-[var(--text)]'
                            }`}
                          >
                            {entry.amount > 0 ? '+' : ''}
                            {formatMoney(entry.amount, locale)}
                          </span>
                        </div>
                      ))}
                    </div>
                    <div className="hidden max-h-[320px] overflow-x-auto overflow-y-auto sm:block">
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 border-b border-[var(--line)] bg-[var(--surface-subtle)] text-[11px] font-bold text-[var(--muted)]">
                          <tr>
                            <th className="px-4 py-2">{translate(locale, 'book.time')}</th>
                            <th className="px-4 py-2">{translate(locale, 'book.side')}</th>
                            <th className="px-4 py-2 text-right">{translate(locale, 'trade.amount')}</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--line)]/60">
                          {state.ledger.slice(0, 50).map((entry) => (
                            <tr key={entry.id} className="h-10">
                              <td className="px-4 tabular-nums text-[var(--muted)] whitespace-nowrap">
                                {formatKigaliDate(entry.createdAt, locale)} · {formatKigaliTime(entry.createdAt)}
                              </td>
                              <td className="px-4 font-medium text-[var(--text)]">
                                <span>{translate(locale, `ledger.${entry.kind}` as never)}</span>
                              </td>
                              <td
                                className={`px-4 text-right font-bold tabular-nums whitespace-nowrap ${
                                  entry.amount > 0 ? 'text-[var(--primary)]' : 'text-[var(--text)]'
                                }`}
                              >
                                {entry.amount > 0 ? '+' : ''}
                                {formatMoney(entry.amount, locale)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </section>
            </div>
          )}
        </div>
      )}

      {/* POSITION DETAIL DRAWER / MODAL */}
      {selectedMarket && (
        <div
          className="glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          onClick={() => setSelectedDetailMarketId(null)}
        >
          <div
            className="glass-modal w-full max-w-[540px] space-y-4 rounded-[12px] p-5 max-h-[85vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-bold uppercase text-[var(--muted)]">Position detail</div>
                <h3 className="mt-0.5 text-base font-extrabold text-[var(--text)]">
                  {selectedMarket.title[locale]}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedDetailMarketId(null)}
                className="rounded-[6px] p-1 text-[var(--muted)] hover:bg-[var(--field)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="font-bold text-[var(--text)]">Executed trades ({detailTrades.length})</div>
              {detailTrades.length === 0 ? (
                <div className="text-[var(--muted)]">No trade records for this market.</div>
              ) : (
                <div className="divide-y divide-[var(--line)] rounded-[8px] border border-[var(--line)]">
                  {detailTrades.map((t) => (
                    <div key={t.id} className="flex items-center justify-between px-3 py-2 tabular-nums">
                      <span className="uppercase font-bold">
                        <span className={t.side === 'yes' ? 'text-[var(--yes)]' : 'text-[var(--no)]'}>{t.side}</span>
                        {' · '}{formatNumber(t.qty, locale)} @ {formatPrice(t.exec_price, locale)} ({t.role})
                      </span>
                      <span className="text-[var(--muted)]">{formatKigaliDate(t.created, locale)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="space-y-2 text-xs">
              <div className="font-bold text-[var(--text)]">Order history ({detailOrders.length})</div>
              {detailOrders.length === 0 ? (
                <div className="text-[var(--muted)]">No order records for this market.</div>
              ) : (
                <div className="divide-y divide-[var(--line)] rounded-[8px] border border-[var(--line)]">
                  {detailOrders.map((o) => (
                    <div key={o.id} className="flex items-center justify-between px-3 py-2 tabular-nums">
                      <span className="uppercase">
                        #{o.id} · {o.side} · {formatNumber(o.filled, locale)}/{formatNumber(o.qty, locale)} @ {formatPrice(o.price, locale)}
                      </span>
                      <span className="capitalize text-[var(--muted)]">{o.status}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-[var(--line)] pt-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedDetailMarketId(null);
                  onOpenMarket(selectedMarket);
                }}
                className="h-9 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-bold text-[var(--on-primary)]"
              >
                Open market
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CASH-OUT CONFIRMATION MODAL (executes directly when onExecuteCashout is wired, plus custom sell escape hatch) */}
      {cashoutConfirm && (
        <div
          className="glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          onClick={() => !cashoutConfirm.executing && setCashoutConfirm(null)}
        >
          <div
            className="glass-modal w-full max-w-[440px] space-y-4 rounded-[12px] p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-base font-extrabold text-[var(--text)]">
              {c.confirmCashout}
            </h3>
            <p className="text-sm leading-relaxed text-[var(--text)]">
              {cashoutConfirm.loading
                ? c.checkingQuote
                : cashoutConfirm.amount !== null && cashoutConfirm.qty > 0
                  ? locale === 'fr'
                    ? `Vous vendez ${formatNumber(cashoutConfirm.qty, locale)} « ${getOutcomeLabel(cashoutConfirm.market, cashoutConfirm.side, locale)} » pour recevoir ${formatMoney(cashoutConfirm.amount, locale)} (net de frais).`
                    : locale === 'rw'
                      ? `Uragurisha kontaro ${formatNumber(cashoutConfirm.qty, locale)} za « ${getOutcomeLabel(cashoutConfirm.market, cashoutConfirm.side, locale)} » ubone ${formatMoney(cashoutConfirm.amount, locale)} (nyuma y’ikiguzi).`
                      : `You will sell ${formatNumber(cashoutConfirm.qty, locale)} ${getOutcomeLabel(cashoutConfirm.market, cashoutConfirm.side, locale)} contract${cashoutConfirm.qty === 1 ? '' : 's'} and receive ${formatMoney(cashoutConfirm.amount, locale)} after fees.`
                  : 'Unable to cash out right now.'}
            </p>
            {!cashoutConfirm.loading && cashoutConfirm.amount !== null && cashoutConfirm.qty > 0 && (
              <div className="space-y-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2.5 text-xs tabular-nums">
                <div className="flex items-center justify-between">
                  <span className="text-[var(--muted)]">
                    {locale === 'fr'
                      ? 'Reçu net après frais'
                      : locale === 'rw'
                        ? 'Amafaranga ubika nyuma y’ikiguzi'
                        : 'Net received after fee'}
                  </span>
                  <strong className="text-[var(--text)]">{formatMoney(cashoutConfirm.amount, locale)}</strong>
                </div>
                {cashoutConfirm.fee !== null && (
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--muted)]">
                      {locale === 'fr'
                        ? 'Frais de clôture'
                        : locale === 'rw'
                          ? 'Ikiguzi cyo kugurisha'
                          : 'Closing fee'}
                    </span>
                    <span className="text-[var(--text)]">{formatMoney(cashoutConfirm.fee, locale)}</span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-[var(--muted)]">
                    {locale === 'fr'
                      ? 'Coût payé (frais inclus)'
                      : locale === 'rw'
                        ? 'Ikiguzi cyishyuwe (hamwe n’ikiguzi)'
                        : 'Cost paid for contracts (incl. fee)'}
                  </span>
                  <span className="text-[var(--text)]">
                    {cashoutConfirm.costPaid !== null
                      ? formatMoney(cashoutConfirm.costPaid, locale)
                      : 'unavailable'}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-[var(--line)] pt-1.5">
                  <span className="text-[var(--muted)]">{c.cashoutPnl}</span>
                  <strong
                    className={
                      cashoutConfirm.pnl === null
                        ? 'text-[var(--muted)]'
                        : cashoutConfirm.pnl > 0
                          ? 'text-[var(--primary)]'
                          : cashoutConfirm.pnl < 0
                            ? 'text-[var(--no)]'
                            : 'text-[var(--text)]'
                    }
                  >
                    {cashoutConfirm.pnl === null
                      ? 'unavailable'
                      : `${cashoutConfirm.pnl > 0 ? '+' : ''}${formatMoney(cashoutConfirm.pnl, locale)}`}
                  </strong>
                </div>
              </div>
            )}
            {cashoutConfirm.unfilled > 0 && cashoutConfirm.qty > 0 && (
              <p className="text-xs font-medium text-[#B45309] dark:text-[#FBBF24]">
                {locale === 'fr'
                  ? `Liquidité partielle : ${formatNumber(cashoutConfirm.qty, locale)} sur ${formatNumber(cashoutConfirm.requestedQty, locale)} ont un acheteur immédiat. Utilisez Quantité / Ordre limité pour le reste.`
                  : locale === 'rw'
                    ? `Abaguzi bahari bagura ${formatNumber(cashoutConfirm.qty, locale)} muri ${formatNumber(cashoutConfirm.requestedQty, locale)}. Koresha Limit kugira ngo ugurishe izisigaye.`
                    : `Partial liquidity: ${formatNumber(cashoutConfirm.qty, locale)} of ${formatNumber(cashoutConfirm.requestedQty, locale)} contracts have instant buyers. Use Custom qty / Limit sell for the rest.`}
              </p>
            )}
            {cashoutConfirm.reservedSell > 0 && (
              <p className="text-xs text-[var(--muted)]">
                {locale === 'fr'
                  ? `${formatNumber(cashoutConfirm.reservedSell, locale)} contrat(s) restent réservés dans vos ordres de vente ouverts.`
                  : locale === 'rw'
                    ? `Kontaro ${formatNumber(cashoutConfirm.reservedSell, locale)} ziracyafungiwe mu mabwiriza yawe yo kugurisha.`
                    : `${formatNumber(cashoutConfirm.reservedSell, locale)} contract(s) remain locked in open sell orders.`}
              </p>
            )}
            {cashoutConfirm.error && (
              <p className="text-xs font-medium text-[#B45309] dark:text-[#FBBF24]">
                {cashoutConfirm.error}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <button
                type="button"
                disabled={cashoutConfirm.executing}
                onClick={() => {
                  const { market, side } = cashoutConfirm;
                  setCashoutConfirm(null);
                  onCashout(market, side);
                }}
                className="text-xs font-bold text-[var(--primary)] hover:underline disabled:opacity-45"
              >
                {c.customSell} →
              </button>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={cashoutConfirm.executing}
                  onClick={() => setCashoutConfirm(null)}
                  className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-4 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)] disabled:opacity-45"
                >
                  {c.cancel}
                </button>
                <button
                  type="button"
                  disabled={
                    cashoutConfirm.loading ||
                    cashoutConfirm.executing ||
                    cashoutConfirm.amount === null ||
                    cashoutConfirm.amount <= 0
                  }
                  onClick={() => {
                    const { market, side, qty } = cashoutConfirm;
                    if (!onExecuteCashout) {
                      setCashoutConfirm(null);
                      onCashout(market, side);
                      return;
                    }
                    setCashoutConfirm((cur) => (cur ? { ...cur, executing: true, error: null } : null));
                    void onExecuteCashout(market, side, qty).then((ok) => {
                      if (ok) {
                        setCashoutConfirm(null);
                      } else {
                        setCashoutConfirm((cur) =>
                          cur ? { ...cur, executing: false, error: 'Cash-out could not be completed.' } : null
                        );
                      }
                    });
                  }}
                  className="h-9 rounded-[8px] bg-[#D92D20] px-4 text-xs font-bold text-white hover:bg-[#B42318] disabled:opacity-45"
                >
                  {cashoutConfirm.executing
                    ? c.cashingOut
                    : cashoutConfirm.amount !== null
                      ? `${translate(locale, 'trade.cashOut')} ${formatMoney(cashoutConfirm.amount, locale)}`
                      : translate(locale, 'trade.confirm')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </motion.div>
  );
};
