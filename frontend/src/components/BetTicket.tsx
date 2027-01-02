import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, Info, X } from 'lucide-react';
import {
  getAvailableCash,
  getPosition,
  otherSide,
  PAYOUT,
  placeOrder,
  quoteBuy,
  quoteCashout,
} from '../engine';
import { getMarketPrices } from '../utils/marketPricing';
import { formatMoney, formatNumber, translate, type Locale } from '../i18n';
import type {
  BuyQuote,
  CashoutQuote,
  ExchangeState,
  Market,
  OrderResult,
  Side,
} from '../types';
import { useOptionalBackendBridge } from '../api/ExchangeServicesContext';
import { CategoryIcon } from './CategoryIcon';
import { AlertBanner, buildOrderResultConfig, useOptionalFeedback } from './feedback';
import { SportsLogo } from './sports/SportsLogo';
import { resolveEventForMarket } from '../utils/eventGrouping';
import { getTicketOutcomeLogo } from '../utils/entityLogos';
import { resolveMarketTicketHeader, TicketHeader } from './TicketHeader';
import {
  formatMarketStateNotice,
  formatTicketSummarySentence,
  getOutcomeLabel,
  getWinCondition,
} from '../utils/marketWording';
import { TicketSummaryBox } from './TicketSummaryBox';

type OrderMode = 'rwf' | 'contracts' | 'limit';
type ExpirationTif = 'gtc' | 'ioc' | 'fok';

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

interface BetTicketProps {
  state: ExchangeState;
  market: Market;
  locale: Locale;
  initialSide?: Side;
  initialMode?: 'buy' | 'cashout';
  initialOrderMode?: OrderMode;
  prefillLimit?: { price: number; side: Side; seq: number } | null;
  onTrade: (result: OrderResult, side: Side, isCashout?: boolean) => void;
  onClose?: () => void;
  isSheet?: boolean;
}

function formatMult(ask: number): string {
  if (ask <= 0) return '—';
  const m = PAYOUT / ask;
  return `${m >= 10 ? m.toFixed(1) : m.toFixed(2)}x`;
}

