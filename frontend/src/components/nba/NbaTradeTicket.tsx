import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Info, X } from 'lucide-react';
import { useOptionalBackendBridge } from '../../api/ExchangeServicesContext';
import { formatMoney, formatNumber, formatPrice, translate, type Locale } from '../../i18n';
import { formatNbaMultiplier } from '../../sports/nbaMockData';
import type { NbaComboLeg, NbaTicketSelection } from '../../sports/nbaTypes';
import { ComboLaunchButton } from '../ComboLaunchButton';
import { AlertBanner, buildOrderResultConfig, ConfirmModal, useOptionalFeedback } from '../feedback';
import {
  evaluateOrderConstraints,
  formatExecutionSummary,
  type ExecutionConstraintAssessment,
  type OrderConstraintSnapshot,
} from '../../utils/orderConstraints';
import { NbaTeamBadge } from './NbaTeamBadge';
import { SportsLogo } from '../sports/SportsLogo';
import { DRAW_LOGO_META, isDrawOutcome } from '../../utils/entityLogos';
import { cleanFixtureEventTitle, TicketHeader } from '../TicketHeader';
import {
  formatTicketSummarySentence,
  getOutcomeLabel,
  getWinCondition,
  type MarketWordingFields,
} from '../../utils/marketWording';
import { TicketSummaryBox } from '../TicketSummaryBox';

interface NbaTradeTicketProps {
  selection: NbaTicketSelection;
  comboLegs?: NbaComboLeg[];
  availableCash: number;
  locale: Locale;
  isSheet?: boolean;
  initialOrderMode?: OrderMode;
  sampleDataOnly?: boolean;
  marketStatus?: string;
  heldYes?: number;
  heldNo?: number;
  heldYesCostInclFee?: number;
  heldNoCostInclFee?: number;
  bestBid?: number | null;
  bestAsk?: number | null;
  onChangeSide: (side: 'yes' | 'no') => void;
  onToggleComboLeg?: (leg: NbaComboLeg) => void;
  onRemoveComboLeg?: (selectionId: string) => void;
  onClearCombo?: () => void;
  onOpenComboBuilder?: () => void;
  onSubmitOrder: (summary: string) => void;
  onClose?: () => void;
}

type OrderMode = 'rwf' | 'contracts' | 'limit';
type ExpirationTif = 'gtc' | 'ioc' | 'fok';

const FEE_PER_CONTRACT = 1;
const PAYOUT_PER_CONTRACT = 100;
const PRESET_AMOUNTS = [1000, 5000, 10000, 25000];
const PRESET_CONTRACTS = [10, 25, 50, 100];
const ONE_CLICK_STORAGE_KEY = 'esekoko:nba-ticket-one-click';

const EXPIRATION_LABELS: Record<ExpirationTif, string> = {
  gtc: "Good 'til canceled",
  ioc: 'Immediate or cancel',
  fok: 'Fill or kill',
};

const EXPIRATION_OPTIONS: {
  value: ExpirationTif;
  label: string;
  badge: string;
  description: string;
}[] = [
  {
    value: 'gtc',
    label: "Good 'til canceled",
    badge: 'GTC',
    description: 'Stays open until filled or canceled',
  },
  {
    value: 'ioc',
    label: 'Immediate or cancel',
    badge: 'IOC',
    description: 'Fills available size now, cancels rest',
  },
  {
    value: 'fok',
    label: 'Fill or kill',
    badge: 'FOK',
    description: 'Fills 100% immediately or cancels all',
  },
];

const MODE_LABELS: Record<OrderMode, string> = {
  rwf: 'RWF amount',
  contracts: 'Contracts',
  limit: 'Limit order',
};

const MODE_DESCRIPTIONS: Record<OrderMode, string> = {
  rwf: 'Spend a fixed RWF budget',
  contracts: 'Pick number of shares',
  limit: 'Set your exact price',
};

