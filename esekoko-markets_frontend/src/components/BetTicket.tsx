import React, { useEffect, useId, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  getAvailableCash,
  getBestAsk,
  getPosition,
  otherSide,
  PAYOUT,
  placeOrder,
  quoteBuy,
  quoteCashout,
} from '../engine';
import { formatMoney, formatNumber, translate, type Locale } from '../i18n';
import type { ExchangeState, Market, OrderResult, Side } from '../types';
import { useOptionalBackendBridge } from '../api/ExchangeServicesContext';
import { CategoryIcon } from './CategoryIcon';

const AMOUNT_CHIPS = [500, 1000, 5000, 10000];

interface BetTicketProps {
  state: ExchangeState;
  market: Market;
  locale: Locale;
  initialSide?: Side;
  initialMode?: 'buy' | 'cashout';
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
  prefillLimit,
  onTrade,
  onClose,
  isSheet = false,
}) => {
  const uid = useId();
  const quickAmountId = `${uid}-quick-amount`;
  const limitPriceId = `${uid}-limit-price`;
  const limitQtyId = `${uid}-limit-qty`;
  const cashoutQtyId = `${uid}-cashout-qty`;
  const [side, setSide] = useState<Side>(initialSide);
  const [action, setAction] = useState<'buy' | 'sell'>(
    initialMode === 'cashout' ? 'sell' : 'buy'
  );
  const [orderType, setOrderType] = useState<'quick' | 'limit'>('quick');
  const [amountStr, setAmountStr] = useState<string>('5000');
  const [limitPrice, setLimitPrice] = useState<number>(getBestAsk(state, market.id, initialSide));
  const [limitQty, setLimitQty] = useState<number>(20);
  const [cashoutQty, setCashoutQty] = useState<number>(1);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [backendError, setBackendError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const bridge = useOptionalBackendBridge();
  const isBackendMode = bridge?.services.core.kind === 'backend';

  const pos = getPosition(state, market.id);
  const heldYes = pos.yes;
  const heldNo = pos.no;
  const heldForSide = side === 'yes' ? heldYes : heldNo;
  const canCashout = heldYes > 0 || heldNo > 0;

  useEffect(() => {
    setSide(initialSide);
    setLimitPrice(getBestAsk(state, market.id, initialSide));
    setErrorKey(null);
  }, [market.id, initialSide]);

  useEffect(() => {
    if (!prefillLimit) return;
    setAction('buy');
    setOrderType('limit');
    setSide(prefillLimit.side);
    setLimitPrice(Math.max(1, Math.min(99, prefillLimit.price)));
    setErrorKey(null);
  }, [prefillLimit]);

  useEffect(() => {
    if (initialMode === 'cashout' && canCashout) {
      setAction('sell');
      const preferredSide: Side = heldYes > 0 ? 'yes' : 'no';
      setSide(preferredSide);
      setCashoutQty(preferredSide === 'yes' ? heldYes : heldNo);
    }
  }, [initialMode, canCashout, heldYes, heldNo]);

  useEffect(() => {
    if (action === 'sell') {
      setCashoutQty(Math.max(1, heldForSide));
    }
  }, [side, heldForSide, action]);

  const yesAsk = getBestAsk(state, market.id, 'yes');
  const noAsk = getBestAsk(state, market.id, 'no');
  const activeAsk = side === 'yes' ? yesAsk : noAsk;
  const availableCash = getAvailableCash(state);
  const parsedAmount = Math.max(0, Math.floor(Number(amountStr.replace(/[^0-9]/g, '')) || 0));

  const buyQuote = useMemo(() => {
    const maxPrice = Math.min(99, getBestAsk(state, market.id, side) + 8);
    return quoteBuy(state, market.id, side, parsedAmount, maxPrice);
  }, [state, market.id, side, parsedAmount]);

  const cashoutQuote = useMemo(
    () => quoteCashout(state, market.id, side, Math.min(cashoutQty, heldForSide)),
    [state, market.id, side, cashoutQty, heldForSide]
  );

  const limitTotalCost = limitQty * (limitPrice + state.feePerContract);
  const limitPayout = limitQty * PAYOUT;
  const sideLabel = (s: Side) =>
    s === 'yes' ? translate(locale, 'answer.yes') : translate(locale, 'answer.no');

  const clearErrors = () => {
    setErrorKey(null);
    setBackendError(null);
  };

  const handleConfirmQuickBuy = async () => {
    clearErrors();
    if (submitting) return;
    if (state.user.onBreak) {
      setErrorKey('trade.pausedAccount');
      return;
    }
    if (buyQuote.contracts <= 0) {
      setErrorKey('trade.noLiquidity');
      return;
    }
    if (buyQuote.estimatedCost > availableCash) {
      setErrorKey('error.balance');
      return;
    }
    if (isBackendMode && bridge) {
      setSubmitting(true);
      const res = await bridge.services.core.quickBet({
        marketId: market.id,
        side,
        amount: parsedAmount,
        maxPrice: buyQuote.maxPrice,
      });
      setSubmitting(false);
      if (!res.ok) {
        setBackendError(res.error ?? 'Order rejected by backend');
        return;
      }
      await Promise.all([bridge.refreshAccount(), bridge.refreshMarkets()]);
      const parts: string[] = [];
      if (res.data && res.data.filled > 0) {
        parts.push(
          translate(locale, 'trade.filledNotice', {
            qty: res.data.filled,
            side: sideLabel(side),
          })
        );
      }
      if (res.data && res.data.resting > 0) {
        parts.push(translate(locale, 'trade.restingNotice', { qty: res.data.resting }));
      }
      bridge.notify(parts.join(' ') || translate(locale, 'trade.confirm'));
      if (onClose) onClose();
      return;
    }
    const res = placeOrder(state, market.id, side, buyQuote.maxPrice, buyQuote.contracts, 'ioc');
    if (!res.ok) {
      setErrorKey(res.error ?? 'state.error');
      return;
    }
    onTrade(res, side, false);
    if (onClose) onClose();
  };

  const handleConfirmLimit = async () => {
    clearErrors();
    if (submitting) return;
    if (state.user.onBreak) {
      setErrorKey('trade.pausedAccount');
      return;
    }
    if (limitTotalCost > availableCash) {
      setErrorKey('error.balance');
      return;
    }
    if (isBackendMode && bridge) {
      setSubmitting(true);
      const res = await bridge.services.core.placeOrder({
        marketId: market.id,
        side,
        price: limitPrice,
        qty: limitQty,
        tif: 'gtc',
      });
      setSubmitting(false);
      if (!res.ok) {
        setBackendError(res.error ?? 'Order rejected by backend');
        return;
      }
      await Promise.all([bridge.refreshAccount(), bridge.refreshMarkets()]);
      const parts: string[] = [];
      if (res.data && res.data.filled > 0) {
        parts.push(
          translate(locale, 'trade.filledNotice', {
            qty: res.data.filled,
            side: sideLabel(side),
          })
        );
      }
      if (res.data && res.data.resting > 0) {
        parts.push(translate(locale, 'trade.restingNotice', { qty: res.data.resting }));
      }
      bridge.notify(parts.join(' ') || translate(locale, 'trade.placeLimit'));
      if (onClose) onClose();
      return;
    }
    const res = placeOrder(state, market.id, side, limitPrice, limitQty, 'gtc');
    if (!res.ok) {
      setErrorKey(res.error ?? 'state.error');
      return;
    }
    onTrade(res, side, false);
    if (onClose) onClose();
  };

  const handleConfirmCashout = async () => {
    clearErrors();
    if (submitting) return;
    if (state.user.onBreak) {
      setErrorKey('trade.pausedAccount');
      return;
    }
    if (cashoutQuote.contracts <= 0) {
      setErrorKey('trade.noLiquidity');
      return;
    }
    if (isBackendMode && bridge) {
      setSubmitting(true);
      const res = await bridge.services.core.cashout({
        marketId: market.id,
        side,
        qty: Math.min(cashoutQty, heldForSide),
      });
      setSubmitting(false);
      if (!res.ok) {
        setBackendError(res.error ?? 'Cash-out rejected by backend');
        return;
      }
      await Promise.all([bridge.refreshAccount(), bridge.refreshMarkets()]);
      const qtyFilled = res.data?.filled ?? cashoutQuote.contracts;
      bridge.notify(
        translate(locale, 'trade.cashOutSuccess', {
          qty: qtyFilled,
          side: sideLabel(side),
          amount: formatMoney(cashoutQuote.receive, locale),
        })
      );
      if (onClose) onClose();
      return;
    }
    const res = placeOrder(state, market.id, otherSide(side), 99, cashoutQuote.contracts, 'ioc');
    if (!res.ok) {
      setErrorKey(res.error ?? 'state.error');
      return;
    }
    onTrade(res, side, true);
    if (onClose) onClose();
  };

  const yesActive = side === 'yes';

  return (
    <div
      className={`${
        isSheet
          ? 'bg-[var(--surface)] px-5 pb-safe pt-2'
          : 'rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5'
      }`}
    >
      {/* Mobile drag handle */}
      {isSheet && (
        <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-[var(--line)]" aria-hidden="true" />
      )}

      {/* Kalshi-style Top Header: BUY / SELL + Order Type Dropdown */}
      <div className="flex items-center justify-between border-b border-[var(--line)] pb-2.5">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => {
              setAction('buy');
              setErrorKey(null);
            }}
            className={`relative pb-2.5 -mb-[11px] text-xs font-extrabold uppercase tracking-[0.04em] transition-colors ${
              action === 'buy'
                ? 'text-[var(--text)]'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {translate(locale, 'kalshi.buyTab')}
            {action === 'buy' && (
              <motion.span
                layoutId={isSheet ? 'sheetActionTab' : 'ticketActionTab'}
                className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--text)]"
              />
            )}
          </button>
          <button
            type="button"
            onClick={() => {
              setAction('sell');
              setErrorKey(null);
            }}
            className={`relative pb-2.5 -mb-[11px] text-xs font-extrabold uppercase tracking-[0.04em] transition-colors ${
              action === 'sell'
                ? 'text-[var(--text)]'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {translate(locale, 'kalshi.sellTab')}
            {action === 'sell' && (
              <motion.span
                layoutId={isSheet ? 'sheetActionTab' : 'ticketActionTab'}
                className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--text)]"
              />
            )}
          </button>
        </div>

        {action === 'buy' && (
          <select
            aria-label="Order type"
            value={orderType}
            onChange={(e) => {
              setOrderType(e.target.value as 'quick' | 'limit');
              setErrorKey(null);
            }}
            className="rounded-[6px] bg-transparent text-xs font-bold text-[var(--text)] focus:outline-none"
          >
            <option value="quick">{translate(locale, 'trade.quickBuy')}</option>
            <option value="limit">{translate(locale, 'trade.limitOrder')}</option>
          </select>
        )}
      </div>

      {/* Market Context Row matching Kalshi ticket */}
      <div className="mt-4 flex items-center gap-3">
        <CategoryIcon category={market.category} size="md" />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[11px] font-medium text-[var(--muted)]">
            {market.source}
          </div>
          <div className="truncate text-sm font-extrabold text-[var(--text)]">
            {market.shortLabel ? market.shortLabel[locale] : market.title[locale]}
          </div>
        </div>
      </div>

      {/* Yes / No segmented toggle (preserving Esekoko blue/berry!) */}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <motion.button
          whileTap={{ scale: 0.98 }}
          type="button"
          onClick={() => {
            setSide('yes');
            setLimitPrice(yesAsk);
            setErrorKey(null);
          }}
          className={`flex h-10 items-center justify-center gap-1.5 rounded-[8px] text-xs font-extrabold tabular-nums transition-colors whitespace-nowrap ${
            yesActive
              ? 'bg-[var(--yes)] text-white dark:text-[#08140F]'
              : 'bg-[var(--yes-bg)] text-[var(--yes)] hover:bg-[var(--yes-bg-hover)]'
          }`}
        >
          <span>{sideLabel('yes')}</span>
          <span>{yesAsk} RWF</span>
        </motion.button>
        <motion.button
          whileTap={{ scale: 0.98 }}
          type="button"
          onClick={() => {
            setSide('no');
            setLimitPrice(noAsk);
            setErrorKey(null);
          }}
          className={`flex h-10 items-center justify-center gap-1.5 rounded-[8px] text-xs font-extrabold tabular-nums transition-colors whitespace-nowrap ${
            !yesActive
              ? 'bg-[var(--no)] text-white dark:text-[#08140F]'
              : 'bg-[var(--no-bg)] text-[var(--no)] hover:bg-[var(--no-bg-hover)]'
          }`}
        >
          <span>{sideLabel('no')}</span>
          <span>{noAsk} RWF</span>
        </motion.button>
      </div>

      {/* BUY → QUICK BUY */}
      {action === 'buy' && orderType === 'quick' && (
        <div className="mt-4 space-y-3.5">
          {/* Sleek Kalshi-style bordered Amount field */}
          <div className="flex h-12 items-center justify-between rounded-[8px] border border-[var(--line)] bg-[var(--field)]/60 px-3.5 focus-within:border-[var(--primary)]">
            <label htmlFor={quickAmountId} className="text-xs font-bold text-[var(--muted)]">
              {translate(locale, 'trade.amount')}
            </label>
            <div className="flex items-center gap-1">
              {locale !== 'fr' && (
                <span className="text-sm font-bold text-[var(--muted)]">RWF</span>
              )}
              <input
                id={quickAmountId}
                type="text"
                inputMode="numeric"
                value={parsedAmount > 0 ? formatNumber(parsedAmount, locale) : ''}
                placeholder="0"
                onChange={(e) => {
                  const digits = e.target.value.replace(/[^0-9]/g, '');
                  setAmountStr(digits.slice(0, 7));
                  setErrorKey(null);
                }}
                className="w-24 bg-transparent text-right text-lg font-extrabold tabular-nums text-[var(--text)] focus:outline-none"
              />
              {locale === 'fr' && (
                <span className="text-sm font-bold text-[var(--muted)]">RWF</span>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between text-[11px] font-medium text-[var(--muted)]">
            <span>{translate(locale, 'wallet.available')}</span>
            <span className="tabular-nums font-bold text-[var(--text)]">
              {formatMoney(availableCash, locale)}
            </span>
          </div>

          {/* Amount chips: 500, 1,000, 5,000, 10,000 */}
          <div className="grid grid-cols-4 gap-1.5">
            {AMOUNT_CHIPS.map((chip) => {
              const selected = parsedAmount === chip;
              return (
                <motion.button
                  key={chip}
                  whileTap={{ scale: 0.96 }}
                  type="button"
                  onClick={() => {
                    setAmountStr(String(chip));
                    setErrorKey(null);
                  }}
                  className={`h-8 rounded-[6px] border text-[11px] font-bold tabular-nums transition-colors whitespace-nowrap ${
                    selected
                      ? 'border-[var(--text)] bg-[var(--text)] text-[var(--bg)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--field)]'
                  }`}
                >
                  {formatNumber(chip, locale)}
                </motion.button>
              );
            })}
          </div>

          {/* Kalshi-style Odds / Payout Breakdown */}
          <div className="space-y-2 border-t border-[var(--line)] pt-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[var(--muted)]">{translate(locale, 'kalshi.odds')}</span>
              <span className="font-bold tabular-nums text-[var(--text)]">
                {activeAsk}% · {formatMult(activeAsk)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--muted)]">{translate(locale, 'trade.contracts')}</span>
              <span className="font-bold tabular-nums text-[var(--text)]">
                {formatNumber(buyQuote.contracts, locale)}
              </span>
            </div>
            {buyQuote.averagePrice !== null && (
              <div className="flex items-center justify-between">
                <span className="text-[var(--muted)]">{translate(locale, 'trade.avgPrice')}</span>
                <span className="font-bold tabular-nums text-[var(--text)]">
                  {formatMoney(Math.round(buyQuote.averagePrice), locale)}
                </span>
              </div>
            )}
            <div className="flex items-center justify-between">
              <span className="text-[var(--muted)]">{translate(locale, 'trade.fee')}</span>
              <span className="font-medium tabular-nums text-[var(--text)]">
                {formatMoney(buyQuote.fee, locale)}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-[var(--line)] pt-2.5">
              <div>
                <div className="font-bold text-[var(--text)]">{translate(locale, 'trade.payout')}</div>
                {buyQuote.profit > 0 && (
                  <div className="text-[11px] font-medium text-[var(--muted)]">
                    {translate(locale, 'trade.profit')}: {formatMoney(buyQuote.profit, locale)}
                  </div>
                )}
              </div>
              <span className="heading-tight text-xl tabular-nums text-[var(--primary)]">
                {formatMoney(buyQuote.payout, locale)}
              </span>
            </div>
          </div>

          {(errorKey || backendError) && (
            <div className="rounded-[8px] bg-[var(--no-bg)] px-3 py-2 text-xs font-medium text-[var(--no)]">
              {backendError ?? translate(locale, errorKey as never)}
            </div>
          )}

          <motion.button
            whileTap={{ scale: 0.98 }}
            type="button"
            onClick={() => void handleConfirmQuickBuy()}
            disabled={buyQuote.contracts === 0 || state.user.onBreak || submitting}
            className="flex h-11 w-full items-center justify-center rounded-[8px] bg-[var(--primary)] px-4 text-sm font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {submitting ? translate(locale, 'state.loading') : translate(locale, 'trade.confirm')}
          </motion.button>
        </div>
      )}

      {/* BUY → LIMIT ORDER */}
      {action === 'buy' && orderType === 'limit' && (
        <div className="mt-4 space-y-3.5">
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <label htmlFor={limitPriceId} className="font-medium text-[var(--muted)]">
                {translate(locale, 'trade.limitPrice')}
              </label>
              <span className="font-extrabold tabular-nums text-[var(--text)]">
                {formatMoney(limitPrice, locale)} ({formatMult(limitPrice)})
              </span>
            </div>
            <input
              id={limitPriceId}
              type="range"
              min={1}
              max={99}
              value={limitPrice}
              onChange={(e) => setLimitPrice(Number(e.target.value))}
              className="esekoko-range w-full"
            />
            <div className="flex justify-between text-[11px] tabular-nums text-[var(--muted)]">
              <span>1%</span>
              <span>50%</span>
              <span>99%</span>
            </div>
          </div>

          <div className="flex h-11 items-center justify-between rounded-[8px] border border-[var(--line)] bg-[var(--field)]/60 px-3.5">
            <label htmlFor={limitQtyId} className="text-xs font-bold text-[var(--muted)]">
              {translate(locale, 'trade.quantity')}
            </label>
            <input
              id={limitQtyId}
              type="number"
              min={1}
              max={5000}
              value={limitQty}
              onChange={(e) =>
                setLimitQty(Math.max(1, Math.min(5000, Math.floor(Number(e.target.value) || 1))))
              }
              className="w-20 bg-transparent text-right text-sm font-extrabold tabular-nums text-[var(--text)] focus:outline-none"
            />
          </div>

          <div className="space-y-2 border-t border-[var(--line)] pt-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[var(--muted)]">{translate(locale, 'trade.fee')}</span>
              <span className="font-medium tabular-nums text-[var(--text)]">
                {formatMoney(limitQty * state.feePerContract, locale)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--muted)]">{translate(locale, 'trade.maxLoss')}</span>
              <span className="font-bold tabular-nums text-[var(--text)]">
                {formatMoney(limitTotalCost, locale)}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-[var(--line)] pt-2">
              <span className="font-bold text-[var(--text)]">{translate(locale, 'trade.payout')}</span>
              <span className="heading-tight text-lg tabular-nums text-[var(--primary)]">
                {formatMoney(limitPayout, locale)}
              </span>
            </div>
          </div>

          {(errorKey || backendError) && (
            <div className="rounded-[8px] bg-[var(--no-bg)] px-3 py-2 text-xs font-medium text-[var(--no)]">
              {backendError ?? translate(locale, errorKey as never)}
            </div>
          )}

          <motion.button
            whileTap={{ scale: 0.98 }}
            type="button"
            onClick={() => void handleConfirmLimit()}
            disabled={state.user.onBreak || submitting}
            className="flex h-11 w-full items-center justify-center rounded-[8px] bg-[var(--primary)] px-4 text-sm font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {submitting ? translate(locale, 'state.loading') : translate(locale, 'trade.placeLimit')}
          </motion.button>
        </div>
      )}

      {/* SELL → CASH OUT EXISTING CONTRACTS */}
      {action === 'sell' && (
        <div className="mt-4 space-y-3.5">
          {heldForSide === 0 ? (
            <div className="rounded-[8px] bg-[var(--field)] px-3.5 py-5 text-center text-xs text-[var(--muted)]">
              {translate(locale, 'kalshi.noSideHolding', { side: sideLabel(side) })}
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between rounded-[8px] bg-[var(--field)] px-3 py-2 text-xs">
                <span className="text-[var(--muted)]">{translate(locale, 'trade.holding')}</span>
                <span className="font-bold tabular-nums text-[var(--text)]">
                  {formatNumber(heldForSide, locale)} {sideLabel(side)}
                </span>
              </div>

              <div className="flex h-11 items-center justify-between rounded-[8px] border border-[var(--line)] bg-[var(--field)]/60 px-3.5">
                <label htmlFor={cashoutQtyId} className="text-xs font-bold text-[var(--muted)]">
                  {translate(locale, 'trade.cashOutShares')}
                </label>
                <input
                  id={cashoutQtyId}
                  type="number"
                  min={1}
                  max={Math.max(1, heldForSide)}
                  value={cashoutQty}
                  onChange={(e) =>
                    setCashoutQty(
                      Math.max(1, Math.min(heldForSide, Math.floor(Number(e.target.value) || 1)))
                    )
                  }
                  className="w-20 bg-transparent text-right text-sm font-extrabold tabular-nums text-[var(--text)] focus:outline-none"
                />
              </div>

              <div className="space-y-2 border-t border-[var(--line)] pt-3 text-xs">
                {cashoutQuote.averagePrice !== null && (
                  <div className="flex items-center justify-between">
                    <span className="text-[var(--muted)]">{translate(locale, 'trade.avgPrice')}</span>
                    <span className="font-bold tabular-nums text-[var(--text)]">
                      {formatMoney(Math.round(cashoutQuote.averagePrice), locale)}
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="text-[var(--muted)]">{translate(locale, 'trade.fee')}</span>
                  <span className="font-medium tabular-nums text-[var(--text)]">
                    {formatMoney(cashoutQuote.fee, locale)}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-[var(--line)] pt-2">
                  <span className="font-bold text-[var(--text)]">
                    {translate(locale, 'trade.youReceive')}
                  </span>
                  <span className="heading-tight text-lg tabular-nums text-[var(--primary)]">
                    {formatMoney(cashoutQuote.receive, locale)}
                  </span>
                </div>
              </div>

              {(errorKey || backendError) && (
                <div className="rounded-[8px] bg-[var(--no-bg)] px-3 py-2 text-xs font-medium text-[var(--no)]">
                  {backendError ?? translate(locale, errorKey as never)}
                </div>
              )}

              <motion.button
                whileTap={{ scale: 0.98 }}
                type="button"
                onClick={() => void handleConfirmCashout()}
                disabled={cashoutQuote.contracts === 0 || state.user.onBreak || submitting}
                className="flex h-11 w-full items-center justify-center rounded-[8px] bg-[var(--primary)] px-4 text-sm font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {submitting ? translate(locale, 'state.loading') : translate(locale, 'trade.cashOut')}
              </motion.button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
