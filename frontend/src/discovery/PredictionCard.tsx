import React, { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, ShieldAlert, X } from 'lucide-react';
import type { Locale } from '../i18n';
import {
  computePredictionBreakdown,
  formatPlainOdds,
  getPredictionCopy,
  isPredictionCardVisible,
  pickLocalizedText,
} from './predictionMath';
import type { DiscoveryPredictionCard, DiscoveryPredictionOption } from './types';

export interface PredictionCardProps {
  card: DiscoveryPredictionCard | null | undefined;
  locale: Locale;
  /** True when live SMS phone verification is active and this user has not verified yet. */
  requirePhoneVerification?: boolean;
  /** Optional hook to jump to phone verification (keeps story route intact). */
  onVerifyPhone?: () => void;
  /** Called when the user confirms a prediction or opens the full ticket. */
  onConfirmOption?: (params: {
    card: DiscoveryPredictionCard;
    option: DiscoveryPredictionOption;
    qty: number;
    cost: number;
    possibleReturn: number;
    possibleLoss: number;
  }) => void | Promise<void>;
  onOpenMarket?: (card: DiscoveryPredictionCard) => void;
  nowEpochSeconds?: number;
  compact?: boolean;
  /** Compact inline card designed for Today / Following feed cards. */
  inlineFeed?: boolean;
}

const QTY_PRESETS = [1, 5, 10, 25];

function formatRwf(amount: number): string {
  return `RWF ${Math.round(amount).toLocaleString('en-US')}`;
}

/**
 * Plain-language Prediction Card (replaces quiet "APR 54%" chips).
 * Strict gate: renders null unless content_links.status === 'approved' AND linked market is open.
 */