function readInitialOneClick(): boolean {
  try {
    return window.localStorage.getItem(ONE_CLICK_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export const NbaTradeTicket: React.FC<NbaTradeTicketProps> = ({
  selection,
  comboLegs = [],
  availableCash,
  locale,
  isSheet = false,
  initialOrderMode = 'rwf',
  sampleDataOnly = false,
  marketStatus,
  heldYes,
  heldNo,
  heldYesCostInclFee,
  heldNoCostInclFee,
  bestBid: propBestBid,
  bestAsk: propBestAsk,
  onChangeSide,
  onToggleComboLeg,
  onRemoveComboLeg,
  onClearCombo,
  onOpenComboBuilder,
  onSubmitOrder,
  onClose,
}) => {
  const sampleDataLabel = translate(locale, 'badge.sampleData');
  const uid = useId();
  const amountInputId = `${uid}-amount`;
  const contractsInputId = `${uid}-contracts`;
  const limitPriceInputId = `${uid}-limit-price`;
  const expirationSelectId = `${uid}-expiration`;

  const yesMidpoint = Math.max(1, Math.min(99, selection.yesProb));
  const noMidpoint = Math.max(1, Math.min(99, 100 - yesMidpoint));
  const activeMidpoint = selection.side === 'yes' ? yesMidpoint : noMidpoint;

  const rawSelectedAsk =
    propBestAsk !== undefined
      ? propBestAsk
      : selection.side === 'yes'
        ? selection.askYes
        : selection.askNo;
  const resolvedLiveAsk: number | null =
    typeof rawSelectedAsk === 'number' && rawSelectedAsk >= 1 && rawSelectedAsk <= 99
      ? rawSelectedAsk
      : null;

  const [action, setAction] = useState<'buy' | 'sell'>('buy');
  const [orderMode, setOrderMode] = useState<OrderMode>(
    initialOrderMode === 'limit' || resolvedLiveAsk === null ? 'limit' : initialOrderMode
  );
  const [showAdvanced, setShowAdvanced] = useState(
    initialOrderMode === 'limit' || resolvedLiveAsk === null
  );
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [oneClickEnabled, setOneClickEnabled] = useState<boolean>(readInitialOneClick);

  const rawSelectedBid =
    propBestBid !== undefined
      ? propBestBid
      : selection.side === 'yes'
        ? selection.bestYesBid
        : selection.bestNoBid;
  const resolvedLiveBid: number | null =
    typeof rawSelectedBid === 'number' && rawSelectedBid >= 1 && rawSelectedBid <= 99
      ? rawSelectedBid
      : null;

  const [amountStr, setAmountStr] = useState('5000');
  const [contractsStr, setContractsStr] = useState('50');
  const [limitPriceStr, setLimitPriceStr] = useState(() =>
    resolvedLiveAsk !== null ? String(resolvedLiveAsk) : ''
  );
  const [expiration, setExpiration] = useState<ExpirationTif>('gtc');
  const [expirationMenuOpen, setExpirationMenuOpen] = useState(false);
  const [postOnly, setPostOnly] = useState(false);
  const [comboMode, setComboMode] = useState(false);

  const [reviewing, setReviewing] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [openTooltip, setOpenTooltip] = useState<'play' | 'odds' | 'limit' | 'cost' | null>(null);
  const [liveConstraints, setLiveConstraints] = useState<OrderConstraintSnapshot | null>(null);
  const [constraintModal, setConstraintModal] = useState<{
    assessment: ExecutionConstraintAssessment;
    submitQty: number;
  } | null>(null);

  const feedback = useOptionalFeedback();
  const bridge = useOptionalBackendBridge();
  const isBackendLiveMarket = Boolean(
    !sampleDataOnly && bridge?.services.core.kind === 'backend' && selection.backendMarketId
  );

  const modeMenuRef = useRef<HTMLDivElement>(null);
  const expirationMenuRef = useRef<HTMLDivElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);
  const contractsInputRef = useRef<HTMLInputElement>(null);
  const limitPriceInputRef = useRef<HTMLInputElement>(null);

  const wordingMarket: MarketWordingFields = useMemo(
    () => ({
      yesLabel: selection.yesLabel ?? {
        en: selection.outcomeLabel,
        fr: selection.outcomeLabel,
        rw: selection.outcomeLabel,
      },
      noLabel: selection.noLabel ?? {
        en: selection.outcomeLabel,
        fr: selection.outcomeLabel,
        rw: selection.outcomeLabel,
      },
      yesCondition: selection.yesCondition,
      noCondition: selection.noCondition,
    }),
    [selection]
  );

  const yesAskPrice: number | null =
    selection.side === 'yes'
      ? resolvedLiveAsk
      : typeof selection.askYes === 'number' && selection.askYes >= 1 && selection.askYes <= 99
        ? selection.askYes
        : sampleDataOnly && propBestAsk === undefined
          ? yesMidpoint
          : null;
  const noAskPrice: number | null =
    selection.side === 'no'
      ? resolvedLiveAsk
      : typeof selection.askNo === 'number' && selection.askNo >= 1 && selection.askNo <= 99
        ? selection.askNo
        : sampleDataOnly && propBestAsk === undefined
          ? noMidpoint
          : null;

  const hasLiveAsk =
    resolvedLiveAsk !== null ||
    (sampleDataOnly && propBestAsk === undefined);
  const effectiveBuyAsk: number | null =
    resolvedLiveAsk !== null
      ? resolvedLiveAsk
      : sampleDataOnly && propBestAsk === undefined
        ? activeMidpoint
        : null;
  const askPrice = effectiveBuyAsk ?? 0;
  const bidPrice: number | null = resolvedLiveBid;
  const spreadPrice: number | null =
    effectiveBuyAsk !== null && bidPrice !== null ? Math.max(0, effectiveBuyAsk - bidPrice) : null;
  const activeExecPrice: number | null = action === 'buy' ? effectiveBuyAsk : bidPrice;
  const hasHoldingData = typeof heldYes === 'number' || typeof heldNo === 'number';
  const heldForSide = selection.side === 'yes' ? (heldYes ?? 0) : (heldNo ?? 0);
  const heldCostTotal = selection.side === 'yes' ? (heldYesCostInclFee ?? 0) : (heldNoCostInclFee ?? 0);
  const noPositionToSell = action === 'sell' && hasHoldingData && heldForSide <= 0;

  // Sync limit price & cancel stale review when the selected contract or side changes
  useEffect(() => {
    if (action === 'buy' && effectiveBuyAsk === null) {
      setOrderMode('limit');
      setShowAdvanced(true);
    }
    const nextPrice = action === 'buy' ? effectiveBuyAsk : bidPrice;
    if (!selection.prefillLimit) {
      setLimitPriceStr(nextPrice !== null ? String(nextPrice) : '');
    }
    setReviewing(false);
    setBackendError(null);
  }, [selection.id, selection.side, effectiveBuyAsk, bidPrice, action, selection.prefillLimit]);

  // Apply explicit price prefill from clicking a level in the inline Kalshi order book
  const lastPrefillSeqRef = useRef<number | null>(null);
  useEffect(() => {
    const prefill = selection.prefillLimit;
    if (!prefill || lastPrefillSeqRef.current === prefill.seq) return;
    lastPrefillSeqRef.current = prefill.seq;
    if (prefill.action) {
      setAction(prefill.action);
    }
    setOrderMode('limit');
    setShowAdvanced(true);
    setLimitPriceStr(String(Math.max(1, Math.min(99, Math.round(prefill.price)))));
    setReviewing(false);
    setBackendError(null);
  }, [selection.prefillLimit]);

  useEffect(() => {
    setReviewing(false);
    setBackendError(null);
    setExpirationMenuOpen(false);
  }, [action, orderMode]);

  // Persist 1-Click preference
  useEffect(() => {
    try {
      window.localStorage.setItem(ONE_CLICK_STORAGE_KEY, oneClickEnabled ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [oneClickEnabled]);

  // Close mode menu, expiration menu, and tooltips on outside pointer down or Escape key
  useEffect(() => {
    if (!modeMenuOpen && !expirationMenuOpen && !openTooltip) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (modeMenuRef.current && !modeMenuRef.current.contains(event.target as Node)) {
        setModeMenuOpen(false);
      }
      if (expirationMenuRef.current && !expirationMenuRef.current.contains(event.target as Node)) {
        setExpirationMenuOpen(false);
      }
      const target = event.target as HTMLElement | null;
      if (!target?.closest('[data-ticket-tooltip]')) {
        setOpenTooltip(null);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setModeMenuOpen(false);
        setExpirationMenuOpen(false);
        setOpenTooltip(null);
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [modeMenuOpen, expirationMenuOpen, openTooltip]);

  const amount = Math.max(0, Math.floor(Number(amountStr.replace(/[^0-9]/g, '')) || 0));
  const enteredContracts = Math.max(0, Math.floor(Number(contractsStr.replace(/[^0-9]/g, '')) || 0));
  const parsedLimitRaw = Number(limitPriceStr.replace(/[^0-9]/g, ''));
  const limitPrice =
    limitPriceStr === '' ? 0 : Math.max(1, Math.min(99, Math.floor(parsedLimitRaw || 0)));

  const singleQuote = useMemo(() => {
    const sellPrice = bidPrice ?? 0;
    const refPrice =
      orderMode === 'limit' ? limitPrice : action === 'buy' ? askPrice : sellPrice;

    if (orderMode === 'rwf') {
      if (action === 'buy') {
        if (askPrice <= 0) {
          return {
            contracts: 0,
            unitPrice: 0,
            totalCost: 0,
            fee: 0,
            maxPayout: 0,
            profit: 0,
          };
        }
        const unitCost = askPrice + FEE_PER_CONTRACT;
        const contracts = amount >= unitCost ? Math.floor(amount / unitCost) : 0;
        const fee = contracts * FEE_PER_CONTRACT;
        const totalCost = contracts * unitCost;
        const maxPayout = contracts * PAYOUT_PER_CONTRACT;
        return {
          contracts,
          unitPrice: askPrice,
          totalCost,
          fee,
          maxPayout,
          profit: Math.max(0, maxPayout - totalCost),
        };
      }
      const rawContracts = sellPrice > 0 && amount >= sellPrice ? Math.floor(amount / sellPrice) : 0;
      const contracts = hasHoldingData ? Math.min(heldForSide, rawContracts) : rawContracts;
      const fee = contracts * FEE_PER_CONTRACT;
      const proceeds = Math.max(0, contracts * sellPrice - fee);
      return {
        contracts,
        unitPrice: sellPrice,
        totalCost: proceeds,
        fee,
        maxPayout: proceeds,
        profit: proceeds,
      };
    }

    if (orderMode !== 'limit' && refPrice <= 0) {
      return {
        contracts: 0,
        unitPrice: 0,
        totalCost: 0,
        fee: 0,
        maxPayout: 0,
        profit: 0,
      };
    }

    const contracts = enteredContracts;
    const fee = contracts * FEE_PER_CONTRACT;
    if (action === 'buy') {
      const unitCost = refPrice > 0 ? refPrice + FEE_PER_CONTRACT : 0;
      const totalCost = contracts * unitCost;
      const maxPayout = contracts * PAYOUT_PER_CONTRACT;
      return {
        contracts,
        unitPrice: refPrice,
        totalCost,
        fee,
        maxPayout,
        profit: Math.max(0, maxPayout - totalCost),
      };
    }
    const gross = contracts * refPrice;
    const proceeds = Math.max(0, gross - fee);
    return {
      contracts,
      unitPrice: refPrice,
      totalCost: proceeds,
      fee,
      maxPayout: proceeds,
      profit: proceeds,
    };
  }, [orderMode, action, amount, enteredContracts, askPrice, bidPrice, limitPrice, hasHoldingData, heldForSide]);

  // Validation checks
  const invalidLimitPrice = orderMode === 'limit' && (limitPrice < 1 || limitPrice > 99);
  const exceedsHolding = action === 'sell' && hasHoldingData && singleQuote.contracts > heldForSide;
  const insufficientBalance = action === 'buy' && singleQuote.totalCost > availableCash;

  const validationError = useMemo(() => {
    if (invalidLimitPrice) {
      return 'Enter a limit price between 1 RWF and 99 RWF.';
    }
    if (noPositionToSell) {
      return null;
    }
    if (exceedsHolding && singleQuote.contracts > 0) {
      return `You hold ${formatNumber(heldForSide, locale)} ${selection.side === 'yes' ? 'Yes' : 'No'} contract${heldForSide === 1 ? '' : 's'}. Lower your order size.`;
    }
    if (insufficientBalance && singleQuote.contracts > 0) {
      return `Insufficient available balance (${formatMoney(availableCash, locale)}).`;
    }
    return null;
  }, [
    invalidLimitPrice,
    noPositionToSell,
    exceedsHolding,
    heldForSide,
    selection.side,
    insufficientBalance,
    singleQuote.contracts,
    availableCash,
    locale,
  ]);

  const normalizedStatus = marketStatus ? marketStatus.toLowerCase() : 'open';
  const marketNotOpen = isBackendLiveMarket && normalizedStatus !== 'open';
  const marketClosedMessage =
    normalizedStatus === 'paused' || normalizedStatus === 'halted'
      ? 'Trading is temporarily paused on this market.'
      : normalizedStatus === 'determined' || normalizedStatus === 'settled' || normalizedStatus === 'voided'
        ? 'This game market is settled and closed for trading.'
        : 'This game market is not currently open for trading.';

  const noOfferToBuy =
    isBackendLiveMarket && action === 'buy' && orderMode !== 'limit' && !hasLiveAsk;

  const canSubmitSingle =
    !sampleDataOnly &&
    isBackendLiveMarket &&
    !marketNotOpen &&
    !noOfferToBuy &&
    !noPositionToSell &&
    !exceedsHolding &&
    singleQuote.contracts > 0 &&
    !invalidLimitPrice &&
    !insufficientBalance;

  const fetchFreshConstraints = async (targetPrice: number): Promise<OrderConstraintSnapshot | null> => {
    const getConstraints = bridge?.services.core.getOrderConstraints;
    if (!isBackendLiveMarket || !selection.backendMarketId || !getConstraints) {
      return null;
    }
    const res = await getConstraints({
      marketId: selection.backendMarketId,
      side: action === 'buy' ? selection.side : selection.side === 'yes' ? 'no' : 'yes',
      price: action === 'buy' ? targetPrice : Math.max(1, Math.min(99, 100 - targetPrice)),
    });
    if (!res.ok || !res.data) return null;
    const snap: OrderConstraintSnapshot = {
      maxOrderSize: res.data.max_order_size,
      availableLiquidity: res.data.available_liquidity,
      makerQuoteSize: res.data.maker_quote_size,
      traderLiquidity: res.data.trader_liquidity,
      mmConfiguredSize: res.data.mm_configured_size,
      bestAsk: res.data.best_ask,
      totalBookDepth: res.data.total_book_depth,
    };
    setLiveConstraints(snap);
    return snap;
  };

  useEffect(() => {
    if (!isBackendLiveMarket || !selection.backendMarketId) {
      setLiveConstraints(null);
      return;
    }
    let active = true;
    const refPrice =
      orderMode === 'limit'
        ? limitPrice
        : action === 'buy'
          ? askPrice > 0
            ? askPrice
            : activeMidpoint
          : (bidPrice ?? activeMidpoint);
    void (async () => {
      const snap = await fetchFreshConstraints(refPrice);
      if (!active || !snap) return;
      setLiveConstraints(snap);
    })();
    return () => {
      active = false;
    };
  }, [isBackendLiveMarket, selection.backendMarketId, selection.side, action, orderMode, limitPrice, askPrice, bidPrice, activeMidpoint]);

  const executeSingleOrder = async (overrideQty?: number) => {
    if (!canSubmitSingle || submitting || !isBackendLiveMarket || !bridge || !selection.backendMarketId) {
      return;
    }
    const targetQty = overrideQty ?? singleQuote.contracts;
    if (targetQty <= 0) return;

    setBackendError(null);
    setSubmitting(true);
    const marketId = selection.backendMarketId;
    const targetPrice =
      orderMode === 'limit'
        ? limitPrice
        : askPrice;
    const effectiveTif: 'gtc' | 'ioc' | 'fok' =
      orderMode === 'limit' ? expiration : 'ioc';
    const isAdjustedRwf = orderMode === 'rwf' && overrideQty !== undefined;

    let res;
    if (action === 'buy') {
      if (orderMode === 'rwf' && !isAdjustedRwf) {
        res = await bridge.services.core.quickBet({
          marketId,
          side: selection.side,
          amount,
          maxPrice: askPrice,
        });
      } else {
        res = await bridge.services.core.placeOrder({
          marketId,
          side: selection.side,
          price: targetPrice,
          qty: targetQty,
          tif: effectiveTif,
          postOnly: orderMode === 'limit' && expiration === 'gtc' ? postOnly : false,
        });
      }
    } else if (orderMode === 'limit') {
      res = await bridge.services.core.placeOrder({
        marketId,
        side: selection.side === 'yes' ? 'no' : 'yes',
        price: Math.max(1, Math.min(99, 100 - limitPrice)),
        qty: targetQty,
        tif: expiration,
        postOnly: expiration === 'gtc' ? postOnly : false,
      });
    } else {
      res = await bridge.services.core.cashout({
        marketId,
        side: selection.side,
        qty: targetQty,
      });
    }
    setSubmitting(false);
    setConstraintModal(null);

    if (!res.ok) {
      const msg = res.error ?? 'Order could not be completed. Please review your order details and try again.';
      setBackendError(msg);
      feedback?.showResult(
        buildOrderResultConfig({
          locale,
          action,
          outcomeLabel: selection.outcomeLabel,
          ok: false,
          isLimit: orderMode === 'limit',
          errorMessage: msg,
        })
      );
      return;
    }

    await Promise.all([bridge.refreshAccount(), bridge.refreshMarkets()]);
    window.dispatchEvent(
      new CustomEvent('esekoko:order-updated', { detail: { marketId } })
    );
    const filledQty = res.data?.filled ?? 0;
    const restingQty = res.data?.resting ?? 0;
    const cancelledQty = res.data?.cancelled ?? 0;
    const resultConfig = buildOrderResultConfig({
      locale,
      action,
      outcomeLabel: selection.outcomeLabel,
      ok: true,
      isLimit: orderMode === 'limit',
      limitPrice: orderMode === 'limit' ? limitPrice : undefined,
      filled: filledQty,
      resting: restingQty,
      cancelled: cancelledQty,
      requestedQty: targetQty,
      totalSpent: res.data?.totalSpent ?? 0,
      totalFees: res.data?.totalFees ?? 0,
      netReceived:
        action === 'sell' && res.data
          ? Math.max(0, res.data.nettedAmount - res.data.totalSpent - res.data.totalFees)
          : undefined,
      referenceId: res.data?.orderId,
    });
    const summary = formatExecutionSummary({
      action,
      side: selection.side,
      outcomeLabel: selection.outcomeLabel,
      requestedQty: targetQty,
      filledQty,
      restingQty,
      cancelledQty,
      limitPrice: orderMode === 'limit' ? limitPrice : undefined,
    });
    setSubmitted(true);
    setReviewing(false);
    window.setTimeout(() => setSubmitted(false), 1800);
    if (feedback) {
      feedback.showResult(resultConfig);
    } else {
      onSubmitOrder(summary.description ? `${summary.title} (${summary.description})` : summary.title);
    }
  };

  const checkConstraintsAndExecute = async () => {
    if (!canSubmitSingle || submitting) return;
    const refPrice =
      orderMode === 'limit'
        ? limitPrice
        : action === 'buy'
          ? Math.min(99, askPrice + (orderMode === 'rwf' ? 8 : 0))
          : (bidPrice ?? activeMidpoint);
    const fresh = (await fetchFreshConstraints(refPrice)) ?? liveConstraints;
    const effectiveTif: 'gtc' | 'ioc' | 'fok' = orderMode === 'limit' ? expiration : 'ioc';
    const assessment = evaluateOrderConstraints({
      requestedQty: singleQuote.contracts,
      tif: effectiveTif,
      postOnly: orderMode === 'limit' && expiration === 'gtc' ? postOnly : false,
      isQuickOrder: orderMode === 'rwf',
      constraints: fresh,
    });
    if (assessment.requiresConfirmation) {
      setConstraintModal({
        assessment,
        submitQty: assessment.eligibleQty,
      });
      return;
    }
    await executeSingleOrder();
  };

  const handlePrimarySingleClick = () => {
    if (!canSubmitSingle || submitting) return;
    if (oneClickEnabled || reviewing) {
      void checkConstraintsAndExecute();
      return;
    }
    setReviewing(true);
  };

  const comboBackendLegs = comboLegs.filter((l) => Boolean(l.backendMarketId));
  const comboContracts = Math.max(1, orderMode === 'rwf' ? singleQuote.contracts : enteredContracts);
  const canSubmitCombo =
    !sampleDataOnly &&
    bridge?.services.core.kind === 'backend' &&
    typeof bridge.services.core.placeCombo === 'function' &&
    comboLegs.length >= 2 &&
    comboBackendLegs.length === comboLegs.length;

  const executeComboOrder = async () => {
    const placeComboFn = bridge?.services.core.placeCombo;
    if (!canSubmitCombo || submitting || !bridge || !placeComboFn) return;
    setBackendError(null);
    setSubmitting(true);
    const res = await placeComboFn(
      comboBackendLegs.map((leg) => ({
        marketId: leg.backendMarketId!,
        side: leg.side,
        price:
          leg.backendMarketId === selection.backendMarketId &&
          leg.side === selection.side &&
          effectiveBuyAsk !== null
            ? effectiveBuyAsk
            : Math.max(1, Math.min(99, leg.prob)),
        qty: comboContracts,
        tif: orderMode === 'limit' ? expiration : 'ioc',
        postOnly: orderMode === 'limit' && expiration === 'gtc' ? postOnly : false,
        contractType: leg.contractType ?? 'moneyline',
      }))
    );
    setSubmitting(false);

    if (!res.ok) {
      const errMsg = res.error ?? 'Combo order rejected by backend';
      setBackendError(errMsg);
      feedback?.showResult({
        status: 'error',
        statusLabel: 'Failed',
        title: 'Combo not placed',
        subtitle: errMsg,
        primaryLabel: 'Try again',
      });
      return;
    }

    await Promise.all([bridge.refreshAccount(), bridge.refreshMarkets()]);
    window.dispatchEvent(
      new CustomEvent('esekoko:order-updated', {
        detail: { marketIds: comboBackendLegs.map((l) => l.backendMarketId).filter(Boolean) },
      })
    );
    setSubmitted(true);
    setReviewing(false);
    onClearCombo?.();
    window.setTimeout(() => setSubmitted(false), 1800);
    if (feedback) {
      feedback.showResult({
        status: 'success',
        statusLabel: 'Completed',
        title: 'Combo placed',
        amount: `${comboBackendLegs.length} legs`,
        subtitle: `${comboContracts} contracts per leg`,
        primaryLabel: 'Done',
      });
    } else {
      onSubmitOrder(`Executed ${comboBackendLegs.length}-leg combo (${comboContracts} contracts/leg)`);
    }
  };

  const selectOrderMode = (nextMode: OrderMode) => {
    if (nextMode === 'contracts' && orderMode === 'rwf' && singleQuote.contracts > 0) {
      setContractsStr(String(singleQuote.contracts));
    }
    if (nextMode === 'limit') {
      setShowAdvanced(true);
      if (orderMode === 'rwf' && singleQuote.contracts > 0) {
        setContractsStr(String(singleQuote.contracts));
      }
      if (!limitPriceStr || limitPrice < 1 || limitPrice > 99) {
        const fallbackPrice = action === 'buy' ? effectiveBuyAsk : bidPrice;
        setLimitPriceStr(fallbackPrice != null ? String(fallbackPrice) : '');
      }
    }
    setOrderMode(nextMode);
    setModeMenuOpen(false);
    setReviewing(false);
  };

  const formattedDisplayAmount = amount > 0 ? formatNumber(amount, locale) : '0';
  const formattedDisplayContracts =
    enteredContracts > 0 ? formatNumber(enteredContracts, locale) : '0';

  const yesOutcomeLabel = getOutcomeLabel(wordingMarket, 'yes', locale);
  const noOutcomeLabel = getOutcomeLabel(wordingMarket, 'no', locale);
  const isAwayView =
    selection.kind === 'game' &&
    Boolean(selection.outcomeLabel) &&
    Boolean(noOutcomeLabel) &&
    selection.outcomeLabel === noOutcomeLabel &&
    yesOutcomeLabel !== noOutcomeLabel;
  // Underlying side backing the displayed outcomeLabel team vs opposing it
  const displaySide: 'yes' | 'no' = isAwayView
    ? selection.side === 'no'
      ? 'yes'
      : 'no'
    : selection.side;
  const displayYesAsk = isAwayView ? noAskPrice : yesAskPrice;
  const displayNoAsk = isAwayView ? yesAskPrice : noAskPrice;
  const sideWord = selection.side === 'yes' ? yesOutcomeLabel : noOutcomeLabel;
  const oppositeSideWord = selection.side === 'yes' ? noOutcomeLabel : yesOutcomeLabel;
  const actionWord = action === 'buy' ? 'Buy' : 'Sell';
  const closedCostBasis =
    action === 'sell' && hasHoldingData && heldForSide > 0 && heldCostTotal > 0 && singleQuote.contracts > 0
      ? Math.round((heldCostTotal / heldForSide) * singleQuote.contracts)
      : null;
  const sellProfitLoss =
    action === 'sell' && closedCostBasis !== null
      ? singleQuote.totalCost - closedCostBasis
      : null;

  return (
    <div className="min-w-0 space-y-3">
      {/* Standalone Kalshi-style COMBO pill button above the order ticket */}
      {!isSheet && onOpenComboBuilder && (
        <ComboLaunchButton legCount={comboLegs.length} onClick={onOpenComboBuilder} />
      )}

      {/* Main Kalshi-styled Ticket Card (overflow-visible so order-mode popover never clips) */}
      <div
        className={`relative w-full min-w-0 max-w-full rounded-[14px] border border-[var(--line)] bg-[var(--surface)] ${
          isSheet ? 'rounded-b-none border-b-0 border-x-0' : ''
        }`}
      >
        {isSheet && onClose && (
          <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
            <span className="text-xs font-extrabold uppercase tracking-[0.04em] text-[var(--muted)]">
              Order Ticket
            </span>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

          <div className="min-w-0 space-y-3.5 p-3.5 sm:p-4">
            {sampleDataOnly && (
              <div className="space-y-1 rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2">
                <span className="inline-block whitespace-nowrap rounded-[5px] border border-[var(--line)] bg-[var(--field)] px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.04em] text-[var(--muted)]">
                  {sampleDataLabel}
                </span>
                <p className="text-[11px] font-semibold leading-snug text-[var(--muted)]">
                  {translate(locale, 'notice.sampleDataDisabled')}
                </p>
              </div>
            )}

            {/* BUY / SELL underline tabs + Order Mode Dropdown (no duplicate Combo tab when ComboLaunchButton sits above) */}
            <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] pb-2.5">
              <div className="flex min-w-0 items-center gap-4">
                <button
                  type="button"
                  disabled={sampleDataOnly}
                  onClick={() => {
                    setComboMode(false);
                    setAction('buy');
                  }}
                  className={`relative -mb-[11px] shrink-0 pb-2.5 text-xs font-extrabold uppercase tracking-[0.05em] transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${
                    !comboMode && action === 'buy'
                      ? 'text-[var(--text)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  Buy
                  {!comboMode && action === 'buy' && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--text)]" />
                  )}
                </button>
                <button
                  type="button"
                  disabled={sampleDataOnly}
                  onClick={() => {
                    setComboMode(false);
                    setAction('sell');
                  }}
                  className={`relative -mb-[11px] shrink-0 pb-2.5 text-xs font-extrabold uppercase tracking-[0.05em] transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${
                    !comboMode && action === 'sell'
                      ? 'text-[var(--text)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  Sell
                  {!comboMode && action === 'sell' && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--text)]" />
                  )}
                </button>
                {(isSheet || !onOpenComboBuilder) && (
                  <button
                    type="button"
                    disabled={sampleDataOnly && !onOpenComboBuilder}
                    onClick={() => {
                      if (onOpenComboBuilder) {
                        onOpenComboBuilder();
                        return;
                      }
                      setComboMode((v) => !v);
                    }}
                    className={`inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[6px] border px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.04em] transition-colors disabled:cursor-not-allowed disabled:opacity-55 ${
                      comboMode || comboLegs.length > 0
                        ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)]'
                        : 'border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    <span>Combo{comboLegs.length > 0 ? ` (${comboLegs.length})` : ''}</span>
                  </button>
                )}
              </div>

              <div ref={modeMenuRef} className="relative">
                <button
                  type="button"
                  aria-haspopup="menu"
                  aria-expanded={modeMenuOpen}
                  onClick={() => {
                    setExpirationMenuOpen(false);
                    setModeMenuOpen((v) => !v);
                  }}
                  className="inline-flex items-center gap-1 rounded-[6px] px-1.5 py-0.5 text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--text)] transition-colors hover:bg-[var(--field)] whitespace-nowrap"
                >
                  <span>{MODE_LABELS[orderMode]}</span>
                  <ChevronDown
                    className={`h-3.5 w-3.5 text-[var(--muted)] transition-transform ${
                      modeMenuOpen ? 'rotate-180' : ''
                    }`}
                  />
                </button>

                {modeMenuOpen && (
                  <div
                    role="menu"
                    aria-label="Order entry mode"
                    className="absolute right-0 top-full z-40 mt-2 w-[256px] rounded-[12px] border border-[var(--line)] bg-[var(--surface)] py-1.5 shadow-[0_14px_34px_rgba(0,0,0,0.28)] dark:bg-[#242725]"
                  >
                    {(['rwf', 'contracts', 'limit'] as const).map((modeKey) => {
                      const active = orderMode === modeKey;
                      return (
                        <button
                          key={modeKey}
                          type="button"
                          role="menuitemradio"
                          aria-checked={active}
                          onClick={() => selectOrderMode(modeKey)}
                          className={`flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left transition-colors ${
                            active
                              ? 'bg-[var(--field)] text-[var(--text)]'
                              : 'text-[var(--text)]/90 hover:bg-[var(--field)]/70'
                          }`}
                        >
                          <span className="min-w-0">
                            <span className="block text-[12px] font-extrabold uppercase tracking-[0.04em]">
                              {MODE_LABELS[modeKey]}
                            </span>
                            <span className="block text-[10px] font-medium text-[var(--muted)]">
                              {MODE_DESCRIPTIONS[modeKey]}
                            </span>
                          </span>
                          {active && (
                            <Check className="h-3.5 w-3.5 shrink-0 text-[#00875F] dark:text-[#2EE6A6]" />
                          )}
                        </button>
                      );
                    })}

                    <div className="my-1 border-t border-[var(--line)]" />

                    <button
                      type="button"
                      role="switch"
                      aria-checked={oneClickEnabled}
                      onClick={() => setOneClickEnabled((v) => !v)}
                      className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors hover:bg-[var(--field)]/60"
                    >
                      <span className="text-[12px] font-semibold text-[var(--text)]">
                        Submit order with 1-Click
                      </span>
                      <span
                        aria-hidden="true"
                        className={`relative inline-flex h-[22px] w-[38px] shrink-0 items-center rounded-full p-0.5 transition-colors ${
                          oneClickEnabled
                            ? 'bg-[#00A870]'
                            : 'bg-[var(--line)] dark:bg-[#414542]'
                        }`}
                      >
                        <span
                          className={`inline-block h-[18px] w-[18px] rounded-full bg-white shadow-sm transition-transform ${
                            oneClickEnabled ? 'translate-x-4' : 'translate-x-0'
                          }`}
                        />
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Kalshi-aligned matchup/event & outcome header */}
            {(() => {
              const isDraw = isDrawOutcome(selection.outcomeLabel);
              const cleanEvent = cleanFixtureEventTitle(selection.eventTitle);
              const logoNode = isDraw ? (
                <SportsLogo
                  src={DRAW_LOGO_META.src}
                  alt={selection.outcomeLabel}
                  fallbackCode={DRAW_LOGO_META.code}
                  color={DRAW_LOGO_META.color}
                  size="sm"
                  rounded="full"
                  className="!h-7 !w-7"
                />
              ) : selection.kind === 'market' && selection.logoSrc ? (
                <SportsLogo
                  src={selection.logoSrc}
                  alt={selection.outcomeLabel}
                  fallbackCode={selection.teamCode}
                  color={selection.color}
                  pad={selection.logoPad}
                  size="sm"
                  rounded="square"
                  className="!h-7 !w-7"
                />
              ) : (
                <NbaTeamBadge
                  teamCode={selection.teamCode}
                  logoSrc={selection.logoSrc}
                  logoPad={selection.logoPad}
                  color={selection.color}
                  size="sm"
                  className="!h-7 !w-7"
                />
              );
              return (
                <TicketHeader
                  eventTitle={cleanEvent}
                  outcomeTitle={selection.outcomeLabel}
                  logo={logoNode}
                />
              );
            })()}

            {/* Segmented Pill Toggle: Yes/No aligned strictly to the displayed outcomeLabel */}
            <div className="flex w-full min-w-0 items-center gap-1 rounded-full bg-[var(--field)] p-0.5">
              <button
                type="button"
                disabled={sampleDataOnly}
                onClick={() => onChangeSide(isAwayView ? 'no' : 'yes')}
                className={`flex h-8 min-w-0 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-full px-3 text-[11px] font-extrabold uppercase tracking-[0.03em] tabular-nums transition-all disabled:cursor-not-allowed disabled:opacity-55 ${
                  displaySide === 'yes'
                    ? 'bg-[#00A870] text-white shadow-sm'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <span>{translate(locale, 'answer.yes')}</span>
                <span>
                  {displayYesAsk !== null ? `${displayYesAsk} RWF` : '—'}
                </span>
              </button>
              <button
                type="button"
                disabled={sampleDataOnly}
                onClick={() => onChangeSide(isAwayView ? 'yes' : 'no')}
                className={`flex h-8 min-w-0 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-full px-3 text-[11px] font-extrabold uppercase tracking-[0.03em] tabular-nums transition-all disabled:cursor-not-allowed disabled:opacity-55 ${
                  displaySide === 'no'
                    ? 'bg-[#D92D20] text-white shadow-sm'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <span>{translate(locale, 'answer.no')}</span>
                <span>
                  {displayNoAsk !== null ? `${displayNoAsk} RWF` : '—'}
                </span>
              </button>
            </div>

            {/* Dynamic wrap-safe summary message box */}
            <TicketSummaryBox
              outcomeLabel={selection.outcomeLabel || sideWord}
              sideWord={translate(locale, displaySide === 'yes' ? 'answer.yes' : 'answer.no')}
              side={displaySide}
              priceText={activeExecPrice !== null ? `${activeExecPrice} RWF` : '—'}
              message={
                singleQuote.contracts > 0
                  ? formatTicketSummarySentence({
                      market: wordingMarket,
                      side: selection.side,
                      action,
                      payRwf: singleQuote.totalCost,
                      getRwf: singleQuote.maxPayout,
                      contracts: singleQuote.contracts,
                      locale,
                    })
                  : locale === 'fr'
                    ? `Gagne ${getWinCondition(wordingMarket, selection.side, locale)}.`
                    : locale === 'rw'
                      ? `Utsinda ${getWinCondition(wordingMarket, selection.side, locale)}.`
                      : `Wins ${getWinCondition(wordingMarket, selection.side, locale)}.`
              }
              locale={locale}
            />

            {noOfferToBuy && (
              <div className="rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2 text-[11px] leading-snug text-[var(--muted)]">
                <div className="font-bold text-[var(--text)]">
                  No sellers available for instant buy
                </div>
                <div className="mt-0.5">
                  No offer is resting on the book right now. Switch to Limit order under Advanced to propose your price.
                </div>
              </div>
            )}

            {/* Play money note & Simple / Advanced toggle */}
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <div className="relative" data-ticket-tooltip>
                <button
                  type="button"
                  onClick={() => setOpenTooltip((t) => (t === 'play' ? null : 'play'))}
                  className="border-b border-dashed border-[var(--muted)]/55 text-[10px] font-semibold text-[var(--muted)] hover:text-[var(--text)]"
                >
                  Play money
                </button>
                {openTooltip === 'play' && (
                  <div className="absolute left-0 top-full z-30 mt-1.5 w-52 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] p-2.5 text-[11px] leading-snug text-[var(--muted)] shadow-xl dark:bg-[#242725]">
                    Simulated RWF play-money balance. Each winning contract settles at{' '}
                    <strong className="text-[var(--text)]">RWF 100</strong>.
                  </div>
                )}
              </div>
              <button
                type="button"
                onClick={() => setShowAdvanced((v) => !v)}
                className="shrink-0 font-bold text-[var(--primary)] hover:underline"
              >
                {showAdvanced ? 'Simple' : 'Advanced'}
              </button>
            </div>

            {/* Advanced Panel: Live Bid / Ask / Spread + Instant vs Limit order switcher */}
            {showAdvanced && (
              <div className="space-y-2 rounded-[10px] border border-[var(--line)] bg-[var(--field)]/45 p-2.5 text-[11px]">
                <div className="flex items-center justify-between gap-2 tabular-nums">
                  <button
                    type="button"
                    disabled={bidPrice === null}
                    onClick={() => {
                      if (orderMode === 'limit' && bidPrice !== null) setLimitPriceStr(String(bidPrice));
                    }}
                    className="text-[var(--muted)] transition-colors hover:text-[var(--text)] disabled:opacity-50"
                  >
                    Bid <strong className="text-[var(--text)]">{bidPrice !== null ? formatPrice(bidPrice, locale) : '—'}</strong>
                  </button>
                  <button
                    type="button"
                    disabled={effectiveBuyAsk === null}
                    onClick={() => {
                      if (orderMode === 'limit' && effectiveBuyAsk !== null) setLimitPriceStr(String(effectiveBuyAsk));
                    }}
                    className="text-[var(--muted)] transition-colors hover:text-[var(--text)] disabled:opacity-50"
                  >
                    Ask <strong className="text-[var(--text)]">{effectiveBuyAsk !== null ? formatPrice(effectiveBuyAsk, locale) : '—'}</strong>
                  </button>
                  <span className="text-[var(--muted)]">
                    Spread <strong className="text-[var(--text)]">{spreadPrice !== null ? formatPrice(spreadPrice, locale) : '—'}</strong>
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] p-0.5">
                  <button
                    type="button"
                    onClick={() => selectOrderMode('rwf')}
                    className={`rounded-[6px] py-1 text-[11px] font-bold transition-colors ${
                      orderMode !== 'limit'
                        ? 'bg-[var(--field)] text-[var(--text)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    Instant order
                  </button>
                  <button
                    type="button"
                    onClick={() => selectOrderMode('limit')}
                    className={`rounded-[6px] py-1 text-[11px] font-bold transition-colors ${
                      orderMode === 'limit'
                        ? 'bg-[var(--field)] text-[var(--text)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    Limit order
                  </button>
                </div>
              </div>
            )}

            {/* Upfront Sell empty-position guard */}
            {noPositionToSell ? (
              <div className="space-y-3 rounded-[10px] border border-[var(--line)] bg-[var(--field)]/60 px-4 py-6 text-center">
                <p className="text-xs font-bold text-[var(--text)]">
                  No {sideWord} contracts held yet
                </p>
                <p className="text-[11px] text-[var(--muted)]">
                  Buy {sideWord} contracts first before placing a sell order.
                </p>
                <button
                  type="button"
                  onClick={() => setAction('buy')}
                  className="inline-flex h-8 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]"
                >
                  Switch to Buy
                </button>
              </div>
            ) : (
            <>

            {/* REVIEW CONFIRMATION PANEL (when 1-Click is OFF and user clicked Review) */}
            {reviewing ? (
              <div className="space-y-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface-subtle)] p-3.5">
                <div className="flex items-center justify-between border-b border-[var(--line)] pb-2">
                  <span className="text-xs font-extrabold uppercase tracking-[0.05em] text-[var(--text)]">
                    Confirm {actionWord}
                  </span>
                  <span
                    className={`rounded-[6px] px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                      selection.side === 'yes'
                        ? 'bg-[#00A870]/15 text-[#00875F] dark:text-[#2EE6A6]'
                        : 'bg-[var(--no-bg)] text-[var(--no)]'
                    }`}
                  >
                    {sideWord} · {MODE_LABELS[orderMode]}
                  </span>
                </div>

                <div className="space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--muted)]">Contract</span>
                    <span className="max-w-[175px] truncate font-bold text-[var(--text)]">
                      {selection.outcomeLabel}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--muted)]">Quantity</span>
                    <span className="font-bold tabular-nums text-[var(--text)]">
                      {formatNumber(singleQuote.contracts, locale)} contracts @ {formatPrice(singleQuote.unitPrice, locale)}
                    </span>
                  </div>
                  {orderMode === 'limit' && (
                    <div className="flex items-center justify-between">
                      <span className="text-[var(--muted)]">Time in force</span>
                      <span className="font-bold text-[var(--text)]">
                        {EXPIRATION_LABELS[expiration]}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--muted)]">
                      {action === 'buy' ? 'Est. fee' : 'Closing fee'}
                    </span>
                    <span className="font-semibold tabular-nums text-[var(--text)]">
                      {formatMoney(singleQuote.fee, locale)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between border-t border-[var(--line)] pt-2.5">
                    <span className="text-xs font-bold text-[var(--text)]">
                      {action === 'buy' ? 'Total cost' : 'Net received after fee'}
                    </span>
                    <span className="text-base font-extrabold tabular-nums text-[var(--text)]">
                      {formatMoney(singleQuote.totalCost, locale)}
                    </span>
                  </div>
                  {action === 'buy' ? (
                    <div className="flex items-center justify-between pt-0.5">
                      <span className="text-[11px] font-medium text-[var(--muted)]">
                        Est. max payout (if outcome wins)
                      </span>
                      <span className="text-xs font-semibold tabular-nums text-[var(--muted)]">
                        {formatMoney(singleQuote.maxPayout, locale)}
                      </span>
                    </div>
                  ) : (
                    <>
                      {closedCostBasis !== null && (
                        <>
                          <div className="flex items-center justify-between pt-0.5">
                            <span className="text-[11px] font-medium text-[var(--muted)]">
                              Cost paid for contracts (incl. fee)
                            </span>
                            <span className="text-xs font-semibold tabular-nums text-[var(--text)]">
                              {formatMoney(closedCostBasis, locale)}
                            </span>
                          </div>
                          {sellProfitLoss !== null && (
                            <div className="flex items-center justify-between pt-0.5">
                              <span className="text-[11px] font-medium text-[var(--muted)]">
                                Cash-out Profit / Loss
                              </span>
                              <span
                                className={`text-xs font-extrabold tabular-nums ${
                                  sellProfitLoss >= 0 ? 'text-[var(--yes)]' : 'text-[var(--no)]'
                                }`}
                              >
                                {sellProfitLoss >= 0 ? '+' : ''}
                                {formatMoney(sellProfitLoss, locale)}
                              </span>
                            </div>
                          )}
                        </>
                      )}
                      <p className="rounded-[6px] bg-[var(--field)]/60 px-2.5 py-1.5 text-[10px] leading-snug text-[var(--muted)]">
                        Selling {sideWord} closes your open position immediately against buyer bids (same net payout as buying {oppositeSideWord} at 100 − bid).
                      </p>
                    </>
                  )}
                </div>

                {backendError && (
                  <AlertBanner tone="error">{backendError}</AlertBanner>
                )}

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setReviewing(false)}
                    className="h-10 flex-1 rounded-full border border-[var(--line)] bg-[var(--surface)] text-xs font-extrabold text-[var(--text)] transition-colors hover:bg-[var(--field)] disabled:opacity-45"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void checkConstraintsAndExecute()}
                    className={`h-10 flex-[1.5] rounded-full text-xs font-extrabold text-white transition-colors disabled:opacity-45 ${
                      action === 'buy'
                        ? 'bg-[#00875F] hover:bg-[#00A870]'
                        : 'bg-[#D92D20] hover:bg-[#B42318]'
                    }`}
                  >
                    {submitting ? 'Submitting…' : `Submit ${actionWord}`}
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* ORDER MODE 1: RWF (Amount) */}
                {orderMode === 'rwf' && (
                  <div>
                    <div
                      onClick={() => amountInputRef.current?.focus()}
                      className="flex h-12 cursor-text items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-transparent px-3.5 transition-colors focus-within:border-[var(--muted)]"
                    >
                      <label
                        htmlFor={amountInputId}
                        className="cursor-text text-xs font-semibold text-[var(--muted)]"
                      >
                        Amount
                      </label>
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-bold text-[var(--muted)]">RWF</span>
                        <input
                          ref={amountInputRef}
                          id={amountInputId}
                          type="text"
                          inputMode="numeric"
                          value={formattedDisplayAmount}
                          onChange={(e) => setAmountStr(e.target.value.replace(/[^0-9]/g, ''))}
                          className="w-24 bg-transparent text-right text-lg font-extrabold tabular-nums text-[var(--text)] focus:outline-none"
                        />
                      </div>
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1">
                        {PRESET_AMOUNTS.map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setAmountStr(String(preset))}
                            className={`rounded-[6px] px-2 py-0.5 text-[10px] font-bold tabular-nums transition-colors ${
                              amount === preset
                                ? 'bg-[var(--field)] text-[var(--text)]'
                                : 'text-[var(--muted)] hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
                            }`}
                          >
                            {preset >= 1000 ? `${preset / 1000}k` : preset}
                          </button>
                        ))}
                      </div>
                      <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                        {formatMoney(availableCash, locale)} available
                      </span>
                    </div>
                  </div>
                )}

                {/* ORDER MODE 2: CONTRACTS (Shares) */}
                {orderMode === 'contracts' && (
                  <div>
                    <div
                      onClick={() => contractsInputRef.current?.focus()}
                      className="flex h-12 cursor-text items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-transparent px-3.5 transition-colors focus-within:border-[var(--muted)]"
                    >
                      <label
                        htmlFor={contractsInputId}
                        className="cursor-text text-xs font-semibold text-[var(--muted)]"
                      >
                        Contracts
                      </label>
                      <input
                        ref={contractsInputRef}
                        id={contractsInputId}
                        type="text"
                        inputMode="numeric"
                        value={formattedDisplayContracts}
                        onChange={(e) => setContractsStr(e.target.value.replace(/[^0-9]/g, ''))}
                        className="w-24 bg-transparent text-right text-lg font-extrabold tabular-nums text-[var(--text)] focus:outline-none"
                      />
                    </div>

                    <div className="mt-2 flex items-center justify-between gap-2">
                      {action === 'sell' && hasHoldingData && heldForSide > 0 ? (
                        <div className="flex items-center gap-1">
                          {[0.25, 0.5, 1].map((pct) => {
                            const target = Math.max(1, Math.floor(heldForSide * pct));
                            return (
                              <button
                                key={pct}
                                type="button"
                                onClick={() => setContractsStr(String(target))}
                                className={`rounded-[6px] px-2 py-0.5 text-[10px] font-bold tabular-nums transition-colors ${
                                  enteredContracts === target
                                    ? 'bg-[var(--field)] text-[var(--text)]'
                                    : 'text-[var(--muted)] hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
                                }`}
                              >
                                {pct === 1 ? 'Max' : `${pct * 100}%`}
                              </button>
                            );
                          })}
                        </div>
                      ) : (
                        <div className="flex items-center gap-1">
                          {PRESET_CONTRACTS.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => setContractsStr(String(preset))}
                              className={`rounded-[6px] px-2 py-0.5 text-[10px] font-bold tabular-nums transition-colors ${
                                enteredContracts === preset
                                  ? 'bg-[var(--field)] text-[var(--text)]'
                                  : 'text-[var(--muted)] hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
                              }`}
                            >
                              {preset}
                            </button>
                          ))}
                        </div>
                      )}
                      <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                        {action === 'sell' && hasHoldingData
                          ? `Holding: ${formatNumber(heldForSide, locale)}`
                          : `${formatMoney(availableCash, locale)} available`}
                      </span>
                    </div>
                  </div>
                )}

                {/* ORDER MODE 3: LIMIT (Matches Kalshi Limit Screenshot) */}
                {orderMode === 'limit' && (
                  <div className="space-y-2.5">
                    <div>
                      <div
                        onClick={() => contractsInputRef.current?.focus()}
                        className="flex h-12 cursor-text items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-transparent px-3.5 transition-colors focus-within:border-[var(--muted)]"
                      >
                        <label
                          htmlFor={contractsInputId}
                          className="cursor-text text-xs font-semibold text-[var(--muted)]"
                        >
                          Contracts
                        </label>
                        <input
                          ref={contractsInputRef}
                          id={contractsInputId}
                          type="text"
                          inputMode="numeric"
                          value={formattedDisplayContracts}
                          onChange={(e) => setContractsStr(e.target.value.replace(/[^0-9]/g, ''))}
                          className="w-24 bg-transparent text-right text-lg font-extrabold tabular-nums text-[var(--text)] focus:outline-none"
                        />
                      </div>
                      <div className="mt-1.5 text-[11px] font-medium tabular-nums text-[var(--muted)]">
                        Play account · {formatMoney(availableCash, locale)} available
                      </div>
                    </div>

                    <div>
                      <div
                        onClick={() => limitPriceInputRef.current?.focus()}
                        className="flex h-12 cursor-text items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-transparent px-3.5 transition-colors focus-within:border-[var(--muted)]"
                      >
                        <div className="relative flex items-center gap-1.5" data-ticket-tooltip>
                          <label
                            htmlFor={limitPriceInputId}
                            className="cursor-text text-xs font-semibold text-[var(--muted)]"
                          >
                            Limit price
                          </label>
                          <button
                            type="button"
                            aria-label="Limit price info"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpenTooltip((t) => (t === 'limit' ? null : 'limit'));
                            }}
                            className="text-[var(--muted)] hover:text-[var(--text)]"
                          >
                            <Info className="h-3.5 w-3.5 opacity-75" />
                          </button>
                          {openTooltip === 'limit' && (
                            <div className="absolute left-0 top-full z-30 mt-1.5 w-56 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] p-2.5 text-[11px] leading-snug text-[var(--muted)] shadow-xl dark:bg-[#242725]">
                              Maximum price (1–99 RWF) for {actionWord.toLowerCase()} execution. Orders fill at your limit or better.
                            </div>
                          )}
                        </div>

                        <div className="flex items-center">
                          <input
                            ref={limitPriceInputRef}
                            id={limitPriceInputId}
                            type="text"
                            inputMode="numeric"
                            maxLength={2}
                            placeholder="1-99"
                            value={limitPriceStr}
                            onChange={(e) => {
                              const cleaned = e.target.value.replace(/[^0-9]/g, '');
                              if (cleaned === '') {
                                setLimitPriceStr('');
                                return;
                              }
                              const num = Math.min(99, Number(cleaned));
                              setLimitPriceStr(String(num));
                            }}
                            className="w-12 bg-transparent text-right text-lg font-extrabold tabular-nums text-[var(--text)] placeholder:text-sm placeholder:font-semibold placeholder:text-[var(--muted)]/60 focus:outline-none"
                          />
                          <span className="ml-1 text-xs font-extrabold text-[var(--muted)]">RWF</span>
                        </div>
                      </div>

                      <div className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium tabular-nums text-[var(--muted)]">
                        <button
                          type="button"
                          disabled={effectiveBuyAsk === null}
                          onClick={() => {
                            if (effectiveBuyAsk !== null) setLimitPriceStr(String(effectiveBuyAsk));
                          }}
                          className="hover:text-[var(--text)] hover:underline disabled:opacity-50"
                        >
                          Ask: {effectiveBuyAsk !== null ? formatPrice(effectiveBuyAsk, locale) : '—'}
                        </button>
                        <span>·</span>
                        <button
                          type="button"
                          disabled={bidPrice === null}
                          onClick={() => {
                            if (bidPrice !== null) setLimitPriceStr(String(bidPrice));
                          }}
                          className="hover:text-[var(--text)] hover:underline disabled:opacity-50"
                        >
                          Bid: {bidPrice !== null ? formatPrice(bidPrice, locale) : '—'}
                        </button>
                      </div>
                    </div>

                    {/* Expiration Selector (app-styled popover menu) */}
                    <div className="space-y-2">
                      <div ref={expirationMenuRef} className="relative">
                        <button
                          id={expirationSelectId}
                          type="button"
                          disabled={sampleDataOnly}
                          aria-haspopup="menu"
                          aria-expanded={expirationMenuOpen}
                          onClick={() => {
                            if (sampleDataOnly) return;
                            setModeMenuOpen(false);
                            setExpirationMenuOpen((v) => !v);
                          }}
                          className={`flex h-12 w-full items-center justify-between gap-2 rounded-[10px] border bg-transparent px-3.5 text-left transition-colors hover:border-[var(--muted)]/80 disabled:cursor-not-allowed disabled:opacity-55 ${
                            expirationMenuOpen ? 'border-[var(--muted)]' : 'border-[var(--line)]'
                          }`}
                        >
                          <span className="text-xs font-semibold text-[var(--muted)]">
                            Expiration
                          </span>
                          <span className="flex min-w-0 items-center gap-1.5 text-xs font-bold text-[var(--text)]">
                            <span className="truncate">{EXPIRATION_LABELS[expiration]}</span>
                            <ChevronDown
                              className={`h-3.5 w-3.5 shrink-0 text-[var(--muted)] transition-transform ${
                                expirationMenuOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </span>
                        </button>

                        <div
                          role="menu"
                          aria-label="Limit order expiration"
                          className={`absolute left-0 right-0 top-full z-40 mt-1.5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] py-1.5 shadow-[0_14px_34px_rgba(0,0,0,0.28)] dark:bg-[#242725] ${
                            expirationMenuOpen ? 'block' : 'hidden'
                          }`}
                        >
                          {EXPIRATION_OPTIONS.map((option) => {
                            const active = expiration === option.value;
                            return (
                              <button
                                key={option.value}
                                type="button"
                                role="menuitemradio"
                                aria-checked={active}
                                onClick={() => {
                                  setExpiration(option.value);
                                  setExpirationMenuOpen(false);
                                }}
                                className={`flex w-full items-center justify-between gap-2.5 px-3.5 py-2.5 text-left transition-colors ${
                                  active
                                    ? 'bg-[var(--field)] text-[var(--text)]'
                                    : 'text-[var(--text)]/90 hover:bg-[var(--field)]/70'
                                }`}
                              >
                                <span className="min-w-0 flex-1">
                                  <span className="flex items-center gap-1.5">
                                    <span className="text-[12px] font-bold text-[var(--text)]">
                                      {option.label}
                                    </span>
                                    <span className="rounded-[4px] border border-[var(--line)] bg-[var(--surface-subtle)] px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-[0.04em] text-[var(--muted)]">
                                      {option.badge}
                                    </span>
                                  </span>
                                  <span className="mt-0.5 block text-[10px] font-medium leading-snug text-[var(--muted)]">
                                    {option.description}
                                  </span>
                                </span>
                                {active && (
                                  <Check className="h-3.5 w-3.5 shrink-0 text-[#00875F] dark:text-[#2EE6A6]" />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      <label
                        className={`flex items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] px-3.5 py-2 text-xs transition-colors ${
                          expiration === 'gtc' && !sampleDataOnly
                            ? 'cursor-pointer bg-[var(--surface-subtle)]/50 hover:bg-[var(--field)]/60'
                            : 'cursor-not-allowed bg-[var(--surface-subtle)] opacity-55'
                        }`}
                      >
                        <span className="flex items-center gap-2 font-semibold text-[var(--text)]">
                          <input
                            type="checkbox"
                            disabled={sampleDataOnly || expiration !== 'gtc'}
                            checked={expiration === 'gtc' && postOnly}
                            onChange={(e) => setPostOnly(e.target.checked)}
                            className="h-3.5 w-3.5 accent-[var(--primary)]"
                          />
                          <span>Submit as resting order only (Post-only)</span>
                        </span>
                        <span className="shrink-0 text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
                          {expiration === 'gtc' ? 'Maker' : 'GTC only'}
                        </span>
                      </label>
                    </div>
                  </div>
                )}

                {/* Add to Combo action */}
                <button
                  type="button"
                  disabled={sampleDataOnly || !onToggleComboLeg}
                  onClick={() => {
                    if (!onToggleComboLeg) return;
                    onToggleComboLeg({
                      selectionId: selection.id,
                      eventTitle: selection.eventTitle,
                      outcomeLabel: selection.outcomeLabel,
                      teamCode: selection.teamCode,
                      color: selection.color,
                      prob: activeExecPrice ?? activeMidpoint,
                      side: selection.side,
                      subtitle: selection.subtitle,
                      contractType: 'moneyline',
                      backendMarketId: selection.backendMarketId,
                    });
                  }}
                  className="flex w-full items-center justify-between rounded-[10px] border border-dashed border-[var(--line)] bg-[var(--surface-subtle)] px-3.5 py-2 text-xs text-[var(--text)] transition-colors hover:border-[var(--primary)] hover:bg-[var(--field)] disabled:cursor-not-allowed disabled:opacity-55"
                >
                  <span className="font-bold">
                    {comboLegs.some((l) => l.selectionId === selection.id)
                      ? 'Remove from Combo'
                      : 'Add to Combo'}
                  </span>
                  <span className="text-[10px] font-bold uppercase tracking-[0.04em] text-[var(--primary)]">
                    {comboLegs.length > 0 ? `${comboLegs.length} legs` : 'Multi-leg'}
                  </span>
                </button>

                {comboMode && comboLegs.length > 0 && (
                  <div className="space-y-2 rounded-[10px] border border-[var(--primary)]/30 bg-[var(--primary)]/5 p-3 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-[var(--text)]">
                        Active Combo ({comboLegs.length} legs)
                      </span>
                      {onClearCombo && (
                        <button
                          type="button"
                          onClick={onClearCombo}
                          className="text-[11px] font-bold text-[var(--muted)] hover:text-[var(--no)]"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <div className="space-y-1.5">
                      {comboLegs.map((leg) => (
                        <div
                          key={leg.selectionId}
                          className="flex items-center justify-between gap-2 rounded-[6px] bg-[var(--surface)] px-2.5 py-1.5"
                        >
                          <span className="truncate font-semibold text-[var(--text)]">
                            {leg.outcomeLabel} ({leg.side.toUpperCase()})
                          </span>
                          <span className="flex shrink-0 items-center gap-2">
                            <span className="font-bold tabular-nums text-[var(--muted)]">
                              {leg.prob} RWF
                            </span>
                            {onRemoveComboLeg && (
                              <button
                                type="button"
                                onClick={() => onRemoveComboLeg(leg.selectionId)}
                                className="text-[var(--muted)] hover:text-[var(--no)]"
                                aria-label={`Remove ${leg.outcomeLabel}`}
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Quote breakdown (profit, price, fee) */}
                <div className="space-y-2 pt-1">
                  {showAdvanced && orderMode !== 'limit' && (
                    <button
                      type="button"
                      onClick={() => selectOrderMode('limit')}
                      className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-1.5 text-left text-[11px] font-bold text-[var(--text)] hover:bg-[var(--field)]"
                    >
                      Set a custom limit price (maker/taker &amp; post-only) →
                    </button>
                  )}

                  <div className="space-y-1.5 border-t border-[var(--line)]/60 pt-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-[var(--text)]">
                        {action === 'buy' ? 'You pay' : 'You receive'}
                      </span>
                      <span className="text-[18px] font-extrabold leading-none tabular-nums tracking-tight text-[var(--text)]">
                        {formatMoney(singleQuote.totalCost, locale)}
                      </span>
                    </div>
                    {action === 'buy' && (
                      <>
                        <div className="flex items-center justify-between">
                          <span className="text-[var(--muted)]">You get if right</span>
                          <span className="font-bold tabular-nums text-[var(--primary)]">
                            {formatMoney(singleQuote.maxPayout, locale)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-[var(--muted)]">Profit if right</span>
                          <span className="font-semibold tabular-nums text-[var(--primary)]">
                            +{formatMoney(Math.max(0, singleQuote.maxPayout - singleQuote.totalCost), locale)}
                          </span>
                        </div>
                      </>
                    )}
                    <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                      <span>Price per contract</span>
                      <span className="tabular-nums">
                        {orderMode === 'limit'
                          ? limitPrice > 0
                            ? `${limitPrice} RWF`
                            : '—'
                          : singleQuote.contracts > 0 && singleQuote.unitPrice > 0
                            ? `${singleQuote.unitPrice} RWF`
                            : activeExecPrice !== null
                              ? `${activeExecPrice} RWF`
                              : '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                      <span>Fee ({formatNumber(singleQuote.contracts, locale)} contracts)</span>
                      <span className="tabular-nums">{formatMoney(singleQuote.fee, locale)}</span>
                    </div>
                  </div>
                </div>

                {!sampleDataOnly && !isBackendLiveMarket && (
                  <div className="rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2 text-[11px] font-semibold text-[var(--muted)]">
                    Preview contract — no live backend market linked; trading is disabled.
                  </div>
                )}

                {marketNotOpen && (
                  <div className="rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2 text-[11px] font-semibold text-[var(--muted)]">
                    {marketClosedMessage}
                  </div>
                )}

                {/* Inline Validation or Backend Error */}
                {(validationError || backendError) && (
                  <AlertBanner tone="error">{backendError ?? validationError}</AlertBanner>
                )}

                {/* Full-width Kalshi-style Pill CTA */}
                <button
                  type="button"
                  disabled={comboMode ? !canSubmitCombo || submitting : !canSubmitSingle || submitting}
                  onClick={comboMode ? () => void executeComboOrder() : handlePrimarySingleClick}
                  className={`flex h-11 w-full items-center justify-center gap-1.5 rounded-full text-sm font-extrabold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                    comboMode || action === 'buy'
                      ? 'bg-[#006B47] text-white hover:bg-[#008256]'
                      : 'bg-[#D92D20] text-white hover:bg-[#B42318]'
                  }`}
                >
                  {sampleDataOnly ? (
                    <span>{sampleDataLabel} — trading disabled</span>
                  ) : comboMode ? (
                    submitting ? (
                      <span>Submitting...</span>
                    ) : comboLegs.length < 2 ? (
                      <span>Add at least 2 legs for combo</span>
                    ) : !canSubmitCombo ? (
                      <span>Unavailable — legs need live markets</span>
                    ) : (
                      <span>Submit {comboLegs.length}-leg Combo</span>
                    )
                  ) : !isBackendLiveMarket ? (
                    <span>Unavailable — no live market</span>
                  ) : marketNotOpen ? (
                    <span>
                      {normalizedStatus === 'paused' ? 'Trading paused' : 'Market closed'}
                    </span>
                  ) : submitting ? (
                    <span>Submitting...</span>
                  ) : submitted ? (
                    <>
                      <Check className="h-4 w-4" />
                      <span>Order submitted</span>
                    </>
                  ) : oneClickEnabled ? (
                    <span>
                      Submit {actionWord} {sideWord}
                    </span>
                  ) : (
                    <span>Review {actionWord}</span>
                  )}
                </button>
              </>
            )}
            </>
            )}
          </div>
      </div>
    </div>
  );
};