export const BetTicket: React.FC<BetTicketProps> = ({
  state,
  market,
  locale,
  initialSide = 'yes',
  initialMode = 'buy',
  initialOrderMode = 'rwf',
  prefillLimit,
  onTrade,
  onClose,
  isSheet = false,
}) => {
  const uid = useId();
  const amountInputId = `${uid}-amount`;
  const contractsInputId = `${uid}-contracts`;
  const limitPriceInputId = `${uid}-limit-price`;
  const expirationSelectId = `${uid}-expiration`;

  const [side, setSide] = useState<Side>(initialSide);
  const [action, setAction] = useState<'buy' | 'sell'>(
    initialMode === 'cashout' ? 'sell' : 'buy'
  );
  const initialSideHasAsk = getMarketPrices(state, market, initialSide).sideAsk !== null;
  const [orderMode, setOrderMode] = useState<OrderMode>(
    initialOrderMode === 'limit' || (initialMode !== 'cashout' && !initialSideHasAsk)
      ? 'limit'
      : initialOrderMode
  );
  const [showAdvanced, setShowAdvanced] = useState(
    initialOrderMode === 'limit' || (initialMode !== 'cashout' && !initialSideHasAsk)
  );
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [oneClickEnabled, setOneClickEnabled] = useState<boolean>(readInitialOneClick);

  const [amountStr, setAmountStr] = useState('5000');
  const [contractsStr, setContractsStr] = useState('25');
  const [limitPriceStr, setLimitPriceStr] = useState(() => {
    const initAsk = getMarketPrices(state, market, initialSide).sideAsk;
    return initAsk !== null ? String(initAsk) : '';
  });
  const [expiration, setExpiration] = useState<ExpirationTif>('gtc');
  const [expirationMenuOpen, setExpirationMenuOpen] = useState(false);
  const [postOnly, setPostOnly] = useState(false);

  const [reviewing, setReviewing] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [buyQuoteError, setBuyQuoteError] = useState<string | null>(null);
  const [cashoutQuoteError, setCashoutQuoteError] = useState<string | null>(null);
  const [backendBuyQuote, setBackendBuyQuote] = useState<BuyQuote | null>(null);
  const [backendCashoutQuote, setBackendCashoutQuote] = useState<CashoutQuote | null>(null);
  const [buyQuoteLoading, setBuyQuoteLoading] = useState(false);
  const [cashoutQuoteLoading, setCashoutQuoteLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [openTooltip, setOpenTooltip] = useState<'play' | 'odds' | 'limit' | 'cost' | null>(null);

  const submitLockRef = useRef(false);
  const modeMenuRef = useRef<HTMLDivElement>(null);
  const expirationMenuRef = useRef<HTMLDivElement>(null);
  const amountInputRef = useRef<HTMLInputElement>(null);
  const contractsInputRef = useRef<HTMLInputElement>(null);
  const limitPriceInputRef = useRef<HTMLInputElement>(null);

  const bridge = useOptionalBackendBridge();
  const feedback = useOptionalFeedback();
  const isBackendMode = bridge?.services.core.kind === 'backend';

  const pos = getPosition(state, market.id);
  const heldYes = pos.yes;
  const heldNo = pos.no;
  const heldForSide = side === 'yes' ? heldYes : heldNo;
  const heldCostTotal: number | null =
    side === 'yes'
      ? (pos.yesCostInclFee ?? pos.yesCostTotal ?? null)
      : (pos.noCostInclFee ?? pos.noCostTotal ?? null);
  const canCashout = heldYes > 0 || heldNo > 0;
  const noPositionToSell = action === 'sell' && heldForSide <= 0;

  const marketPrices = getMarketPrices(state, market, side);
  const yesAsk = marketPrices.bestYesAsk;
  const noAsk = marketPrices.bestNoAsk;
  const yesBid = marketPrices.bestYesBid;
  const noBid = marketPrices.bestNoBid;
  const activeBid = marketPrices.sideBid;
  const activeAsk = marketPrices.sideAsk;
  const displayBid = activeBid !== null ? activeBid : null;
  const activeSpread =
    activeBid !== null && activeAsk !== null ? Math.max(0, activeAsk - activeBid) : null;
  const availableCash = getAvailableCash(state);
  const [multiLevelConfirmed, setMultiLevelConfirmed] = useState(false);

  useEffect(() => {
    setSide(initialSide);
    const nextPrices = getMarketPrices(state, market, initialSide);
    if (nextPrices.sideAsk === null && action === 'buy') {
      setOrderMode('limit');
      setShowAdvanced(true);
    }
    setLimitPriceStr(nextPrices.sideAsk !== null ? String(nextPrices.sideAsk) : '');
    setErrorKey(null);
    setReviewing(false);
    setMultiLevelConfirmed(false);
  }, [market.id, initialSide]);

  useEffect(() => {
    if (!prefillLimit) return;
    setAction('buy');
    setShowAdvanced(true);
    setOrderMode('limit');
    setSide(prefillLimit.side);
    setLimitPriceStr(String(Math.max(1, Math.min(99, prefillLimit.price))));
    setErrorKey(null);
    setReviewing(false);
    setMultiLevelConfirmed(false);
  }, [prefillLimit]);

  useEffect(() => {
    if (initialMode === 'cashout' && canCashout) {
      setAction('sell');
      const preferredSide: Side = heldYes > 0 ? 'yes' : 'no';
      setSide(preferredSide);
      setContractsStr(String(preferredSide === 'yes' ? heldYes : heldNo));
    }
  }, [initialMode, canCashout, heldYes, heldNo]);

  useEffect(() => {
    setReviewing(false);
    setBackendError(null);
    setErrorKey(null);
    setExpirationMenuOpen(false);
    setMultiLevelConfirmed(false);
  }, [action, orderMode, side]);

  useEffect(() => {
    if (action === 'sell' && heldForSide > 0) {
      setContractsStr(String(heldForSide));
    }
  }, [action, side, heldForSide]);

  // Persist 1-Click preference (shared with NBA ticket!)
  useEffect(() => {
    try {
      window.localStorage.setItem(ONE_CLICK_STORAGE_KEY, oneClickEnabled ? '1' : '0');
    } catch {
      // ignore storage errors
    }
  }, [oneClickEnabled]);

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

  const parsedAmount = Math.max(0, Math.floor(Number(amountStr.replace(/[^0-9]/g, '')) || 0));
  const enteredContracts = Math.max(0, Math.floor(Number(contractsStr.replace(/[^0-9]/g, '')) || 0));
  const parsedLimitRaw = Number(limitPriceStr.replace(/[^0-9]/g, ''));
  const limitPrice =
    limitPriceStr === '' ? 0 : Math.max(1, Math.min(99, Math.floor(parsedLimitRaw || 0)));
  const invalidLimitPrice = orderMode === 'limit' && (limitPrice < 1 || limitPrice > 99);

  // Quote instant buy across the book so multi-level fills can be detected and confirmed explicitly
  const maxBuyPrice = activeAsk ?? PAYOUT - 1;
  const localBuyQuote = useMemo(
    () =>
      activeAsk === null
        ? {
            contracts: 0,
            averagePrice: null,
            maxPrice: PAYOUT - 1,
            estimatedCost: 0,
            maxCost: 0,
            fee: 0,
            payout: 0,
            profit: 0,
          }
        : quoteBuy(state, market.id, side, parsedAmount),
    [state, market.id, side, parsedAmount, activeAsk]
  );
  const buyQuote = isBackendMode
    ? backendBuyQuote ?? {
        ...localBuyQuote,
        contracts: 0,
        averagePrice: null,
        estimatedCost: 0,
        maxCost: 0,
        fee: 0,
        payout: 0,
        profit: 0,
      }
    : localBuyQuote;

  const sellTargetQty =
    orderMode === 'rwf'
      ? activeBid !== null && activeBid > 0
        ? Math.min(heldForSide, Math.max(0, Math.floor(parsedAmount / activeBid)))
        : 0
      : Math.min(enteredContracts, heldForSide);

  const localCashoutQuote = useMemo(
    () => quoteCashout(state, market.id, side, sellTargetQty),
    [state, market.id, side, sellTargetQty]
  );
  const cashoutQuote = isBackendMode
    ? backendCashoutQuote ?? {
        ...localCashoutQuote,
        contracts: 0,
        averagePrice: null,
        fee: 0,
        receive: 0,
        unfilled: sellTargetQty,
      }
    : localCashoutQuote;

  const sideLabel = (s: Side) => getOutcomeLabel(market, s, locale);
  const sideWord = sideLabel(side);
  const actionWord = action === 'buy' ? 'Buy' : 'Sell';
  const marketClosedState =
    market.status === 'settled' || market.status === 'determined'
      ? 'settled'
      : market.status === 'voided'
        ? 'voided'
        : market.status === 'closed' || market.status === 'disputed'
          ? 'closed'
          : market.bookState === 'empty'
            ? 'empty'
            : market.bookState === 'one_sided'
              ? 'one_sided'
              : null;
  const availableOneSidedSide: Side | undefined =
    market.bookState === 'one_sided'
      ? market.askYes != null
        ? 'yes'
        : market.askNo != null
          ? 'no'
          : undefined
      : undefined;
  const marketStateNotice = marketClosedState
    ? formatMarketStateNotice(marketClosedState, locale, availableOneSidedSide, market)
    : null;

  const clearErrors = () => {
    setErrorKey(null);
    setBackendError(null);
    setBuyQuoteError(null);
    setCashoutQuoteError(null);
  };

  useEffect(() => {
    let active = true;
    if (
      !isBackendMode ||
      !bridge ||
      !state.user.signedIn ||
      action !== 'buy' ||
      orderMode !== 'rwf' ||
      parsedAmount < 100
    ) {
      setBackendBuyQuote(null);
      setBuyQuoteLoading(false);
      setBuyQuoteError(null);
      return;
    }

    setBackendBuyQuote(null);
    setBuyQuoteLoading(true);
    setBuyQuoteError(null);
    void (async () => {
      try {
        const res = await bridge.services.core.quoteBuy({
          marketId: market.id,
          side,
          amount: parsedAmount,
          maxPrice: PAYOUT - 1,
        });
        if (!active) return;
        if (!res.ok || !res.data) {
          setBuyQuoteError(res.error ?? 'Unable to load order quote');
          return;
        }
        setBackendBuyQuote(res.data);
      } catch (error) {
        if (active) {
          setBuyQuoteError(error instanceof Error ? error.message : String(error));
        }
      } finally {
        if (active) setBuyQuoteLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [
    bridge,
    isBackendMode,
    state.user.signedIn,
    action,
    orderMode,
    market.id,
    side,
    parsedAmount,
    maxBuyPrice,
  ]);

  useEffect(() => {
    let active = true;
    if (
      !isBackendMode ||
      !bridge ||
      !state.user.signedIn ||
      action !== 'sell' ||
      orderMode === 'limit' ||
      sellTargetQty < 1
    ) {
      setBackendCashoutQuote(null);
      setCashoutQuoteLoading(false);
      setCashoutQuoteError(null);
      return;
    }

    setBackendCashoutQuote(null);
    setCashoutQuoteLoading(true);
    setCashoutQuoteError(null);
    void (async () => {
      try {
        const res = await bridge.services.core.quoteCashout({
          marketId: market.id,
          side,
          qty: sellTargetQty,
        });
        if (!active) return;
        if (!res.ok || !res.data) {
          setCashoutQuoteError(res.error ?? 'Unable to load cash-out quote');
          return;
        }
        setBackendCashoutQuote(res.data);
      } catch (error) {
        if (active) {
          setCashoutQuoteError(error instanceof Error ? error.message : String(error));
        }
      } finally {
        if (active) setCashoutQuoteLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [bridge, isBackendMode, state.user.signedIn, action, orderMode, market.id, side, sellTargetQty]);

  // Unified summary quote object for Review & summary rows
  const summaryQuote = useMemo(() => {
    if (action === 'buy') {
      if (orderMode === 'rwf') {
        return {
          contracts: buyQuote.contracts,
          unitPrice: Math.round(buyQuote.averagePrice ?? activeAsk ?? 0),
          fee: buyQuote.fee,
          totalCost: buyQuote.estimatedCost,
          maxPayout: buyQuote.payout,
          profit: buyQuote.profit,
        };
      }
      const refPrice = orderMode === 'limit' ? limitPrice : (activeAsk ?? 0);
      if (orderMode !== 'limit' && refPrice <= 0) {
        return {
          contracts: 0,
          unitPrice: 0,
          fee: 0,
          totalCost: 0,
          maxPayout: 0,
          profit: 0,
        };
      }
      const fee = enteredContracts * state.feePerContract;
      const totalCost = enteredContracts * (refPrice + state.feePerContract);
      const maxPayout = enteredContracts * PAYOUT;
      return {
        contracts: enteredContracts,
        unitPrice: refPrice,
        fee,
        totalCost,
        maxPayout,
        profit: Math.max(0, maxPayout - totalCost),
      };
    }

    if (orderMode === 'limit') {
      const fee = sellTargetQty * state.feePerContract;
      const proceeds = Math.max(0, sellTargetQty * (limitPrice - state.feePerContract));
      return {
        contracts: sellTargetQty,
        unitPrice: limitPrice,
        fee,
        totalCost: proceeds,
        maxPayout: proceeds,
        profit: proceeds,
      };
    }
    return {
      contracts: cashoutQuote.contracts,
      unitPrice: Math.round(cashoutQuote.averagePrice ?? activeBid ?? 0),
      fee: cashoutQuote.fee,
      totalCost: cashoutQuote.receive,
      maxPayout: cashoutQuote.receive,
      profit: cashoutQuote.receive,
    };
  }, [
    action,
    orderMode,
    buyQuote,
    cashoutQuote,
    enteredContracts,
    limitPrice,
    activeAsk,
    activeBid,
    sellTargetQty,
    state.feePerContract,
  ]);

  const noOfferToBuy =
    action === 'buy' && orderMode !== 'limit' && activeAsk === null;
  const multiLevelSweep =
    action === 'buy' &&
    orderMode === 'rwf' &&
    activeAsk !== null &&
    buyQuote.contracts > 0 &&
    buyQuote.averagePrice !== null &&
    Math.round(buyQuote.averagePrice) > activeAsk;
  const oppositeSideWord = sideLabel(otherSide(side));
  const closedCostBasis =
    action === 'sell' && heldForSide > 0 && heldCostTotal !== null && heldCostTotal > 0 && summaryQuote.contracts > 0
      ? Math.round((heldCostTotal / heldForSide) * summaryQuote.contracts)
      : null;
  const sellProfitLoss =
    action === 'sell' && closedCostBasis !== null
      ? summaryQuote.totalCost - closedCostBasis
      : null;

  const insufficientBalance = action === 'buy' && summaryQuote.totalCost > availableCash;
  const exceedsHolding =
    action === 'sell' && orderMode !== 'rwf' && enteredContracts > heldForSide && heldForSide > 0;

  const validationError = useMemo(() => {
    if (invalidLimitPrice) {
      return 'Enter a limit price between 1 RWF and 99 RWF.';
    }
    if (noPositionToSell) return null;
    if (exceedsHolding) {
      return `You hold ${formatNumber(heldForSide, locale)} ${sideWord} contract${heldForSide === 1 ? '' : 's'}. Lower your order size.`;
    }
    if (insufficientBalance && summaryQuote.contracts > 0) {
      return `Insufficient available balance (${formatMoney(availableCash, locale)}).`;
    }
    return null;
  }, [
    invalidLimitPrice,
    noPositionToSell,
    exceedsHolding,
    heldForSide,
    sideWord,
    insufficientBalance,
    summaryQuote.contracts,
    availableCash,
    locale,
  ]);

  const canSubmit = useMemo(() => {
    if (
      state.user.onBreak ||
      submitting ||
      invalidLimitPrice ||
      noPositionToSell ||
      noOfferToBuy ||
      exceedsHolding
    ) {
      return false;
    }
    if (action === 'buy') {
      if (orderMode === 'rwf') {
        return (
          buyQuote.contracts > 0 &&
          !insufficientBalance &&
          (!isBackendMode || (Boolean(backendBuyQuote) && !buyQuoteLoading))
        );
      }
      return enteredContracts > 0 && !insufficientBalance;
    }
    if (orderMode === 'limit') {
      return sellTargetQty > 0;
    }
    return (
      cashoutQuote.contracts > 0 &&
      (!isBackendMode || (Boolean(backendCashoutQuote) && !cashoutQuoteLoading))
    );
  }, [
    state.user.onBreak,
    submitting,
    invalidLimitPrice,
    noPositionToSell,
    noOfferToBuy,
    exceedsHolding,
    action,
    orderMode,
    buyQuote.contracts,
    insufficientBalance,
    isBackendMode,
    backendBuyQuote,
    buyQuoteLoading,
    enteredContracts,
    sellTargetQty,
    cashoutQuote.contracts,
    backendCashoutQuote,
    cashoutQuoteLoading,
  ]);

  const executeOrder = async () => {
    clearErrors();
    if (!canSubmit || submitLockRef.current) return;
    if (state.user.onBreak) {
      setErrorKey('trade.pausedAccount');
      return;
    }

    submitLockRef.current = true;
    setSubmitting(true);
    try {
      if (action === 'buy') {
        if (orderMode === 'rwf') {
          if (isBackendMode && bridge) {
            const res = await bridge.services.core.quickBet({
              marketId: market.id,
              side,
              amount: parsedAmount,
              maxPrice: buyQuote.maxPrice,
            });
            if (!res.ok) {
              const errMsg = res.error ?? 'Order rejected by backend';
              setBackendError(errMsg);
              feedback?.showResult(
                buildOrderResultConfig({
                  locale,
                  action: 'buy',
                  outcomeLabel: sideWord,
              sideLabel: side === 'yes' ? translate(locale, 'answer.yes') : translate(locale, 'answer.no'),
                  ok: false,
                  errorMessage: errMsg,
                })
              );
              return;
            }
            await Promise.all([bridge.refreshAccount(), bridge.refreshMarkets()]);
            window.dispatchEvent(
              new CustomEvent('esekoko:order-updated', { detail: { marketId: market.id } })
            );
            const resultConfig = buildOrderResultConfig({
              locale,
              action: 'buy',
              outcomeLabel: sideWord,
              sideLabel: side === 'yes' ? translate(locale, 'answer.yes') : translate(locale, 'answer.no'),
              ok: true,
              filled: res.data?.filled ?? 0,
              resting: res.data?.resting ?? 0,
              cancelled: res.data?.cancelled ?? 0,
              requestedQty: buyQuote.contracts,
              totalSpent: res.data?.totalSpent ?? parsedAmount,
              totalFees: res.data?.totalFees ?? 0,
              referenceId: res.data?.orderId,
            });
            if (feedback) {
              feedback.showResult(resultConfig);
            } else {
              bridge.notify(resultConfig.title);
            }
            setSubmitted(true);
            setReviewing(false);
            window.setTimeout(() => setSubmitted(false), 1800);
            if (onClose) onClose();
            return;
          }
          const res = placeOrder(state, market.id, side, buyQuote.maxPrice, buyQuote.contracts, 'ioc');
          if (!res.ok) {
            const errKey = res.error ?? 'state.error';
            setErrorKey(errKey);
            feedback?.showResult(
              buildOrderResultConfig({
                locale,
                action: 'buy',
                outcomeLabel: sideWord,
              sideLabel: side === 'yes' ? translate(locale, 'answer.yes') : translate(locale, 'answer.no'),
                ok: false,
                errorMessage: translate(locale, errKey as never),
              })
            );
            return;
          }
          setSubmitted(true);
          setReviewing(false);
          window.setTimeout(() => setSubmitted(false), 1800);
          onTrade(res, side, false);
          if (onClose) onClose();
          return;
        }

        const targetPrice = orderMode === 'limit' ? limitPrice : (activeAsk ?? limitPrice);
        const effectiveTif: ExpirationTif = orderMode === 'limit' ? expiration : 'ioc';
        const effectivePostOnly = orderMode === 'limit' && expiration === 'gtc' ? postOnly : false;
        if (isBackendMode && bridge) {
          const res = await bridge.services.core.placeOrder({
            marketId: market.id,
            side,
            price: targetPrice,
            qty: enteredContracts,
            tif: effectiveTif,
            postOnly: effectivePostOnly,
          });
          if (!res.ok) {
            const errMsg = res.error ?? 'Order rejected by backend';
            setBackendError(errMsg);
            feedback?.showResult(
              buildOrderResultConfig({
                locale,
                action: 'buy',
                outcomeLabel: sideWord,
              sideLabel: side === 'yes' ? translate(locale, 'answer.yes') : translate(locale, 'answer.no'),
                ok: false,
                isLimit: orderMode === 'limit',
                errorMessage: errMsg,
              })
            );
            return;
          }
          await Promise.all([bridge.refreshAccount(), bridge.refreshMarkets()]);
          window.dispatchEvent(
            new CustomEvent('esekoko:order-updated', { detail: { marketId: market.id } })
          );
          const resultConfig = buildOrderResultConfig({
            locale,
            action: 'buy',
            outcomeLabel: sideWord,
              sideLabel: side === 'yes' ? translate(locale, 'answer.yes') : translate(locale, 'answer.no'),
            ok: true,
            isLimit: orderMode === 'limit',
            limitPrice: orderMode === 'limit' ? targetPrice : undefined,
            filled: res.data?.filled ?? 0,
            resting: res.data?.resting ?? 0,
            cancelled: res.data?.cancelled ?? 0,
            requestedQty: enteredContracts,
            totalSpent: res.data?.totalSpent ?? 0,
            totalFees: res.data?.totalFees ?? 0,
            referenceId: res.data?.orderId,
          });
          if (feedback) {
            feedback.showResult(resultConfig);
          } else {
            bridge.notify(resultConfig.title);
          }
          setSubmitted(true);
          setReviewing(false);
          window.setTimeout(() => setSubmitted(false), 1800);
          if (onClose) onClose();
          return;
        }
        const res = placeOrder(
          state,
          market.id,
          side,
          targetPrice,
          enteredContracts,
          effectiveTif === 'fok' ? 'ioc' : effectiveTif
        );
        if (!res.ok) {
          const errKey = res.error ?? 'state.error';
          setErrorKey(errKey);
          feedback?.showResult(
            buildOrderResultConfig({
              locale,
              action: 'buy',
              outcomeLabel: sideWord,
              sideLabel: side === 'yes' ? translate(locale, 'answer.yes') : translate(locale, 'answer.no'),
              ok: false,
              isLimit: orderMode === 'limit',
              errorMessage: translate(locale, errKey as never),
            })
          );
          return;
        }
        setSubmitted(true);
        setReviewing(false);
        window.setTimeout(() => setSubmitted(false), 1800);
        onTrade(res, side, false);
        if (onClose) onClose();
        return;
      }

      // SELL
      if (orderMode === 'limit') {
        const contraSide = otherSide(side);
        const contraPrice = Math.max(1, Math.min(99, PAYOUT - limitPrice));
        if (isBackendMode && bridge) {
          const res = await bridge.services.core.placeOrder({
            marketId: market.id,
            side: contraSide,
            price: contraPrice,
            qty: sellTargetQty,
            tif: expiration,
            postOnly: expiration === 'gtc' ? postOnly : false,
          });
          if (!res.ok) {
            const errMsg = res.error ?? 'Limit sell rejected';
            setBackendError(errMsg);
            feedback?.showResult(
              buildOrderResultConfig({
                locale,
                action: 'sell',
                outcomeLabel: sideWord,
              sideLabel: side === 'yes' ? translate(locale, 'answer.yes') : translate(locale, 'answer.no'),
                ok: false,
                isLimit: true,
                errorMessage: errMsg,
              })
            );
            return;
          }
          await Promise.all([bridge.refreshAccount(), bridge.refreshMarkets()]);
          window.dispatchEvent(
            new CustomEvent('esekoko:order-updated', { detail: { marketId: market.id } })
          );
          const resultConfig = buildOrderResultConfig({
            locale,
            action: 'sell',
            outcomeLabel: sideWord,
              sideLabel: side === 'yes' ? translate(locale, 'answer.yes') : translate(locale, 'answer.no'),
            ok: true,
            isLimit: true,
            limitPrice,
            filled: res.data?.filled ?? 0,
            resting: res.data?.resting ?? 0,
            cancelled: res.data?.cancelled ?? 0,
            requestedQty: sellTargetQty,
            netReceived: res.data
              ? Math.max(0, res.data.nettedAmount - res.data.totalSpent - res.data.totalFees)
              : undefined,
            totalFees: res.data?.totalFees ?? 0,
            referenceId: res.data?.orderId,
          });
          if (feedback) {
            feedback.showResult(resultConfig);
          } else {
            bridge.notify(resultConfig.title);
          }
          setSubmitted(true);
          setReviewing(false);
          window.setTimeout(() => setSubmitted(false), 1800);
          if (onClose) onClose();
          return;
        }
        const res = placeOrder(state, market.id, contraSide, contraPrice, sellTargetQty, 'gtc');
        if (!res.ok) {
          const errKey = res.error ?? 'state.error';
          setErrorKey(errKey);
          feedback?.showResult(
            buildOrderResultConfig({
              locale,
              action: 'sell',
              outcomeLabel: sideWord,
              sideLabel: side === 'yes' ? translate(locale, 'answer.yes') : translate(locale, 'answer.no'),
              ok: false,
              isLimit: true,
              errorMessage: translate(locale, errKey as never),
            })
          );
          return;
        }
        setSubmitted(true);
        setReviewing(false);
        window.setTimeout(() => setSubmitted(false), 1800);
        if (feedback) {
          feedback.showResult(
            buildOrderResultConfig({
              locale,
              action: 'sell',
              outcomeLabel: sideWord,
              sideLabel: side === 'yes' ? translate(locale, 'answer.yes') : translate(locale, 'answer.no'),
              ok: true,
              isLimit: true,
              limitPrice,
              filled: res.filled,
              resting: res.resting,
              cancelled: res.cancelled,
              requestedQty: sellTargetQty,
              netReceived: Math.max(0, res.nettedAmount - res.totalSpent - res.totalFees),
              totalFees: res.totalFees,
              availableBalance: getAvailableCash(res.state),
              referenceId: res.orderId,
            })
          );
        } else {
          onTrade(res, side, true);
        }
        if (onClose) onClose();
        return;
      }

      if (isBackendMode && bridge) {
        const res = await bridge.services.core.cashout({
          marketId: market.id,
          side,
          qty: sellTargetQty,
        });
        if (!res.ok) {
          const errMsg = res.error ?? 'Cash-out rejected by backend';
          setBackendError(errMsg);
          feedback?.showResult(
            buildOrderResultConfig({
              locale,
              action: 'sell',
              outcomeLabel: sideWord,
              sideLabel: side === 'yes' ? translate(locale, 'answer.yes') : translate(locale, 'answer.no'),
              ok: false,
              errorMessage: errMsg,
            })
          );
          return;
        }
        await Promise.all([bridge.refreshAccount(), bridge.refreshMarkets()]);
        window.dispatchEvent(
          new CustomEvent('esekoko:order-updated', { detail: { marketId: market.id } })
        );
        const qtyFilled = res.data?.filled ?? cashoutQuote.contracts;
        const netReceived = res.data
          ? Math.max(0, res.data.nettedAmount - res.data.totalSpent - res.data.totalFees)
          : cashoutQuote.receive;
        const resultConfig = buildOrderResultConfig({
          locale,
          action: 'sell',
          outcomeLabel: sideWord,
              sideLabel: side === 'yes' ? translate(locale, 'answer.yes') : translate(locale, 'answer.no'),
          ok: true,
          filled: qtyFilled,
          requestedQty: sellTargetQty,
          netReceived,
          totalFees: res.data?.totalFees ?? 0,
          referenceId: res.data?.orderId,
        });
        if (feedback) {
          feedback.showResult(resultConfig);
        } else {
          bridge.notify(resultConfig.title);
        }
        setSubmitted(true);
        setReviewing(false);
        window.setTimeout(() => setSubmitted(false), 1800);
        if (onClose) onClose();
        return;
      }
      const res = placeOrder(state, market.id, otherSide(side), 99, cashoutQuote.contracts, 'ioc');
      if (!res.ok) {
        const errKey = res.error ?? 'state.error';
        setErrorKey(errKey);
        feedback?.showResult(
          buildOrderResultConfig({
            locale,
            action: 'sell',
            outcomeLabel: sideWord,
              sideLabel: side === 'yes' ? translate(locale, 'answer.yes') : translate(locale, 'answer.no'),
            ok: false,
            errorMessage: translate(locale, errKey as never),
          })
        );
        return;
      }
      setSubmitted(true);
      setReviewing(false);
      window.setTimeout(() => setSubmitted(false), 1800);
      onTrade(res, side, true);
      if (onClose) onClose();
    } finally {
      setSubmitting(false);
      submitLockRef.current = false;
    }
  };

  const handlePrimaryClick = () => {
    if (!canSubmit || submitting) return;
    if (oneClickEnabled || reviewing) {
      void executeOrder();
      return;
    }
    setReviewing(true);
  };

  const selectOrderMode = (nextMode: OrderMode) => {
    if (nextMode === 'contracts' && orderMode === 'rwf' && summaryQuote.contracts > 0) {
      setContractsStr(String(summaryQuote.contracts));
    }
    if (nextMode === 'limit') {
      setShowAdvanced(true);
      if (orderMode === 'rwf' && summaryQuote.contracts > 0) {
        setContractsStr(String(summaryQuote.contracts));
      }
      if (!limitPriceStr || limitPrice < 1 || limitPrice > 99) {
        const fallbackPrice = action === 'buy' ? (activeAsk ?? displayBid) : (displayBid ?? activeAsk);
        setLimitPriceStr(fallbackPrice !== null ? String(fallbackPrice) : '');
      }
    }
    setOrderMode(nextMode);
    setModeMenuOpen(false);
    setReviewing(false);
  };

  const formattedDisplayAmount = parsedAmount > 0 ? formatNumber(parsedAmount, locale) : '0';
  const formattedDisplayContracts =
    enteredContracts > 0 ? formatNumber(enteredContracts, locale) : '0';

  const errorText =
    backendError ??
    buyQuoteError ??
    cashoutQuoteError ??
    validationError ??
    (errorKey ? translate(locale, errorKey as never) : null);

  return (
    <div
      className={`surface-crystal-static relative w-full min-w-0 max-w-full rounded-[14px] ${
        isSheet ? 'rounded-b-none border-b-0 border-x-0 shadow-none' : ''
      }`}
    >
      {isSheet && (
        <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
          <span className="text-xs font-extrabold uppercase tracking-[0.04em] text-[var(--muted)]">
            Order Ticket
          </span>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="flex h-8 w-8 items-center justify-center rounded-[8px] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      )}

      <div className="min-w-0 space-y-3.5 p-3.5 sm:p-4">
        {/* Kalshi-style BUY / SELL underline tabs + Order Mode dropdown */}
        <div className="flex items-center justify-between gap-2 border-b border-[var(--line)] pb-2.5">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => {
                setAction('buy');
                clearErrors();
              }}
              className={`relative -mb-[11px] shrink-0 pb-2.5 text-xs font-extrabold uppercase tracking-[0.05em] transition-colors ${
                action === 'buy'
                  ? 'text-[var(--text)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {translate(locale, 'kalshi.buyTab')}
              {action === 'buy' && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--text)]" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setAction('sell');
                clearErrors();
              }}
              className={`relative -mb-[11px] shrink-0 pb-2.5 text-xs font-extrabold uppercase tracking-[0.05em] transition-colors ${
                action === 'sell'
                  ? 'text-[var(--text)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {translate(locale, 'kalshi.sellTab')}
              {action === 'sell' && (
                <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--text)]" />
              )}
            </button>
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
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-[6px] px-1.5 py-0.5 text-[11px] font-extrabold uppercase tracking-[0.05em] text-[var(--text)] transition-colors hover:bg-[var(--field)]"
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
                className="glass-popover absolute right-0 top-full z-40 mt-2 w-[256px] rounded-[12px] py-1.5"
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

        {/* Kalshi-aligned ticket header: event/context line above outcome logo + headline */}
        {(() => {
          const resolvedEventBundle = resolveEventForMarket(market, state.events, state.markets);
          const ticketHeaderInfo = resolveMarketTicketHeader({
            market,
            event: resolvedEventBundle.event,
            eventMarkets: resolvedEventBundle.eventMarkets,
            locale,
          });
          const ticketLogoMeta = getTicketOutcomeLogo(market, ticketHeaderInfo.outcomeTitle);
          const logoNode = ticketLogoMeta ? (
            <SportsLogo
              src={ticketLogoMeta.src}
              alt={ticketHeaderInfo.outcomeTitle}
              fallbackCode={ticketLogoMeta.code}
              color={ticketLogoMeta.color}
              pad={ticketLogoMeta.pad}
              size="sm"
              rounded={ticketLogoMeta.rounded ?? 'square'}
              className="!h-7 !w-7"
            />
          ) : (
            <CategoryIcon category={market.category} size="sm" />
          );
          return (
            <TicketHeader
              eventTitle={ticketHeaderInfo.eventTitle}
              outcomeTitle={ticketHeaderInfo.outcomeTitle}
              logo={logoNode}
              isBinaryQuestion={ticketHeaderInfo.isBinaryQuestion}
            />
          );
        })()}

        {/* Kalshi segmented pill toggle: simple localized Yes / No + executable price */}
        <div className="flex w-full min-w-0 items-center gap-1 rounded-full bg-[var(--field)] p-0.5">
          <button
            type="button"
            onClick={() => {
              setSide('yes');
              setLimitPriceStr(String((action === 'buy' ? yesAsk : yesBid) ?? market.lastYesPrice ?? 50));
              clearErrors();
            }}
            className={`flex h-8 min-w-0 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-full px-3 text-[11px] font-extrabold uppercase tracking-[0.03em] tabular-nums transition-all ${
              side === 'yes'
                ? 'bg-[#00A870] text-white shadow-sm'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <span>{translate(locale, 'answer.yes')}</span>
            <span>
              {(action === 'buy' ? yesAsk : yesBid) !== null
                ? `${action === 'buy' ? yesAsk : yesBid} RWF`
                : '—'}
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setSide('no');
              setLimitPriceStr(String((action === 'buy' ? noAsk : noBid) ?? 100 - (market.lastYesPrice ?? 50)));
              clearErrors();
            }}
            className={`flex h-8 min-w-0 flex-1 items-center justify-center gap-1 whitespace-nowrap rounded-full px-3 text-[11px] font-extrabold uppercase tracking-[0.03em] tabular-nums transition-all ${
              side === 'no'
                ? 'bg-[#D92D20] text-white shadow-sm'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            <span>{translate(locale, 'answer.no')}</span>
            <span>
              {(action === 'buy' ? noAsk : noBid) !== null
                ? `${action === 'buy' ? noAsk : noBid} RWF`
                : '—'}
            </span>
          </button>
        </div>

        {/* Plain-language market state notice (empty / one-sided / closed / settled / voided) */}
        {marketStateNotice && (
          <div className="min-w-0 rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2 text-[11px] leading-snug text-[var(--muted)]">
            <div className="break-words font-bold text-[var(--text)]">{marketStateNotice.title}</div>
            <div className="mt-0.5 break-words">{marketStateNotice.body}</div>
          </div>
        )}

        {/* Dynamic wrap-safe summary message box (shows authored Control Centre wording when set) */}
        <TicketSummaryBox
          outcomeLabel={sideWord}
          sideWord={translate(locale, side === 'yes' ? 'answer.yes' : 'answer.no')}
          side={side}
          priceText={
            (action === 'buy' ? activeAsk : displayBid) !== null
              ? `${action === 'buy' ? activeAsk : displayBid} RWF`
              : '—'
          }
          message={
            summaryQuote.contracts > 0
              ? formatTicketSummarySentence({
                  market,
                  side,
                  action,
                  payRwf: summaryQuote.totalCost,
                  getRwf: summaryQuote.maxPayout,
                  contracts: summaryQuote.contracts,
                  locale,
                })
              : locale === 'fr'
                ? `Gagne ${getWinCondition(market, side, locale)}.`
                : locale === 'rw'
                  ? `Utsinda ${getWinCondition(market, side, locale)}.`
                  : `Wins ${getWinCondition(market, side, locale)}.`
          }
          locale={locale}
        />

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

        {/* Advanced Panel: Live Bid / Ask / Spread + Market vs Limit order switcher */}
        {showAdvanced && (
          <div className="space-y-2 rounded-[10px] border border-[var(--line)] bg-[var(--field)]/45 p-2.5 text-[11px]">
            <div className="flex items-center justify-between gap-2 tabular-nums">
              <button
                type="button"
                onClick={() => {
                  if (orderMode === 'limit' && displayBid !== null) {
                    setLimitPriceStr(String(displayBid));
                  }
                }}
                className="text-[var(--muted)] transition-colors hover:text-[var(--text)]"
              >
                Bid <strong className="text-[var(--text)]">{displayBid !== null ? `${displayBid} RWF` : '—'}</strong>
              </button>
              <button
                type="button"
                disabled={activeAsk === null}
                onClick={() => {
                  if (orderMode === 'limit' && activeAsk !== null) setLimitPriceStr(String(activeAsk));
                }}
                className="text-[var(--muted)] transition-colors hover:text-[var(--text)] disabled:opacity-50"
              >
                Ask <strong className="text-[var(--text)]">{activeAsk !== null ? `${activeAsk} RWF` : '—'}</strong>
              </button>
              <span className="text-[var(--muted)]">
                Spread <strong className="text-[var(--text)]">{activeSpread !== null ? `${activeSpread} RWF` : '—'}</strong>
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1 rounded-[8px] bg-[var(--surface)] p-0.5 border border-[var(--line)]">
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

        {showAdvanced && orderMode !== 'limit' && (
          <button
            type="button"
            onClick={() => selectOrderMode('limit')}
            className="w-full rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-1.5 text-left text-[11px] font-bold text-[var(--text)] hover:bg-[var(--field)]"
          >
            Set a custom limit price (maker/taker &amp; post-only) →
          </button>
        )}

        {/* Confirmation receipts now open in the centered modal / mobile bottom sheet */}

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
        ) : reviewing ? (
          /* REVIEW BUY / SELL CONFIRMATION PANEL */
          <div className="space-y-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface-subtle)] p-3.5">
            <div className="flex items-center justify-between border-b border-[var(--line)] pb-2">
              <span className="text-xs font-extrabold uppercase tracking-[0.05em] text-[var(--text)]">
                Confirm {actionWord}
              </span>
              <span
                className={`rounded-[6px] px-2 py-0.5 text-[10px] font-extrabold uppercase ${
                  side === 'yes'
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
                  {market.shortLabel ? market.shortLabel[locale] : market.title[locale]}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--muted)]">Quantity</span>
                <span className="font-bold tabular-nums text-[var(--text)]">
                  {formatNumber(summaryQuote.contracts, locale)} contracts @ {summaryQuote.unitPrice} RWF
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
                  {formatMoney(summaryQuote.fee, locale)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-[var(--line)] pt-2.5">
                <span className="text-xs font-bold text-[var(--text)]">
                  {action === 'buy' ? 'Total cost' : 'Net received after fee'}
                </span>
                <span className="text-base font-extrabold tabular-nums text-[var(--text)]">
                  {formatMoney(summaryQuote.totalCost, locale)}
                </span>
              </div>
              {action === 'buy' ? (
                <div className="flex items-center justify-between pt-0.5">
                  <span className="text-[11px] font-medium text-[var(--muted)]">
                    Est. max payout (if outcome wins)
                  </span>
                  <span className="text-xs font-semibold tabular-nums text-[var(--muted)]">
                    {formatMoney(summaryQuote.maxPayout, locale)}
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
              {multiLevelSweep && (
                <label className="flex items-start gap-2 rounded-[8px] border border-[#D97706]/40 bg-[#D97706]/10 p-2.5 text-[11px] text-[var(--text)] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={multiLevelConfirmed}
                    onChange={(e) => setMultiLevelConfirmed(e.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 shrink-0 accent-[var(--primary)]"
                  />
                  <span>
                    Fill walks deeper levels above {activeAsk} RWF: average price{' '}
                    <strong>{summaryQuote.unitPrice} RWF</strong> (max {buyQuote.maxPrice} RWF), total{' '}
                    <strong>{formatMoney(summaryQuote.totalCost, locale)}</strong>. Confirm to proceed.
                  </span>
                </label>
              )}
            </div>

            {errorText && <AlertBanner tone="error">{errorText}</AlertBanner>}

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
                disabled={submitting || !canSubmit || (multiLevelSweep && !multiLevelConfirmed)}
                onClick={() => void executeOrder()}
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
            {/* MODE 1: RWF AMOUNT */}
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
                      onChange={(e) => {
                        setAmountStr(e.target.value.replace(/[^0-9]/g, '').slice(0, 7));
                        clearErrors();
                      }}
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
                        onClick={() => {
                          setAmountStr(String(preset));
                          clearErrors();
                        }}
                        className={`rounded-[6px] px-2 py-0.5 text-[10px] font-bold tabular-nums transition-colors ${
                          parsedAmount === preset
                            ? 'bg-[var(--field)] text-[var(--text)]'
                            : 'text-[var(--muted)] hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
                        }`}
                      >
                        {preset >= 1000 ? `${preset / 1000}k` : preset}
                      </button>
                    ))}
                  </div>
                  <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                    {action === 'sell'
                      ? `Holding: ${formatNumber(heldForSide, locale)}`
                      : `${formatMoney(availableCash, locale)} available`}
                  </span>
                </div>
              </div>
            )}

            {/* MODE 2: CONTRACTS */}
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
                    onChange={(e) => {
                      setContractsStr(e.target.value.replace(/[^0-9]/g, '').slice(0, 6));
                      clearErrors();
                    }}
                    className="w-24 bg-transparent text-right text-lg font-extrabold tabular-nums text-[var(--text)] focus:outline-none"
                  />
                </div>

                <div className="mt-2 flex items-center justify-between gap-2">
                  {action === 'sell' && heldForSide > 0 ? (
                    <div className="flex items-center gap-1">
                      {[0.25, 0.5, 1].map((pct) => {
                        const target = Math.max(1, Math.floor(heldForSide * pct));
                        return (
                          <button
                            key={pct}
                            type="button"
                            onClick={() => {
                              setContractsStr(String(target));
                              clearErrors();
                            }}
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
                          onClick={() => {
                            setContractsStr(String(preset));
                            clearErrors();
                          }}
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
                    {action === 'sell'
                      ? `Holding: ${formatNumber(heldForSide, locale)}`
                      : `${formatMoney(availableCash, locale)} available`}
                  </span>
                </div>
              </div>
            )}

            {/* MODE 3: LIMIT ORDER */}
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
                      onChange={(e) => {
                        setContractsStr(e.target.value.replace(/[^0-9]/g, '').slice(0, 6));
                        clearErrors();
                      }}
                      className="w-24 bg-transparent text-right text-lg font-extrabold tabular-nums text-[var(--text)] focus:outline-none"
                    />
                  </div>
                  <div className="mt-1.5 text-[11px] font-medium tabular-nums text-[var(--muted)]">
                    {action === 'sell'
                      ? `Holding: ${formatNumber(heldForSide, locale)} ${sideWord}`
                      : `Play account · ${formatMoney(availableCash, locale)} available`}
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
                          Target price (1–99 RWF) for {actionWord.toLowerCase()} execution. Orders fill at your limit or better.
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
                          setLimitPriceStr(String(Math.min(99, Number(cleaned))));
                        }}
                        className="w-12 bg-transparent text-right text-lg font-extrabold tabular-nums text-[var(--text)] placeholder:text-sm placeholder:font-semibold placeholder:text-[var(--muted)]/60 focus:outline-none"
                      />
                      <span className="ml-1 text-xs font-extrabold text-[var(--muted)]">RWF</span>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <div ref={expirationMenuRef} className="relative">
                    <button
                      id={expirationSelectId}
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={expirationMenuOpen}
                      onClick={() => {
                        setModeMenuOpen(false);
                        setExpirationMenuOpen((v) => !v);
                      }}
                      className={`flex h-12 w-full items-center justify-between gap-2 rounded-[10px] border bg-transparent px-3.5 text-left transition-colors hover:border-[var(--muted)]/80 ${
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
                      className={`glass-popover absolute left-0 right-0 top-full z-40 mt-1.5 rounded-[12px] py-1.5 ${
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
                      expiration === 'gtc'
                        ? 'cursor-pointer bg-[var(--surface-subtle)]/50 hover:bg-[var(--field)]/60'
                        : 'cursor-not-allowed bg-[var(--surface-subtle)] opacity-55'
                    }`}
                  >
                    <span className="flex items-center gap-2 font-semibold text-[var(--text)]">
                      <input
                        type="checkbox"
                        disabled={expiration !== 'gtc'}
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

            {/* Quote breakdown: profit, price per contract, fee — from the exact executing quote */}
            <div className="space-y-1.5 border-t border-[var(--line)]/60 pt-2.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-bold text-[var(--text)]">
                  {action === 'buy' ? 'You pay' : 'You receive'}
                </span>
                <span className="text-base font-extrabold leading-none tabular-nums text-[var(--text)]">
                  {formatMoney(summaryQuote.totalCost, locale)}
                </span>
              </div>
              {action === 'buy' && (
                <div className="flex items-center justify-between">
                  <span className="text-[var(--muted)]">You get if right</span>
                  <span className="font-bold tabular-nums text-[var(--primary)]">
                    {formatMoney(summaryQuote.maxPayout, locale)}
                  </span>
                </div>
              )}
              {action === 'buy' && (
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[var(--muted)]">Profit if right</span>
                  <span className="font-semibold tabular-nums text-[var(--primary)]">
                    +{formatMoney(summaryQuote.profit, locale)}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                <span>Price per contract</span>
                <span className="tabular-nums">
                  {orderMode === 'limit'
                    ? `${limitPrice} RWF`
                    : summaryQuote.contracts > 0 && summaryQuote.unitPrice > 0
                      ? `${summaryQuote.unitPrice} RWF`
                      : (action === 'buy' ? activeAsk : displayBid) !== null
                        ? `${action === 'buy' ? activeAsk : displayBid} RWF`
                        : '—'}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                <span>Fee ({formatNumber(summaryQuote.contracts, locale)} contracts)</span>
                <span className="tabular-nums">{formatMoney(summaryQuote.fee, locale)}</span>
              </div>
            </div>
            {multiLevelSweep && (
              <div className="rounded-[8px] border border-[#D97706]/40 bg-[#D97706]/10 px-3 py-2 text-[11px] text-[var(--text)]">
                Filling this amount walks deeper book levels above {activeAsk} RWF (est. avg{' '}
                <strong>{summaryQuote.unitPrice} RWF</strong>, total{' '}
                <strong>{formatMoney(summaryQuote.totalCost, locale)}</strong>). Review to confirm.
              </div>
            )}

            {errorText && <AlertBanner tone="error">{errorText}</AlertBanner>}

            {/* Full-width Kalshi-style Pill CTA */}
            <button
              type="button"
              disabled={!canSubmit || submitting || buyQuoteLoading || cashoutQuoteLoading}
              onClick={handlePrimaryClick}
              className={`flex h-11 w-full items-center justify-center gap-1.5 rounded-full text-sm font-extrabold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                action === 'buy'
                  ? 'bg-[#006B47] text-white hover:bg-[#008256]'
                  : 'bg-[#D92D20] text-white hover:bg-[#B42318]'
              }`}
            >
              {submitting || buyQuoteLoading || cashoutQuoteLoading ? (
                <span>{translate(locale, 'state.loading')}</span>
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
      </div>
    </div>
  );
};
