import React from 'react';
import { Check, ChevronRight, HelpCircle, X } from 'lucide-react';
import { formatMoney, translate, type Locale } from '../../i18n';
import type { NbaComboLeg } from '../../sports/nbaTypes';
import { ComboDiamondIcon } from '../../components/ComboLaunchButton';
import { NbaTeamBadge } from '../../components/nba/NbaTeamBadge';
import { MAX_COMBO_LEGS, PRESET_CONTRACTS } from './types';

export interface ComboSlipPanelProps {
  inDrawer?: boolean;
  locale: Locale;
  signedIn: boolean;
  comboLegs: NbaComboLeg[];
  availableCash: number;
  qty: number;
  qtyStr: string;
  tif: 'gtc' | 'ioc' | 'fok';
  postOnly: boolean;
  helpOpen: boolean;
  submitting: boolean;
  submitError: string | null;
  submitSuccess: string | null;
  hasSampleLeg: boolean;
  insufficientBalance: boolean;
  canPlaceCombo: boolean;
  combinedProbPct: number;
  multiplier: number;
  effectiveFees: number;
  effectiveTotalCost: number;
  effectiveMaxPayout: number;
  recentCombos: Array<Record<string, unknown>>;
  showRecent: boolean;
  onToggleHelp: () => void;
  onCloseDrawer: () => void;
  onChangeComboLegs: (legs: NbaComboLeg[]) => void;
  onClearError: () => void;
  onChangeQtyStr: (value: string) => void;
  onChangeTif: (value: 'gtc' | 'ioc' | 'fok') => void;
  onChangePostOnly: (checked: boolean) => void;
  onPlaceCombo: () => void;
  onToggleShowRecent: () => void;
}

