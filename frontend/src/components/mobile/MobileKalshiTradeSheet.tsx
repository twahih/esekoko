import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowRight,
  Check,
  ChevronDown,
  Delete,
  Scale,
  X,
} from 'lucide-react';
import { PAYOUT } from '../../shared/stateSelectors';
import { formatMoney, formatNumber, translate, type Locale } from '../../i18n';
import type { Side } from '../../types';
import { ComboDiamondIcon } from '../ComboLaunchButton';
import { useScrollChrome } from './MobileScrollChrome';

export type MobileTradeEntryMode = 'rwf' | 'contracts' | 'limit';

export interface MobileKalshiTradeSheetProps {
  open: boolean;
  onClose: () => void;
  eventTitle: string;
  outcomeTitle: string;
  logo?: React.ReactNode;
  /** Semantic side for the displayed outcome title ('yes' = this outcome wins, 'no' = it does not win) */
  selectedSide: Side;
  onChangeSide: (side: Side) => void;
  /** Executable ask price for YES (1-99 RWF) and NO (1-99 RWF) of the displayed outcome */
  yesAsk: number | null;
  noAsk: number | null;
  yesBid?: number | null;
  noBid?: number | null;
  /** Implied probability (1-99) of YES for the displayed outcome */
  yesChance: number;
  availableCash: number;
  heldYes?: number;
  heldNo?: number;
  locale: Locale;
  isSports?: boolean;
  comboCount?: number;
  onOpenCombo?: () => void;
  onReadRules: () => void;
  disabled?: boolean;
  disabledMessage?: string;
  submitting?: boolean;
  error?: string | null;
  /** Called when the user slides/confirms to submit the order */
  onSubmitOrder: (payload: {
    action: 'buy' | 'sell';
    side: Side;
    mode: MobileTradeEntryMode;
    amountRwf: number;
    contracts: number;
    limitPrice: number;
  }) => Promise<boolean> | void;
  /** Optional explicit payout note for the active side */
  winConditionLabel?: string;
  /** Optional right-side icon inside the slide track */
  trackIcon?: React.ReactNode;
}

const FEE_PER_CONTRACT = 1;

/**
 * Full-screen Kalshi-parity mobile trade ticket:
 * - Top bar: circular X | RWF / Contracts / Limit / Sell dropdown
 * - Event subtitle, Logo + Outcome title, optional COMBO button
 * - Centered YES | NO pill toggle
 * - Giant centered hero amount readout + chance % + multiplier + available cash
 * - Read rules pill button (launches RULES bottom sheet above ticket)
 * - Built-in numeric keypad (1-9, 00, 0, backspace)
 * - Bottom interactive Slide to buy Yes/No slider with accessible tap fallback
 */
