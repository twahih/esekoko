import React, { useMemo, useState } from 'react';
import { Check, X } from 'lucide-react';
import { formatMoney, type Locale } from '../../i18n';
import type { NbaTicketSelection } from '../../sports/nbaTypes';
import { NbaTeamBadge } from './NbaTeamBadge';

interface NbaTradeTicketProps {
  selection: NbaTicketSelection;
  availableCash: number;
  locale: Locale;
  isSheet?: boolean;
  onChangeSide: (side: 'yes' | 'no') => void;
  onSubmitOrder: (summary: string) => void;
  onClose?: () => void;
}

const FEE_PER_CONTRACT = 1;
const PAYOUT_PER_CONTRACT = 100;
const PRESET_AMOUNTS = [1000, 5000, 10000, 25000];

export const NbaTradeTicket: React.FC<NbaTradeTicketProps> = ({
  selection,
  availableCash,
  locale,
  isSheet = false,
  onChangeSide,
  onSubmitOrder,
  onClose,
}) => {
  const [action, setAction] = useState<'buy' | 'sell'>('buy');
  const [amountStr, setAmountStr] = useState('5000');
  const [submitted, setSubmitted] = useState(false);

  const amount = Math.max(0, Math.floor(Number(amountStr.replace(/[^0-9]/g, '')) || 0));

  const yesPrice = Math.max(1, Math.min(99, selection.yesProb));
  const noPrice = Math.max(1, Math.min(99, 100 - yesPrice));
  const activePrice = selection.side === 'yes' ? yesPrice : noPrice;

  const singleQuote = useMemo(() => {
    const unitCost = activePrice + FEE_PER_CONTRACT;
    const contracts = amount >= unitCost ? Math.floor(amount / unitCost) : 0;
    const totalCost = contracts * unitCost;
    const fee = contracts * FEE_PER_CONTRACT;
    const maxPayout = contracts * PAYOUT_PER_CONTRACT;
    const profit = Math.max(0, maxPayout - totalCost);
    return { contracts, totalCost, fee, maxPayout, profit };
  }, [amount, activePrice]);

  const handlePlaceSingle = () => {
    if (singleQuote.contracts <= 0) return;
    const sideWord = selection.side === 'yes' ? 'Yes' : 'No';
    setSubmitted(true);
    window.setTimeout(() => setSubmitted(false), 1800);
    onSubmitOrder(
      `Preview ${action.toUpperCase()}: ${singleQuote.contracts} ${sideWord} · ${selection.outcomeLabel} (${formatMoney(singleQuote.totalCost, locale)})`
    );
  };

  return (
    <div className="space-y-3">

      {/* Main ticket card */}
      <div
        className={`overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)] ${
          isSheet ? 'rounded-b-none border-b-0 border-x-0' : ''
        }`}
      >
        {isSheet && onClose && (
          <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
            <span className="text-xs font-extrabold uppercase tracking-[0.04em] text-[var(--muted)]">
              NBA Order Ticket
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

        <div className="space-y-4 p-4">
            {/* BUY / SELL tabs */}
            <div className="flex items-center justify-between border-b border-[var(--line)] pb-2.5">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => setAction('buy')}
                  className={`relative pb-2.5 -mb-[11px] text-xs font-extrabold uppercase tracking-[0.04em] transition-colors ${
                    action === 'buy'
                      ? 'text-[var(--primary)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  Buy
                  {action === 'buy' && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--primary)]" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setAction('sell')}
                  className={`relative pb-2.5 -mb-[11px] text-xs font-extrabold uppercase tracking-[0.04em] transition-colors ${
                    action === 'sell'
                      ? 'text-[var(--primary)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  Sell
                  {action === 'sell' && (
                    <span className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--primary)]" />
                  )}
                </button>
              </div>
              <span className="text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
                RWF
              </span>
            </div>

            {/* Selected matchup & outcome */}
            <div className="flex items-center gap-3">
              <NbaTeamBadge
                teamCode={selection.teamCode}
                logoSrc={selection.logoSrc}
                logoPad={selection.logoPad}
                color={selection.color}
                size="lg"
              />
              <div className="min-w-0">
                <div className="truncate text-[11px] font-semibold text-[var(--muted)]">
                  {selection.eventTitle}
                </div>
                <div className="heading-tight truncate text-base text-[var(--text)]">
                  {selection.outcomeLabel}
                </div>
              </div>
            </div>

            {/* Semantic YES (blue) / NO (berry) buttons */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onChangeSide('yes')}
                className={`flex h-10 items-center justify-center gap-1.5 rounded-[10px] border text-xs font-extrabold transition-colors ${
                  selection.side === 'yes'
                    ? 'border-[var(--yes)] bg-[var(--yes)] text-white dark:text-[#08140F]'
                    : 'border-[var(--line)] bg-[var(--yes-bg)] text-[var(--yes)] hover:bg-[var(--yes-bg-hover)]'
                }`}
              >
                <span>Yes</span>
                <span>{yesPrice}</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeSide('no')}
                className={`flex h-10 items-center justify-center gap-1.5 rounded-[10px] border text-xs font-extrabold transition-colors ${
                  selection.side === 'no'
                    ? 'border-[var(--no)] bg-[var(--no)] text-white dark:text-[#08140F]'
                    : 'border-[var(--line)] bg-[var(--no-bg)] text-[var(--no)] hover:bg-[var(--no-bg-hover)]'
                }`}
              >
                <span>No</span>
                <span>{noPrice}</span>
              </button>
            </div>

            {/* Amount input */}
            <div>
              <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--field)] px-3 py-2.5">
                <label htmlFor="nba-ticket-amount" className="text-xs font-bold text-[var(--muted)]">
                  Amount
                </label>
                <div className="flex items-center gap-1">
                  <span className="text-xs font-bold text-[var(--muted)]">RWF</span>
                  <input
                    id="nba-ticket-amount"
                    type="text"
                    inputMode="numeric"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value.replace(/[^0-9]/g, ''))}
                    className="w-24 bg-transparent text-right text-base font-extrabold text-[var(--text)] focus:outline-none"
                  />
                </div>
              </div>
              <div className="mt-2 grid grid-cols-4 gap-1.5">
                {PRESET_AMOUNTS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmountStr(String(preset))}
                    className="rounded-[6px] border border-[var(--line)] bg-[var(--surface-subtle)] py-1 text-[11px] font-bold text-[var(--muted)] transition-colors hover:border-[var(--primary)]/50 hover:text-[var(--text)]"
                  >
                    {preset >= 1000 ? `${preset / 1000}k` : preset}
                  </button>
                ))}
              </div>
              <div className="mt-2 flex items-center justify-between text-[11px] text-[var(--muted)]">
                <span>Available balance</span>
                <span className="font-bold text-[var(--text)]">
                  {formatMoney(availableCash, locale)}
                </span>
              </div>
            </div>

            {/* Live Quote summary */}
            <div className="space-y-1.5 border-t border-[var(--line)] pt-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-[var(--muted)]">Price per contract</span>
                <span className="font-bold text-[var(--text)]">
                  {formatMoney(activePrice, locale)}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--muted)]">Contracts</span>
                <span className="font-bold text-[var(--text)]">
                  {singleQuote.contracts.toLocaleString('en-US')}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-[var(--muted)]">Est. fee</span>
                <span className="font-bold text-[var(--muted)]">
                  {formatMoney(singleQuote.fee, locale)}
                </span>
              </div>
              <div className="flex items-center justify-between pt-1">
                <span className="font-semibold text-[var(--text)]">Max payout</span>
                <span className="text-base font-extrabold text-[var(--primary)]">
                  {formatMoney(singleQuote.maxPayout, locale)}
                </span>
              </div>
            </div>

            {/* Submit */}
            <div className="space-y-2">
              <button
                type="button"
                disabled={singleQuote.contracts <= 0}
                onClick={handlePlaceSingle}
                className="flex h-11 w-full items-center justify-center gap-1.5 rounded-[10px] bg-[var(--primary)] text-sm font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {submitted ? (
                  <>
                    <Check className="h-4 w-4" />
                    <span>Preview submitted</span>
                  </>
                ) : (
                  <span>Review {action === 'buy' ? 'Buy' : 'Sell'}</span>
                )}
              </button>
            </div>

            <p className="text-center text-[10px] leading-snug text-[var(--muted)]">
              Preview mode using play-money math (RWF 100 payout · RWF 1 fee). Ready for live sports API wiring.
            </p>
        </div>
      </div>
    </div>
  );
};