export const PredictionCard: React.FC<PredictionCardProps> = ({
  card,
  locale,
  requirePhoneVerification = false,
  onVerifyPhone,
  onConfirmOption,
  onOpenMarket,
  nowEpochSeconds,
  compact = false,
  inlineFeed = false,
}) => {
  const copy = getPredictionCopy(locale);
  const visible = isPredictionCardVisible(card, nowEpochSeconds);

  const [selectedIdx, setSelectedIdx] = useState(0);
  const [expanded, setExpanded] = useState(!inlineFeed);
  const [qty, setQty] = useState(10);
  const [verifySheetOpen, setVerifySheetOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const options = visible ? card.options : [];
  const safeIdx = selectedIdx >= 0 && selectedIdx < options.length ? selectedIdx : 0;
  const selectedOption = options[safeIdx];

  const breakdown = useMemo(() => {
    if (!selectedOption) return null;
    return computePredictionBreakdown(selectedOption, qty);
  }, [selectedOption, qty]);

  if (!visible || !selectedOption || !breakdown) {
    return null;
  }

  const question = pickLocalizedText(locale, card.title_en, card.title_fr, card.title_rw);
  const promptHeadline =
    card.mutually_exclusive || card.options.length >= 2 ? copy.headline : copy.binaryHeadline;

  const handleSelectOption = (idx: number) => {
    setSelectedIdx(idx);
    if (inlineFeed) {
      setExpanded(true);
    }
  };

  const handleConfirm = async () => {
    if (requirePhoneVerification) {
      setVerifySheetOpen(true);
      return;
    }
    if (onConfirmOption) {
      setSubmitting(true);
      try {
        await onConfirmOption({
          card,
          option: selectedOption,
          qty: breakdown.qty,
          cost: breakdown.cost,
          possibleReturn: breakdown.possibleReturn,
          possibleLoss: breakdown.possibleLoss,
        });
      } finally {
        setSubmitting(false);
      }
      return;
    }
    onOpenMarket?.(card);
  };

  const renderVerifySheet = () =>
    verifySheetOpen ? (
      <div
        className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-label={copy.verifyTitle}
        data-testid="verify-phone-sheet"
      >
        <div className="w-full max-w-md rounded-t-[18px] border border-[var(--line)] bg-[var(--surface)] p-5 sm:rounded-[16px]">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <ShieldAlert className="h-5 w-5 shrink-0 text-[var(--primary)]" />
              <h4 className="text-base font-extrabold text-[var(--text)]">{copy.verifyTitle}</h4>
            </div>
            <button
              type="button"
              onClick={() => setVerifySheetOpen(false)}
              aria-label="Close"
              className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--field)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-[var(--muted)]">{copy.verifyBody}</p>
          <div className="mt-5 flex flex-col gap-2 sm:flex-row">
            <button
              type="button"
              onClick={() => {
                setVerifySheetOpen(false);
                onVerifyPhone?.();
              }}
              className="flex min-h-[44px] flex-1 items-center justify-center rounded-[10px] bg-[var(--primary)] px-4 text-sm font-bold text-[var(--on-primary)]"
            >
              {copy.verifyAction}
            </button>
            <button
              type="button"
              onClick={() => setVerifySheetOpen(false)}
              className="flex min-h-[44px] items-center justify-center rounded-[10px] border border-[var(--line)] px-4 text-sm font-semibold text-[var(--text)]"
            >
              {copy.backToStory}
            </button>
          </div>
        </div>
      </div>
    ) : null;

  const renderBreakdownAndActions = () => (
    <>
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-semibold text-[var(--muted)]">{copy.contractsLabel}</span>
        <div className="flex items-center gap-1.5">
          {QTY_PRESETS.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => setQty(preset)}
              className={`min-h-[38px] min-w-[42px] rounded-[8px] border px-2.5 text-xs font-bold tabular-nums transition-colors ${
                qty === preset
                  ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                  : 'border-[var(--line)] bg-[var(--field)] text-[var(--text)] hover:border-[var(--primary)]/40'
              }`}
            >
              {preset}
            </button>
          ))}
        </div>
      </div>

      <div
        className="mt-3 rounded-[10px] border border-[var(--line)] bg-[var(--field)]/60 p-3.5"
        data-testid="prediction-card-breakdown"
      >
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-[0.05em] text-[var(--muted)]">
            {copy.beforeConfirm}
          </span>
          <span className="text-[11px] text-[var(--muted)]">
            {copy.feeNote(breakdown.feePerContract)}
          </span>
        </div>

        <dl className="space-y-1.5 text-sm">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[var(--muted)]">{copy.cost}</dt>
            <dd className="font-bold tabular-nums text-[var(--text)]" data-testid="pc-cost">
              {formatRwf(breakdown.cost)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[var(--muted)]">{copy.possibleReturn}</dt>
            <dd
              className="font-bold tabular-nums text-[var(--primary)]"
              data-testid="pc-possible-return"
            >
              {formatRwf(breakdown.possibleReturn)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-[var(--muted)]">{copy.possibleLoss}</dt>
            <dd className="font-bold tabular-nums text-[var(--no)]" data-testid="pc-possible-loss">
              {formatRwf(breakdown.possibleLoss)}
            </dd>
          </div>
        </dl>

        {!selectedOption.has_resting_ask && (
          <p className="mt-2 text-[11px] text-[var(--muted)]">{copy.noRestingAsk}</p>
        )}
      </div>

      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleConfirm()}
          data-testid="prediction-card-confirm"
          className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-[10px] bg-[var(--primary)] px-4 text-sm font-bold text-[var(--on-primary)] transition-opacity hover:opacity-95 disabled:opacity-60"
        >
          <span>{requirePhoneVerification ? copy.verifyToTrade : copy.confirm}</span>
          <ArrowRight className="h-4 w-4" />
        </button>

        {onOpenMarket && (
          <button
            type="button"
            onClick={() => onOpenMarket(card)}
            className="flex min-h-[44px] items-center justify-center rounded-[10px] border border-[var(--line)] px-4 text-sm font-semibold text-[var(--text)] transition-colors hover:bg-[var(--field)]"
          >
            {copy.openTicket}
          </button>
        )}
      </div>
    </>
  );

  // Compact prototype-aligned inline feed card
  if (inlineFeed) {
    const gridCols =
      card.options.length === 2
        ? 'grid-cols-2'
        : card.options.length === 3
          ? 'grid-cols-3'
          : 'grid-cols-2 sm:grid-cols-3';

    return (
      <section
        aria-label={promptHeadline}
        data-testid="prediction-card"
        className="rounded-[16px] border border-[var(--line)] bg-[var(--field)] p-4"
      >
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-[16px] font-extrabold leading-snug tracking-[-0.02em] text-[var(--text)]">
            {promptHeadline}
          </h3>
          {expanded && (
            <button
              type="button"
              onClick={() => setExpanded(false)}
              aria-label="Collapse"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--surface)]"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
        {question && (
          <p className="mt-0.5 line-clamp-2 text-xs text-[var(--muted)]">{question}</p>
        )}

        <div
          className={`mt-3 grid gap-2 ${gridCols}`}
          role="radiogroup"
          aria-label={promptHeadline}
        >
          {card.options.map((opt, idx) => {
            const isSelected = expanded && idx === safeIdx;
            const label = pickLocalizedText(locale, opt.label_en, opt.label_fr, opt.label_rw);
            const oddsPhrase = formatPlainOdds(opt.probability_pct, locale);
            return (
              <button
                key={`${opt.market_id}-${opt.side}`}
                type="button"
                role="radio"
                aria-checked={isSelected}
                onClick={() => handleSelectOption(idx)}
                className={`flex min-h-[58px] min-w-0 flex-col items-center justify-center rounded-[12px] border px-2 py-2.5 text-center transition-colors ${
                  isSelected
                    ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--text)]'
                    : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--primary)]/50'
                }`}
              >
                <span className="line-clamp-2 max-w-full text-[12px] font-extrabold leading-tight sm:text-[13px]">
                  {label}
                </span>
                <span className="mt-0.5 text-[11px] font-medium tabular-nums text-[var(--muted)]">
                  {oddsPhrase}
                </span>
              </button>
            );
          })}
        </div>

        {expanded && renderBreakdownAndActions()}
        {renderVerifySheet()}
      </section>
    );
  }

  return (
    <section
      aria-label={promptHeadline}
      data-testid="prediction-card"
      className={`rounded-[14px] border border-[var(--primary)]/35 bg-[var(--surface)] ${
        compact ? 'p-4' : 'p-5'
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] font-bold uppercase tracking-[0.06em] text-[var(--primary)]">
          {copy.badge}
        </span>
        <span className="text-[11px] font-medium text-[var(--muted)]">{copy.playMoney}</span>
      </div>

      <h3 className="mt-1.5 text-[18px] font-extrabold leading-snug tracking-[-0.02em] text-[var(--text)]">
        {promptHeadline}
      </h3>
      <p className="mt-1 text-sm text-[var(--muted)]">{question}</p>

      {/* Plain-language options */}
      <div className="mt-4 space-y-2" role="radiogroup" aria-label={promptHeadline}>
        {card.options.map((opt, idx) => {
          const isSelected = idx === safeIdx;
          const label = pickLocalizedText(locale, opt.label_en, opt.label_fr, opt.label_rw);
          const oddsPhrase = formatPlainOdds(opt.probability_pct, locale);
          return (
            <button
              key={`${opt.market_id}-${opt.side}`}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => handleSelectOption(idx)}
              className={`flex min-h-[48px] w-full items-center justify-between gap-3 rounded-[10px] border px-3.5 py-2.5 text-left transition-colors ${
                isSelected
                  ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--text)]'
                  : 'border-[var(--line)] bg-[var(--field)]/55 text-[var(--text)] hover:border-[var(--primary)]/50'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                {isSelected ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-[var(--primary)]" />
                ) : (
                  <span
                    className="h-4 w-4 shrink-0 rounded-full border border-[var(--line)]"
                    aria-hidden="true"
                  />
                )}
                <span className="truncate text-sm font-bold">{label}</span>
              </span>
              <span className="flex shrink-0 flex-col items-end leading-tight">
                <span className="text-xs font-bold text-[var(--primary)]">{oddsPhrase}</span>
                <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                  {Math.round(opt.probability_pct)}%
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {renderBreakdownAndActions()}
      {renderVerifySheet()}
    </section>
  );
};