export const MobileKalshiTradeSheet: React.FC<MobileKalshiTradeSheetProps> = ({
  open,
  onClose,
  eventTitle,
  outcomeTitle,
  logo,
  selectedSide,
  onChangeSide,
  yesAsk,
  noAsk,
  yesBid,
  noBid,
  yesChance,
  availableCash,
  heldYes = 0,
  heldNo = 0,
  locale,
  isSports = false,
  comboCount = 0,
  onOpenCombo,
  onReadRules,
  disabled = false,
  disabledMessage,
  submitting = false,
  error = null,
  onSubmitOrder,
  winConditionLabel,
  trackIcon,
}) => {
  const { pushOverlay } = useScrollChrome();
  const [action, setAction] = useState<'buy' | 'sell'>('buy');
  const [mode, setMode] = useState<MobileTradeEntryMode>('rwf');
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const [digits, setDigits] = useState<string>('');
  const [limitPrice, setLimitPrice] = useState<number>(() => {
    const initial = selectedSide === 'yes' ? (yesAsk ?? yesChance) : (noAsk ?? (100 - yesChance));
    return Math.max(1, Math.min(99, initial || 50));
  });
  const [slideProgress, setSlideProgress] = useState(0);
  const [submittedFlash, setSubmittedFlash] = useState(false);
  const [trackTravelPx, setTrackTravelPx] = useState(260);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const modeMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const release = pushOverlay();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (modeMenuOpen) setModeMenuOpen(false);
        else onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      release();
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [open, onClose, pushOverlay, modeMenuOpen]);

  useEffect(() => {
    if (!modeMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (modeMenuRef.current && !modeMenuRef.current.contains(e.target as Node)) {
        setModeMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [modeMenuOpen]);

  useEffect(() => {
    if (!open) {
      setDigits('');
      setSlideProgress(0);
      setSubmittedFlash(false);
      setModeMenuOpen(false);
    }
  }, [open]);

  // Keep default limit price synced to active side ask/bid when switching sides
  useEffect(() => {
    const nextRef =
      action === 'buy'
        ? selectedSide === 'yes'
          ? (yesAsk ?? yesChance)
          : (noAsk ?? 100 - yesChance)
        : selectedSide === 'yes'
          ? (yesBid ?? yesChance)
          : (noBid ?? 100 - yesChance);
    setLimitPrice(Math.max(1, Math.min(99, Math.round(nextRef || 50))));
  }, [selectedSide, action, yesAsk, noAsk, yesBid, noBid, yesChance]);

  const activeAsk = selectedSide === 'yes' ? yesAsk : noAsk;
  const activeBid = selectedSide === 'yes' ? yesBid : noBid;
  const activeChance = Math.max(
    1,
    Math.min(99, Math.round(selectedSide === 'yes' ? yesChance : 100 - yesChance))
  );
  const execPrice =
    mode === 'limit'
      ? limitPrice
      : action === 'buy'
        ? (activeAsk ?? activeChance)
        : (activeBid ?? activeChance);

  const numericValue = Math.max(0, Math.floor(Number(digits) || 0));

  const quote = useMemo(() => {
    if (mode === 'rwf') {
      if (action === 'buy') {
        const unitCost = Math.max(1, execPrice) + FEE_PER_CONTRACT;
        const contracts = numericValue >= unitCost ? Math.floor(numericValue / unitCost) : 0;
        const fee = contracts * FEE_PER_CONTRACT;
        const totalCost = contracts * unitCost;
        return {
          contracts,
          totalCost,
          fee,
          maxPayout: contracts * PAYOUT,
        };
      }
      const held = selectedSide === 'yes' ? heldYes : heldNo;
      const raw = execPrice > 0 ? Math.floor(numericValue / execPrice) : 0;
      const contracts = held > 0 ? Math.min(held, raw) : raw;
      const fee = contracts * FEE_PER_CONTRACT;
      return {
        contracts,
        totalCost: Math.max(0, contracts * execPrice - fee),
        fee,
        maxPayout: Math.max(0, contracts * execPrice - fee),
      };
    }

    const contracts = numericValue;
    const fee = contracts * FEE_PER_CONTRACT;
    if (action === 'buy') {
      return {
        contracts,
        totalCost: contracts * (execPrice + FEE_PER_CONTRACT),
        fee,
        maxPayout: contracts * PAYOUT,
      };
    }
    return {
      contracts,
      totalCost: Math.max(0, contracts * execPrice - fee),
      fee,
      maxPayout: Math.max(0, contracts * execPrice - fee),
    };
  }, [mode, action, numericValue, execPrice, selectedSide, heldYes, heldNo]);

  if (!open) return null;

  const mult = execPrice > 0 ? PAYOUT / execPrice : 0;
  const multLabel = mult > 0 ? `${mult >= 10 ? mult.toFixed(1) : mult.toFixed(2)}x` : '—';
  const yesWord = translate(locale, 'answer.yes');
  const noWord = translate(locale, 'answer.no');
  const activeSideWord = selectedSide === 'yes' ? yesWord : noWord;

  const canSubmit =
    !disabled &&
    !submitting &&
    quote.contracts > 0 &&
    (action === 'buy'
      ? quote.totalCost <= availableCash && (mode === 'limit' || activeAsk !== null)
      : (selectedSide === 'yes' ? heldYes : heldNo) >= quote.contracts);

  const insufficientCash = action === 'buy' && quote.totalCost > availableCash;
  const noAskAvailable = action === 'buy' && mode !== 'limit' && activeAsk === null;

  const modeLabel =
    mode === 'rwf' ? 'RWF' : mode === 'contracts' ? 'Contracts' : 'Limit';

  const handleDigit = (key: string) => {
    setDigits((prev) => {
      if (key === 'del') return prev.slice(0, -1);
      const next = prev === '0' ? key : `${prev}${key}`;
      if (next.length > 8) return prev;
      return next;
    });
  };

  const triggerSubmit = async () => {
    if (!canSubmit) {
      setSlideProgress(0);
      return;
    }
    setSlideProgress(1);
    const ok = await onSubmitOrder({
      action,
      side: selectedSide,
      mode,
      amountRwf: mode === 'rwf' ? numericValue : quote.totalCost,
      contracts: quote.contracts,
      limitPrice,
    });
    if (ok !== false) {
      setSubmittedFlash(true);
      window.setTimeout(() => {
        setSubmittedFlash(false);
        setSlideProgress(0);
        onClose();
      }, 600);
    } else {
      setSlideProgress(0);
    }
  };

  const updateSlideFromClientX = (clientX: number) => {
    const track = trackRef.current;
    if (!track) return 0;
    const rect = track.getBoundingClientRect();
    const usable = Math.max(1, rect.width - 56);
    setTrackTravelPx(usable);
    const p = Math.max(0, Math.min(1, (clientX - rect.left - 28) / usable));
    setSlideProgress(p);
    return p;
  };

  const sliderLabel = submittedFlash
    ? 'Order sent'
    : submitting
      ? 'Submitting…'
      : disabled
        ? (disabledMessage ?? 'Trading unavailable')
        : action === 'buy'
          ? `Slide to buy ${activeSideWord}`
          : `Slide to sell ${activeSideWord}`;

  return (
    <motion.div
      initial={{ y: '100%' }}
      animate={{ y: 0 }}
      exit={{ y: '100%' }}
      transition={{ type: 'spring', stiffness: 400, damping: 38 }}
      role="dialog"
      aria-modal="true"
      aria-label={`${outcomeTitle} trade ticket`}
      data-testid="mobile-kalshi-trade-sheet"
      className="fixed inset-0 z-[60] flex flex-col bg-[var(--bg)] text-[var(--text)] pt-safe pb-safe lg:hidden"
    >
      {/* TOP BAR: circular X | RWF dropdown */}
      <div className="flex h-14 shrink-0 items-center justify-between px-4">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] transition-colors active:bg-[var(--field)]"
        >
          <X className="h-5 w-5" />
        </button>

        <div ref={modeMenuRef} className="relative">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={modeMenuOpen}
            onClick={() => setModeMenuOpen((v) => !v)}
            className="inline-flex h-10 items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] px-4 text-sm font-bold text-[var(--text)]"
          >
            <span>{action === 'sell' ? `Sell · ${modeLabel}` : modeLabel}</span>
            <ChevronDown className="h-4 w-4 text-[var(--muted)]" />
          </button>

          {modeMenuOpen && (
            <div
              role="menu"
              className="glass-popover absolute right-0 top-full z-30 mt-2 w-48 overflow-hidden rounded-[14px] border border-[var(--line)] py-1.5 shadow-2xl"
            >
              {(
                [
                  ['rwf', 'RWF amount'],
                  ['contracts', 'Contracts'],
                  ['limit', 'Limit order'],
                ] as const
              ).map(([mKey, mLabel]) => (
                <button
                  key={mKey}
                  type="button"
                  role="menuitemradio"
                  aria-checked={mode === mKey}
                  onClick={() => {
                    setMode(mKey);
                    setDigits('');
                    setModeMenuOpen(false);
                  }}
                  className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm font-semibold hover:bg-[var(--field)]"
                >
                  <span>{mLabel}</span>
                  {mode === mKey && <Check className="h-4 w-4 text-[var(--primary)]" />}
                </button>
              ))}
              <div className="my-1 border-t border-[var(--line)]" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setAction((a) => (a === 'buy' ? 'sell' : 'buy'));
                  setDigits('');
                  setModeMenuOpen(false);
                }}
                className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm font-semibold hover:bg-[var(--field)]"
              >
                <span>{action === 'buy' ? 'Switch to Sell' : 'Switch to Buy'}</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {/* EVENT + OUTCOME HEADER */}
      <div className="flex shrink-0 items-start justify-between gap-3 px-4 pt-1">
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13px] font-medium text-[var(--muted)]">
            {eventTitle}
          </div>
          <div className="mt-1 flex items-center gap-2.5">
            {logo && <div className="shrink-0">{logo}</div>}
            <h2 className="truncate text-[22px] font-extrabold tracking-[-0.02em] text-[var(--text)]">
              {outcomeTitle}
            </h2>
          </div>
        </div>

        {isSports && onOpenCombo && (
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenCombo();
            }}
            className="flex shrink-0 flex-col items-center gap-1 rounded-[10px] px-2 py-1 text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text)] transition-opacity active:opacity-70"
          >
            <ComboDiamondIcon className="h-5 w-5" />
            <span>{comboCount > 0 ? `Combo (${comboCount})` : 'Combo'}</span>
          </button>
        )}
      </div>

      {/* CENTERED YES | NO PILL TOGGLE */}
      <div className="mt-4 flex shrink-0 justify-center px-4">
        <div className="inline-flex rounded-full bg-[var(--field)] p-1">
          <button
            type="button"
            onClick={() => onChangeSide('yes')}
            className={`min-w-[84px] rounded-full px-5 py-2 text-xs font-extrabold uppercase tracking-[0.04em] transition-all ${
              selectedSide === 'yes'
                ? 'bg-[#00C885] text-[#051B12] shadow-sm'
                : 'text-[var(--muted)]'
            }`}
          >
            {yesWord}
          </button>
          <button
            type="button"
            onClick={() => onChangeSide('no')}
            className={`min-w-[84px] rounded-full px-5 py-2 text-xs font-extrabold uppercase tracking-[0.04em] transition-all ${
              selectedSide === 'no'
                ? 'bg-[#D92D20] text-white shadow-sm'
                : 'text-[var(--muted)]'
            }`}
          >
            {noWord}
          </button>
        </div>
      </div>

      {/* CENTER HERO AMOUNT READOUT */}
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center px-4">
        <div className="flex items-baseline gap-1.5 tabular-nums">
          {mode === 'rwf' && (
            <span className="text-2xl font-extrabold text-[var(--muted)]">RWF</span>
          )}
          <span
            className={`text-[54px] font-extrabold leading-none tracking-[-0.03em] ${
              numericValue > 0 ? 'text-[var(--text)]' : 'text-[var(--text)]/90'
            }`}
          >
            {formatNumber(numericValue, locale)}
          </span>
          {mode !== 'rwf' && (
            <span className="text-base font-bold text-[var(--muted)]">qty</span>
          )}
        </div>

        <div className="mt-2.5 text-[15px] font-bold tabular-nums text-[var(--text)]">
          {activeChance}% chance · {multLabel}
        </div>

        <div className="mt-1 text-center text-xs font-medium tabular-nums text-[var(--muted)]">
          {quote.contracts > 0 && action === 'buy'
            ? `Pay ${formatMoney(quote.totalCost, locale)} · Get ${formatMoney(quote.maxPayout, locale)}${winConditionLabel ? ` ${winConditionLabel}` : ''}`
            : `Play money · ${formatMoney(availableCash, locale)} available`}
        </div>

        {mode === 'limit' && (
          <div className="mt-3 inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] px-2 py-1 text-xs font-bold tabular-nums">
            <button
              type="button"
              onClick={() => setLimitPrice((p) => Math.max(1, p - 1))}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--field)] text-base"
              aria-label="Decrease limit price"
            >
              −
            </button>
            <span className="px-2">Limit {limitPrice} RWF</span>
            <button
              type="button"
              onClick={() => setLimitPrice((p) => Math.min(99, p + 1))}
              className="flex h-7 w-7 items-center justify-center rounded-full bg-[var(--field)] text-base"
              aria-label="Increase limit price"
            >
              +
            </button>
          </div>
        )}

        {(error || insufficientCash || noAskAvailable) && (
          <div className="mt-2 max-w-[300px] text-center text-[11px] font-semibold text-[#EF4444]">
            {error ??
              (noAskAvailable
                ? 'No instant seller available — switch to Limit order.'
                : `Insufficient balance (${formatMoney(availableCash, locale)} available).`)}
          </div>
        )}

        {/* READ RULES PILL */}
        <button
          type="button"
          onClick={onReadRules}
          className="mt-4 inline-flex h-10 items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] px-4 text-xs font-bold text-[var(--text)] transition-colors active:bg-[var(--field)]"
        >
          <Scale className="h-3.5 w-3.5 text-[var(--muted)]" />
          <span>{locale === 'fr' ? 'Lire les règles' : locale === 'rw' ? 'Soma amategeko' : 'Read rules'}</span>
        </button>
      </div>

      {/* BUILT-IN TOUCH NUMERIC KEYPAD */}
      <div className="grid shrink-0 grid-cols-3 gap-y-1 px-6 pb-3 pt-1">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9', '00', '0', 'del'].map((key) => (
          <button
            key={key}
            type="button"
            onClick={() => handleDigit(key)}
            aria-label={key === 'del' ? 'Backspace' : key}
            className="flex h-14 items-center justify-center rounded-[14px] text-[26px] font-bold tabular-nums text-[var(--text)] transition-transform active:scale-90 active:bg-[var(--field)]"
          >
            {key === 'del' ? <Delete className="h-6 w-6" /> : key}
          </button>
        ))}
      </div>

      {/* BOTTOM SLIDE-TO-BUY TRACK */}
      <div className="shrink-0 px-4 pb-3 pt-1">
        <div
          ref={trackRef}
          onPointerMove={(e) => {
            if (!draggingRef.current || !canSubmit) return;
            updateSlideFromClientX(e.clientX);
          }}
          onPointerUp={(e) => {
            if (!draggingRef.current) return;
            draggingRef.current = false;
            const p = updateSlideFromClientX(e.clientX);
            if (p >= 0.65 && canSubmit) {
              void triggerSubmit();
            } else {
              setSlideProgress(0);
            }
          }}
          onPointerCancel={() => {
            draggingRef.current = false;
            setSlideProgress(0);
          }}
          className={`relative flex h-14 w-full select-none items-center justify-center overflow-hidden rounded-full border transition-colors ${
            canSubmit
              ? selectedSide === 'yes'
                ? 'border-[#00C885]/35 bg-[#00C885]/15'
                : 'border-[#D92D20]/35 bg-[#D92D20]/15'
              : 'border-[var(--line)] bg-[var(--surface-subtle)] opacity-75'
          }`}
        >
          {/* Knob */}
          <button
            type="button"
            disabled={!canSubmit}
            aria-label={sliderLabel}
            onPointerDown={(e) => {
              if (!canSubmit) return;
              draggingRef.current = true;
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            }}
            onClick={() => {
              if (canSubmit) void triggerSubmit();
            }}
            style={{
              transform: `translateX(${slideProgress * trackTravelPx}px)`,
            }}
            className="absolute left-1 z-10 flex h-12 w-12 items-center justify-center rounded-full bg-white text-[#08140F] shadow-md transition-transform duration-100 disabled:opacity-70"
          >
            {submittedFlash ? (
              <Check className="h-5 w-5 text-[#00875F]" />
            ) : (
              <ArrowRight className="h-5 w-5" />
            )}
          </button>

          <span className="pointer-events-none px-16 text-center text-sm font-extrabold text-[var(--text)]">
            {sliderLabel}
          </span>

          {trackIcon && (
            <span className="pointer-events-none absolute right-4 text-[var(--muted)]/80">
              {trackIcon}
            </span>
          )}
        </div>
      </div>
    </motion.div>
  );
};
