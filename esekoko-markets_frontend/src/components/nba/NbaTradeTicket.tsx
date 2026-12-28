import React, { useMemo, useState } from 'react';
import { Check, ChevronDown, Info, Layers, Plus, Trash2, X } from 'lucide-react';
import { formatMoney, type Locale } from '../../i18n';
import { formatNbaMultiplier } from '../../sports/nbaMockData';
import type { NbaComboLeg, NbaTicketSelection } from '../../sports/nbaTypes';
import { NbaTeamBadge } from './NbaTeamBadge';

interface NbaTradeTicketProps {
  selection: NbaTicketSelection;
  comboLegs: NbaComboLeg[];
  availableCash: number;
  locale: Locale;
  isSheet?: boolean;
  onChangeSide: (side: 'yes' | 'no') => void;
  onToggleComboLeg: (leg: NbaComboLeg) => void;
  onRemoveComboLeg: (selectionId: string) => void;
  onClearCombo: () => void;
  onSubmitOrder: (summary: string) => void;
  onClose?: () => void;
}

const FEE_PER_CONTRACT = 1;
const PAYOUT_PER_CONTRACT = 100;
const PRESET_AMOUNTS = [1000, 5000, 10000, 25000];

export const NbaTradeTicket: React.FC<NbaTradeTicketProps> = ({
  selection,
  comboLegs,
  availableCash,
  locale,
  isSheet = false,
  onChangeSide,
  onToggleComboLeg,
  onRemoveComboLeg,
  onClearCombo,
  onSubmitOrder,
  onClose,
}) => {
  const [comboOpen, setComboOpen] = useState(false);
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

  const comboQuote = useMemo(() => {
    if (comboLegs.length === 0) {
      return { combinedProb: 0, multiplier: 1, maxPayout: 0, profit: 0 };
    }
    const rawProb = comboLegs.reduce((acc, leg) => acc * (Math.max(1, Math.min(99, leg.prob)) / 100), 1);
    const combinedProb = Math.max(0.1, rawProb * 100);
    const multiplier = Math.min(250, 1 / Math.max(0.004, rawProb));
    const maxPayout = Math.round(amount * multiplier);
    const profit = Math.max(0, maxPayout - amount);
    return { combinedProb, multiplier, maxPayout, profit };
  }, [comboLegs, amount]);

  const inCombo = comboLegs.some((l) => l.selectionId === selection.id);

  const handlePlaceSingle = () => {
    if (singleQuote.contracts <= 0) return;
    const sideWord = selection.side === 'yes' ? 'Yes' : 'No';
    setSubmitted(true);
    window.setTimeout(() => setSubmitted(false), 1800);
    onSubmitOrder(
      `Preview ${action.toUpperCase()}: ${singleQuote.contracts} ${sideWord} · ${selection.outcomeLabel} (${formatMoney(singleQuote.totalCost, locale)})`
    );
  };

  const handlePlaceCombo = () => {
    if (comboLegs.length < 2 || amount < 100) return;
    setSubmitted(true);
    window.setTimeout(() => setSubmitted(false), 1800);
    onSubmitOrder(
      `Preview COMBO (${comboLegs.length} legs): ${formatMoney(amount, locale)} → ${formatMoney(comboQuote.maxPayout, locale)}`
    );
    onClearCombo();
    setComboOpen(false);
  };

  const formattedDisplayAmount = amount > 0 ? amount.toLocaleString('en-US') : '0';

  return (
    <div className="space-y-3">
      {/* Kalshi-style pill COMBO button */}
      <button
        type="button"
        onClick={() => setComboOpen((v) => !v)}
        className={`flex h-10 w-full items-center justify-center gap-2 rounded-full border text-[11px] font-extrabold uppercase tracking-[0.07em] transition-colors ${
          comboOpen || comboLegs.length > 0
            ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)]'
            : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--muted)]/60'
        }`}
      >
        <Layers className="h-3.5 w-3.5" />
        <span>Combo</span>
        {comboLegs.length > 0 && (
          <span className="inline-flex h-4 min-w-[18px] items-center justify-center rounded-full bg-[var(--primary)] px-1 text-[10px] font-extrabold tabular-nums text-[var(--on-primary)]">
            {comboLegs.length}
          </span>
        )}
      </button>

      {/* Main Kalshi-styled Ticket Card */}
      <div
        className={`overflow-hidden rounded-[14px] border border-[var(--line)] bg-[var(--surface)] ${
          isSheet ? 'rounded-b-none border-b-0 border-x-0' : ''
        }`}
      >
        {isSheet && onClose && (
          <div className="flex items-center justify-between border-b border-[var(--line)] px-4 py-3">
            <span className="text-xs font-extrabold uppercase tracking-[0.04em] text-[var(--muted)]">
              {comboOpen ? 'Combo Slip' : 'Order Ticket'}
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

        {comboOpen ? (
          <div className="space-y-4 p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-[var(--text)]">
                Combo builder ({comboLegs.length})
              </h3>
              {comboLegs.length > 0 && (
                <button
                  type="button"
                  onClick={onClearCombo}
                  className="text-[11px] font-bold text-[var(--muted)] hover:text-[#F05252]"
                >
                  Clear all
                </button>
              )}
            </div>

            {comboLegs.length === 0 ? (
              <div className="rounded-[10px] border border-dashed border-[var(--line)] px-3 py-6 text-center text-xs text-[var(--muted)]">
                Add 2 or more picks using the <strong>+ Add to Combo</strong> button below.
              </div>
            ) : (
              <div className="space-y-2">
                {comboLegs.map((leg) => (
                  <div
                    key={leg.selectionId}
                    className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <NbaTeamBadge
                        teamCode={leg.teamCode}
                        logoSrc={leg.logoSrc}
                        logoPad={leg.logoPad}
                        color={leg.color}
                        size="xs"
                      />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-bold text-[var(--text)]">
                          {leg.outcomeLabel}
                        </div>
                        <div className="text-[10px] font-medium text-[var(--muted)]">
                          <span
                            className={
                              leg.side === 'yes'
                                ? 'font-bold text-[#10B981]'
                                : 'font-bold text-[#F05252]'
                            }
                          >
                            {leg.side === 'yes' ? 'Yes' : 'No'}
                          </span>{' '}
                          · {leg.prob}%
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onRemoveComboLeg(leg.selectionId)}
                      aria-label="Remove leg"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-[6px] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[#F05252]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-transparent px-3.5 py-2.5">
              <label htmlFor="nba-combo-amt" className="text-xs font-semibold text-[var(--muted)]">
                Amount
              </label>
              <div className="flex items-center gap-1">
                <span className="text-xs font-bold text-[var(--muted)]">RWF</span>
                <input
                  id="nba-combo-amt"
                  type="text"
                  inputMode="numeric"
                  value={amountStr}
                  onChange={(e) => setAmountStr(e.target.value.replace(/[^0-9]/g, ''))}
                  className="w-24 bg-transparent text-right text-base font-extrabold tabular-nums text-[var(--text)] focus:outline-none"
                />
              </div>
            </div>

            {comboLegs.length > 0 && (
              <div className="space-y-1.5 border-t border-[var(--line)]/70 pt-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[var(--muted)]">Implied odds</span>
                  <span className="font-bold tabular-nums text-[var(--text)]">
                    {comboQuote.combinedProb.toFixed(1)}% ({comboQuote.multiplier.toFixed(2)}x)
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[var(--muted)]">Est. payout</span>
                  <span className="text-base font-extrabold tabular-nums text-[var(--text)]">
                    {formatMoney(comboQuote.maxPayout, locale)}
                  </span>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={comboLegs.length < 2 || amount < 100}
              onClick={handlePlaceCombo}
              className="h-11 w-full rounded-full bg-[#00A870] text-sm font-extrabold text-white transition-colors hover:bg-[#009462] disabled:cursor-not-allowed disabled:opacity-45"
            >
              {submitted ? 'Added to preview' : 'Review Combo'}
            </button>
          </div>
        ) : (
          <div className="space-y-4 p-4">
            {/* BUY / SELL + Currency selector */}
            <div className="flex items-center justify-between border-b border-[var(--line)]/70 pb-3">
              <div className="flex items-center gap-4">
                <button
                  type="button"
                  onClick={() => setAction('buy')}
                  className={`text-[11px] font-extrabold uppercase tracking-[0.06em] transition-colors ${
                    action === 'buy'
                      ? 'text-[var(--text)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  Buy
                </button>
                <button
                  type="button"
                  onClick={() => setAction('sell')}
                  className={`text-[11px] font-extrabold uppercase tracking-[0.06em] transition-colors ${
                    action === 'sell'
                      ? 'text-[var(--text)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  Sell
                </button>
              </div>
              <span className="inline-flex items-center gap-1 text-[11px] font-extrabold uppercase tracking-[0.06em] text-[var(--text)]">
                <span>RWF</span>
                <ChevronDown className="h-3.5 w-3.5 text-[var(--muted)]" />
              </span>
            </div>

            {/* Selected matchup & outcome */}
            <div className="flex items-center gap-2.5">
              <NbaTeamBadge
                teamCode={selection.teamCode}
                logoSrc={selection.logoSrc}
                logoPad={selection.logoPad}
                color={selection.color}
                size="md"
              />
              <div className="min-w-0">
                <div className="truncate text-[11px] font-medium text-[var(--muted)]">
                  {selection.eventTitle}
                </div>
                <div className="heading-tight truncate text-[17px] leading-tight text-[var(--text)]">
                  {selection.outcomeLabel}
                </div>
              </div>
            </div>

            {/* Kalshi Segmented Pill Toggle for YES / NO + inline payout info */}
            <div className="flex items-center justify-between gap-2">
              <div className="inline-flex flex-1 items-center rounded-full bg-[var(--field)] p-0.5">
                <button
                  type="button"
                  onClick={() => onChangeSide('yes')}
                  className={`flex h-8 flex-1 items-center justify-center rounded-full text-[11px] font-extrabold uppercase tracking-[0.03em] tabular-nums transition-all ${
                    selection.side === 'yes'
                      ? 'bg-[#00A870] text-white shadow-sm'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  YES {yesPrice}¢
                </button>
                <button
                  type="button"
                  onClick={() => onChangeSide('no')}
                  className={`flex h-8 flex-1 items-center justify-center rounded-full text-[11px] font-extrabold uppercase tracking-[0.03em] tabular-nums transition-all ${
                    selection.side === 'no'
                      ? 'bg-[#EF4444] text-white shadow-sm'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  NO {noPrice}¢
                </button>
              </div>
              <span className="shrink-0 border-b border-dashed border-[var(--muted)]/50 text-[10px] font-semibold text-[var(--muted)]">
                Play money
              </span>
            </div>

            {/* Clean bordered Amount input */}
            <div>
              <div className="flex h-12 items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-transparent px-3.5 transition-colors focus-within:border-[var(--muted)]">
                <label htmlFor="nba-ticket-amount" className="text-xs font-semibold text-[var(--muted)]">
                  Amount
                </label>
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-bold text-[var(--muted)]">RWF</span>
                  <input
                    id="nba-ticket-amount"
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
                  {formatMoney(availableCash, locale)} avail.
                </span>
              </div>
            </div>

            {/* Odds & Max Payout Summary */}
            <div className="space-y-2.5 pt-1">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1 text-[var(--muted)]">
                  <span>Odds</span>
                  <Info className="h-3 w-3 opacity-70" />
                </span>
                <span className="font-extrabold tabular-nums text-[var(--text)]">
                  {activePrice}% chance{' '}
                  <span className="font-semibold text-[var(--muted)]">
                    ({formatNbaMultiplier(activePrice)})
                  </span>
                </span>
              </div>

              <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                <span>
                  {singleQuote.contracts.toLocaleString('en-US')} contracts · Est. fee{' '}
                  {formatMoney(singleQuote.fee, locale)}
                </span>
              </div>

              <div className="flex items-end justify-between pt-0.5">
                <div>
                  <div className="text-xs font-semibold text-[var(--muted)]">Max payout</div>
                  <div className="text-[10px] text-[var(--muted)]/80">Dec 29, 2026</div>
                </div>
                <span className="text-[22px] font-extrabold leading-none tabular-nums tracking-tight text-[var(--text)]">
                  {formatMoney(singleQuote.maxPayout, locale)}
                </span>
              </div>
            </div>

            {/* Full-width Kalshi-style Pill CTA */}
            <button
              type="button"
              disabled={singleQuote.contracts <= 0}
              onClick={handlePlaceSingle}
              className={`flex h-11 w-full items-center justify-center gap-1.5 rounded-full text-sm font-extrabold transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                action === 'buy'
                  ? 'bg-[#006B47] text-white hover:bg-[#008256]'
                  : 'bg-[#B42318] text-white hover:bg-[#D92D20]'
              }`}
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

            <button
              type="button"
              onClick={() =>
                onToggleComboLeg({
                  selectionId: selection.id,
                  eventTitle: selection.eventTitle,
                  outcomeLabel: selection.outcomeLabel,
                  teamCode: selection.teamCode,
                  logoSrc: selection.logoSrc,
                  logoPad: selection.logoPad,
                  color: selection.color,
                  side: selection.side,
                  prob: activePrice,
                })
              }
              className={`flex h-8 w-full items-center justify-center gap-1.5 rounded-full border text-[11px] font-bold transition-colors ${
                inCombo
                  ? 'border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)]'
                  : 'border-transparent text-[var(--muted)] hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
              }`}
            >
              {inCombo ? (
                <>
                  <Check className="h-3.5 w-3.5" />
                  <span>Added to Combo slip</span>
                </>
              ) : (
                <>
                  <Plus className="h-3.5 w-3.5" />
                  <span>Add to Combo</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