export const ComboSlipPanel: React.FC<ComboSlipPanelProps> = ({
  inDrawer = false,
  locale,
  signedIn,
  comboLegs,
  availableCash,
  qty,
  qtyStr,
  tif,
  postOnly,
  helpOpen,
  submitting,
  submitError,
  submitSuccess,
  hasSampleLeg,
  insufficientBalance,
  canPlaceCombo,
  combinedProbPct,
  multiplier,
  effectiveFees,
  effectiveTotalCost,
  effectiveMaxPayout,
  recentCombos,
  showRecent,
  onToggleHelp,
  onCloseDrawer,
  onChangeComboLegs,
  onClearError,
  onChangeQtyStr,
  onChangeTif,
  onChangePostOnly,
  onPlaceCombo,
  onToggleShowRecent,
}) => (
  <div
    className={`relative rounded-[14px] border bg-[var(--surface)] p-4 ${
      comboLegs.length > 0
        ? 'border-[#00A870]/45 shadow-[0_0_0_1px_rgba(0,168,112,0.12),0_12px_32px_rgba(0,168,112,0.08)]'
        : 'border-[var(--line)]'
    }`}
  >
    {/* Subtle emerald top sheen */}
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-x-0 top-0 h-16 rounded-t-[14px] bg-gradient-to-b from-[#00A870]/10 to-transparent"
    />

    <div className="relative space-y-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="text-[10px] font-extrabold uppercase tracking-[0.07em] text-[var(--muted)]">
            Your Combo
          </div>
          <h2 className="heading-tight mt-0.5 text-[18px] leading-tight text-[var(--text)]">
            {comboLegs.length === 0
              ? 'Pick 2+ markets'
              : `${comboLegs.length} ${comboLegs.length === 1 ? 'selection' : 'selections'}`}
          </h2>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onToggleHelp}
            aria-label="How combos work"
            className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--text)]"
          >
            <HelpCircle className="h-3.5 w-3.5" />
          </button>
          {inDrawer && (
            <button
              type="button"
              onClick={onCloseDrawer}
              aria-label="Close combo drawer"
              className="flex h-7 w-7 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--muted)] hover:text-[var(--text)]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {helpOpen && (
        <div className="rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] p-3 text-[11px] leading-relaxed text-[var(--muted)]">
          Combine <strong className="text-[var(--text)]">2 to 8 distinct markets</strong> into one atomic basket. Every leg is submitted together inside a single transaction—if any leg fails (such as FOK liquidity or balance limits), the entire combo rolls back with zero partial charges.
        </div>
      )}

      {submitSuccess && (
        <div className="flex items-start gap-2 rounded-[10px] border border-[#00A870]/40 bg-[#00A870]/10 px-3 py-2.5 text-xs font-bold text-[#00875F] dark:text-[#2EE6A6]">
          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{submitSuccess}</span>
        </div>
      )}

      {comboLegs.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-[10px] border border-dashed border-[var(--line)] py-10 text-center">
          <ComboDiamondIcon className="h-7 w-7 text-[var(--muted)]/55" />
          <div className="mt-2.5 text-xs font-semibold text-[var(--muted)]">
            No selections yet
          </div>
          <div className="mt-1 max-w-[200px] text-[11px] text-[var(--muted)]/80">
            Tap Yes or No on at least 2 different markets to build your combo.
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {/* Selected Legs List */}
          <div className={inDrawer ? 'max-h-[240px] space-y-2 overflow-y-auto pr-0.5' : 'space-y-2'}>
            {comboLegs.map((leg) => {
              const isSample = !leg.backendMarketId;
              return (
                <div
                  key={leg.selectionId}
                  className="flex items-start gap-2.5 rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] p-2.5"
                >
                  <NbaTeamBadge
                    teamCode={leg.teamCode}
                    logoSrc={leg.logoSrc}
                    logoPad={leg.logoPad}
                    color={leg.color}
                    size="sm"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[10px] font-medium text-[var(--muted)]">
                      {leg.eventTitle}
                    </div>
                    <div className="truncate text-xs font-extrabold text-[var(--text)]">
                      {leg.outcomeLabel}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded-[4px] px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-[0.04em] ${
                          leg.side === 'yes'
                            ? 'bg-[#00A870]/15 text-[#00875F] dark:text-[#2EE6A6]'
                            : 'bg-[var(--no-bg)] text-[var(--no)]'
                        }`}
                      >
                        {leg.side} · {leg.prob} RWF
                      </span>
                      {isSample && (
                        <span className="rounded-[4px] border border-[var(--line)] bg-[var(--field)] px-1.5 py-0.5 text-[9px] font-bold uppercase text-[var(--muted)]">
                          {translate(locale, 'badge.sampleData')}
                        </span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      onChangeComboLegs(comboLegs.filter((l) => l.selectionId !== leg.selectionId))
                    }
                    aria-label={`Remove ${leg.outcomeLabel}`}
                    className="rounded-[6px] p-1 text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--no)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold text-[var(--muted)]">
              {comboLegs.length} / {MAX_COMBO_LEGS} legs
            </span>
            <button
              type="button"
              onClick={() => {
                onChangeComboLegs([]);
                onClearError();
              }}
              className="font-bold text-[var(--muted)] hover:text-[var(--no)]"
            >
              Clear all
            </button>
          </div>

          {/* Contracts per leg input */}
          <div className="space-y-2 border-t border-[var(--line)]/70 pt-3">
            <div className="flex h-11 items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-transparent px-3 focus-within:border-[var(--muted)]">
              <span className="text-xs font-semibold text-[var(--muted)]">Contracts / leg</span>
              <input
                type="text"
                inputMode="numeric"
                aria-label="Contracts per leg"
                value={qtyStr}
                onChange={(e) => onChangeQtyStr(e.target.value.replace(/[^0-9]/g, ''))}
                className="w-20 bg-transparent text-right text-base font-extrabold tabular-nums text-[var(--text)] focus:outline-none"
              />
            </div>
            <div className="flex items-center justify-between gap-1">
              <div className="flex items-center gap-1">
                {PRESET_CONTRACTS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => onChangeQtyStr(String(preset))}
                    className={`rounded-[6px] px-2 py-0.5 text-[10px] font-bold tabular-nums transition-colors ${
                      qty === preset
                        ? 'bg-[var(--field)] text-[var(--text)]'
                        : 'text-[var(--muted)] hover:bg-[var(--field)]/60'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <span className="text-[10px] font-medium tabular-nums text-[var(--muted)]">
                {formatMoney(availableCash, locale)} avail
              </span>
            </div>

            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2">
              <select
                aria-label="Combo time in force"
                value={tif}
                onChange={(e) => onChangeTif(e.target.value as 'gtc' | 'ioc' | 'fok')}
                className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-2.5 text-[11px] font-bold text-[var(--text)] focus:outline-none"
              >
                <option value="gtc">Good &apos;til canceled</option>
                <option value="ioc">Immediate or cancel</option>
                <option value="fok">Fill or kill (FOK)</option>
              </select>
              <label
                className={`flex h-9 items-center gap-1.5 rounded-[8px] border border-[var(--line)] px-2.5 text-[11px] font-bold ${
                  tif === 'gtc'
                    ? 'cursor-pointer text-[var(--text)]'
                    : 'cursor-not-allowed text-[var(--muted)] opacity-55'
                }`}
              >
                <input
                  type="checkbox"
                  disabled={tif !== 'gtc'}
                  checked={tif === 'gtc' && postOnly}
                  onChange={(e) => onChangePostOnly(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[var(--primary)]"
                />
                <span>Post-only</span>
              </label>
            </div>
          </div>

          {/* Quote breakdown */}
          <div className="space-y-1.5 border-t border-[var(--line)]/70 pt-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[var(--muted)]">Combined chance</span>
              <span className="font-bold tabular-nums text-[var(--text)]">
                {combinedProbPct.toFixed(1)}% ({multiplier.toFixed(2)}x)
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[var(--muted)]">Est. fees</span>
              <span className="font-semibold tabular-nums text-[var(--text)]">
                {formatMoney(effectiveFees, locale)}
              </span>
            </div>
            <div className="flex items-center justify-between border-t border-[var(--line)]/60 pt-2">
              <span className="text-xs font-bold text-[var(--text)]">Total cost</span>
              <span className="text-base font-extrabold tabular-nums text-[var(--text)]">
                {formatMoney(effectiveTotalCost, locale)}
              </span>
            </div>
            <div className="flex items-center justify-between pt-0.5">
              <span className="text-[11px] font-medium text-[var(--muted)]">Est. max payout (if all legs win)</span>
              <span className="text-xs font-semibold tabular-nums text-[var(--muted)]">
                {formatMoney(effectiveMaxPayout, locale)}
              </span>
            </div>
          </div>

          {/* Validation messages */}
          {!signedIn && (
            <div className="rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2 text-[11px] font-semibold text-[var(--muted)]">
              Sign in to place a combo order.
            </div>
          )}
          {hasSampleLeg && (
            <div className="rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2 text-[11px] font-semibold text-[var(--muted)]">
              Remove Sample data legs to execute on the live orderbook.
            </div>
          )}
          {insufficientBalance && (
            <div className="rounded-[8px] bg-[var(--no-bg)] px-3 py-2 text-[11px] font-semibold text-[var(--no)]">
              Insufficient balance ({formatMoney(availableCash, locale)} available).
            </div>
          )}
          {submitError && (
            <div className="rounded-[8px] bg-[var(--no-bg)] px-3 py-2 text-[11px] font-semibold text-[var(--no)]">
              {submitError}
            </div>
          )}

          <button
            type="button"
            disabled={!canPlaceCombo}
            onClick={onPlaceCombo}
            className="flex h-11 w-full items-center justify-center gap-2 rounded-full bg-[#006B47] text-sm font-extrabold text-white transition-colors hover:bg-[#008256] disabled:cursor-not-allowed disabled:opacity-45"
          >
            {submitting ? (
              <span>Submitting combo...</span>
            ) : comboLegs.length < 2 ? (
              <span>Pick {2 - comboLegs.length} more market</span>
            ) : (
              <span>Place {comboLegs.length}-leg Combo</span>
            )}
          </button>
        </div>
      )}

      {/* Recent Placed Combos toggle */}
      {signedIn && recentCombos.length > 0 && (
        <div className="border-t border-[var(--line)]/70 pt-3">
          <button
            type="button"
            onClick={onToggleShowRecent}
            className="flex w-full items-center justify-between text-[11px] font-bold text-[var(--muted)] hover:text-[var(--text)]"
          >
            <span>Recent combos ({recentCombos.length})</span>
            <ChevronRight
              className={`h-3.5 w-3.5 transition-transform ${showRecent ? 'rotate-90' : ''}`}
            />
          </button>
          {showRecent && (
            <div className="mt-2 space-y-1.5">
              {recentCombos.map((c, idx) => (
                <div
                  key={String(c.id ?? idx)}
                  className="flex items-center justify-between rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-[11px]"
                >
                  <span className="font-bold text-[var(--text)]">
                    #{String(c.id ?? idx + 1)} · {String(c.leg_count ?? 0)} legs
                  </span>
                  <span className="font-semibold tabular-nums text-[var(--muted)]">
                    {formatMoney(Number(c.total_cost ?? 0) + Number(c.total_fee ?? 0), locale)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  </div>
);
