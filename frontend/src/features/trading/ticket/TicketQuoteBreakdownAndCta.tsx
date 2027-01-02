import React from 'react';
import { Check } from 'lucide-react';
import { formatMoney, formatNumber, translate, type Locale } from '../../../i18n';
import { AlertBanner } from '../../../components/feedback';
import type { OrderMode } from './ticketConfig';

export interface TicketQuoteBreakdownAndCtaProps {
  action: 'buy' | 'sell' | 'cashout';
  orderMode: OrderMode;
  locale: Locale;
  summaryQuote: {
    contracts: number;
    unitPrice: number;
    fee: number;
    totalCost: number;
    maxPayout: number;
    profit: number;
  };
  limitPrice: number;
  activeAsk: number | null;
  displayBid: number | null;
  multiLevelSweep: boolean;
  errorText: string | null;
  canSubmit: boolean;
  submitting: boolean;
  buyQuoteLoading: boolean;
  cashoutQuoteLoading: boolean;
  submitted: boolean;
  oneClickEnabled: boolean;
  actionWord: string;
  sideWord: string;
  onPrimaryClick: () => void;
}

export const TicketQuoteBreakdownAndCta: React.FC<TicketQuoteBreakdownAndCtaProps> = ({
  action,
  orderMode,
  locale,
  summaryQuote,
  limitPrice,
  activeAsk,
  displayBid,
  multiLevelSweep,
  errorText,
  canSubmit,
  submitting,
  buyQuoteLoading,
  cashoutQuoteLoading,
  submitted,
  oneClickEnabled,
  actionWord,
  sideWord,
  onPrimaryClick,
}) => (
  <>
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

    <button
      type="button"
      disabled={!canSubmit || submitting || buyQuoteLoading || cashoutQuoteLoading}
      onClick={onPrimaryClick}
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
);
