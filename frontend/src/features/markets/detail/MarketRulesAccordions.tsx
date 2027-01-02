import React from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, ChevronDown, Clock, ShieldCheck } from 'lucide-react';
import type { ExchangeServices } from '../../../api/services';
import type { MarketGovernanceDetail } from '../../../api/contracts';
import {
  formatKigaliDate,
  formatKigaliTime,
  formatPrice,
  translate,
  type Locale,
} from '../../../i18n';
import { PAYOUT } from '../../../shared/stateSelectors';
import type { Market, MarketEvent } from '../../../types';
import { getTimeZoneShortLabel } from '../../../utils/time';
import { LIFECYCLE_STEPS } from './detailHelpers';

export interface MarketRulesAccordionsProps {
  timelineRef: React.RefObject<HTMLDivElement | null>;
  locale: Locale;
  market: Market;
  rulesTargetMarket: Market;
  outcomeRows: Market[];
  resolvedEvent?: MarketEvent;
  governance: MarketGovernanceDetail | null;
  services?: ExchangeServices;
  activeStepIdx: number;
  rulesOpen: boolean;
  timelineOpen: boolean;
  disputeReason: string;
  onToggleRules: () => void;
  onToggleTimeline: () => void;
  onSelectRulesMarket: (marketId: string) => void;
  onDisputeReasonChange: (value: string) => void;
  onGovernanceUpdate: (next: MarketGovernanceDetail) => void;
  onNotify?: (msg: string) => void;
}

export const MarketRulesAccordions: React.FC<MarketRulesAccordionsProps> = ({
  timelineRef,
  locale,
  market,
  rulesTargetMarket,
  outcomeRows,
  resolvedEvent,
  governance,
  services,
  activeStepIdx,
  rulesOpen,
  timelineOpen,
  disputeReason,
  onToggleRules,
  onToggleTimeline,
  onSelectRulesMarket,
  onDisputeReasonChange,
  onGovernanceUpdate,
  onNotify,
}) => (
  <div ref={timelineRef} className="surface-crystal-static divide-y divide-[var(--line)] overflow-hidden rounded-[12px]">
    <div>
      <button
        type="button"
        onClick={onToggleRules}
        className="flex w-full items-center justify-between px-4 py-3.5 text-left"
      >
        <span className="flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
          <ShieldCheck className="h-4 w-4 text-[var(--primary)]" />
          <span>{translate(locale, 'market.rules')}</span>
        </span>
        <ChevronDown
          className={`h-4 w-4 text-[var(--muted)] transition-transform ${
            rulesOpen ? 'rotate-180' : ''
          }`}
        />
      </button>
      <AnimatePresence initial={false}>
        {rulesOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="overflow-hidden"
          >
            <div className="space-y-3 border-t border-[var(--line)]/60 px-4 pb-4 pt-3 text-sm">
              {outcomeRows.length > 1 && (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor="rules-outcome-select"
                    className="text-xs font-bold text-[var(--muted)]"
                  >
                    {translate(locale, 'kalshi.outcome')}
                  </label>
                  <select
                    id="rules-outcome-select"
                    value={rulesTargetMarket.id}
                    onChange={(e) => onSelectRulesMarket(e.target.value)}
                    className="h-8 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2.5 text-xs font-bold text-[var(--text)] focus:outline-none"
                  >
                    {outcomeRows.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.shortLabel ? o.shortLabel[locale] : o.title[locale]}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <p className="leading-relaxed text-[var(--text)]">
                {rulesTargetMarket.rules[locale]}
              </p>
              <p className="text-xs leading-relaxed text-[var(--muted)]">
                {translate(locale, 'market.rulesAuthNote')}
              </p>
              <dl className="grid grid-cols-1 gap-3 border-t border-[var(--line)]/60 pt-3 text-xs sm:grid-cols-2">
                <div>
                  <dt className="font-medium text-[var(--muted)]">
                    {translate(locale, 'market.source')}
                  </dt>
                  <dd className="mt-0.5 font-bold text-[var(--text)]">{rulesTargetMarket.source}</dd>
                </div>
                {rulesTargetMarket.period && (
                  <div>
                    <dt className="font-medium text-[var(--muted)]">Reporting period</dt>
                    <dd className="mt-0.5 font-bold text-[var(--text)]">{rulesTargetMarket.period}</dd>
                  </div>
                )}
                <div>
                  <dt className="font-medium text-[var(--muted)]">
                    {translate(locale, 'market.revisionPolicy')}
                  </dt>
                  <dd className="mt-0.5 text-[var(--text)]">{rulesTargetMarket.revisionPolicy}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="font-medium text-[var(--muted)]">
                    {translate(locale, 'market.cancelPolicy')}
                  </dt>
                  <dd className="mt-0.5 text-[var(--text)]">{rulesTargetMarket.cancellationPolicy}</dd>
                </div>
              </dl>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>

    <div>
      <button
        type="button"
        onClick={onToggleTimeline}
        className="flex w-full items-center justify-between px-4 py-3.5 text-left"
      >
        <span className="flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
          <Clock className="h-4 w-4 text-[var(--muted)]" />
          <span>{translate(locale, 'kalshi.timelinePayout')}</span>
        </span>
        <ChevronDown
          className={`h-4 w-4 text-[var(--muted)] transition-transform ${
            timelineOpen ? 'rotate-180' : ''
          }`}
        />
      </button>
      <AnimatePresence initial={false}>
        {timelineOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.16 }}
            className="overflow-hidden"
          >
            <div className="space-y-4 border-t border-[var(--line)]/60 px-4 pb-4 pt-3">
              <ol className="space-y-0">
                <li className="relative flex gap-3 pb-4">
                  <span
                    aria-hidden="true"
                    className="absolute bottom-0 left-[9px] top-5 w-[2px] bg-[var(--primary)]"
                  />
                  <span className="relative mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[var(--primary)] text-[var(--on-primary)]">
                    <Check className="h-3 w-3" strokeWidth={3} />
                  </span>
                  <div className="text-xs">
                    <div className="font-extrabold text-[var(--text)]">
                      {market.openAt ?? governance?.openAt
                        ? 'Market open'
                        : 'Market created (open time unset)'}
                    </div>
                    <div className="text-[var(--muted)]">
                      {(() => {
                        const openedTs = market.openAt ?? governance?.openAt;
                        if (openedTs) {
                          return `${formatKigaliDate(openedTs, locale)} · ${formatKigaliTime(openedTs)} ${getTimeZoneShortLabel(openedTs, 'Africa/Kigali')}`;
                        }
                        const createdTs = market.createdAt ?? governance?.createdAt;
                        return createdTs
                          ? `${formatKigaliDate(createdTs, locale)} · ${formatKigaliTime(createdTs)} ${getTimeZoneShortLabel(createdTs, 'Africa/Kigali')}`
                          : 'Open time not recorded';
                      })()}
                    </div>
                  </div>
                </li>
                <li className="relative flex gap-3 pb-4">
                  <span
                    aria-hidden="true"
                    className={`absolute bottom-0 left-[9px] top-5 w-[2px] ${
                      activeStepIdx >= 1 ? 'bg-[var(--primary)]' : 'bg-[var(--line)]'
                    }`}
                  />
                  <span
                    className={`relative mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                      activeStepIdx >= 1
                        ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                        : 'border-[var(--line)] bg-[var(--surface)]'
                    }`}
                  >
                    {activeStepIdx >= 1 ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                  </span>
                  <div className="text-xs">
                    <div className="font-extrabold text-[var(--text)]">Market closes</div>
                    <div className="text-[var(--muted)]">
                      {formatKigaliDate(market.closesAt, locale)} · {formatKigaliTime(market.closesAt)} {getTimeZoneShortLabel(market.closesAt, 'Africa/Kigali')}
                      {market.period ? ` · Period: ${market.period}` : ''}
                    </div>
                  </div>
                </li>
                {market.expectedPublicationAt ? (
                  <li className="relative flex gap-3 pb-4">
                    <span
                      aria-hidden="true"
                      className={`absolute bottom-0 left-[9px] top-5 w-[2px] ${
                        activeStepIdx >= 2 ? 'bg-[var(--primary)]' : 'bg-[var(--line)]'
                      }`}
                    />
                    <span
                      className={`relative mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                        activeStepIdx >= 2
                          ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                          : 'border-[var(--line)] bg-[var(--surface)]'
                      }`}
                    >
                      {activeStepIdx >= 2 ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                    </span>
                    <div className="text-xs">
                      <div className="font-extrabold text-[var(--text)]">
                        Expected result publication
                      </div>
                      <div className="text-[var(--muted)]">
                        {formatKigaliDate(market.expectedPublicationAt, locale)} · {formatKigaliTime(market.expectedPublicationAt)} {getTimeZoneShortLabel(market.expectedPublicationAt, 'Africa/Kigali')}
                      </div>
                    </div>
                  </li>
                ) : null}
                <li className="relative flex gap-3">
                  <span
                    className={`relative mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 ${
                      activeStepIdx >= 4
                        ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                        : 'border-[var(--line)] bg-[var(--surface)]'
                    }`}
                  >
                    {activeStepIdx >= 4 ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                  </span>
                  <div className="text-xs">
                    <div className="font-extrabold text-[var(--text)]">
                      Latest determination deadline
                    </div>
                    <div className="text-[var(--muted)]">
                      {formatKigaliDate(market.latestDeterminationAt, locale)} · {formatPrice(PAYOUT, locale)} per winning contract after settlement
                    </div>
                  </div>
                </li>
              </ol>

              <div className="border-t border-[var(--line)]/60 pt-3">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  {LIFECYCLE_STEPS.map((key, idx) => {
                    const active = idx === activeStepIdx;
                    const done = idx < activeStepIdx;
                    return (
                      <div key={key} className="space-y-1.5">
                        <div
                          className={`h-1.5 rounded-full ${
                            active || done ? 'bg-[var(--primary)]' : 'bg-[var(--line)]'
                          }`}
                        />
                        <div
                          className={`text-[11px] leading-tight ${
                            active
                              ? 'font-bold text-[var(--text)]'
                              : 'font-medium text-[var(--muted)]'
                          }`}
                        >
                          {translate(locale, key)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-[var(--line)]/60 pt-3 text-[11px] text-[var(--muted)]">
                {market.seriesCode && (
                  <span>
                    Series <strong className="text-[var(--text)]">{market.seriesCode}</strong>
                  </span>
                )}
                {resolvedEvent && (
                  <span>
                    Event <strong className="text-[var(--text)]">#{resolvedEvent.id}</strong>
                  </span>
                )}
                <span>
                  Contract <strong className="text-[var(--text)]">#{market.id}</strong>
                </span>
              </div>

              {governance?.determination && (
                <div className="space-y-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--field)]/50 p-3 text-xs">
                  <div className="font-bold text-[var(--text)]">
                    Determination ({governance.determination.outcome.toUpperCase()} ·{' '}
                    {governance.determination.status})
                  </div>
                  <div className="text-[var(--muted)]">
                    {governance.determination.observed_value}
                  </div>
                  {governance.determination.source_url && (
                    <div className="truncate text-[var(--primary)]">
                      {governance.determination.source_url}
                    </div>
                  )}
                </div>
              )}

              {services &&
                governance &&
                (governance.status === 'determined' || governance.status === 'disputed') &&
                (governance.canDispute === false ? (
                  <p className="pt-1 text-xs text-[var(--muted)]">
                    {governance.viewerDisputed
                      ? 'You have already filed a dispute for this market.'
                      : 'Only accounts that traded in this market can file a dispute during the dispute window.'}
                  </p>
                ) : (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      void services.core.fileDispute(market.id, disputeReason).then((res) => {
                        if (!res.ok) {
                          onNotify?.(res.error ?? 'Could not file dispute');
                          return;
                        }
                        onDisputeReasonChange('');
                        onNotify?.('Dispute filed for review.');
                        void services.core.getMarketDetail(market.id).then((d) => {
                          if (d.ok && d.data) onGovernanceUpdate(d.data);
                        });
                      });
                    }}
                    className="flex gap-2 pt-1"
                  >
                    <input
                      type="text"
                      value={disputeReason}
                      onChange={(e) => onDisputeReasonChange(e.target.value)}
                      placeholder="Dispute reason (min 10 chars)..."
                      className="h-9 flex-1 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)]"
                    />
                    <button
                      type="submit"
                      className="h-9 rounded-[8px] border border-[var(--line)] px-3 text-xs font-bold text-[var(--no-text)] hover:bg-[var(--field)]"
                    >
                      Dispute
                    </button>
                  </form>
                ))}

              {governance && governance.audit.length > 0 && (
                <div className="space-y-1 border-t border-[var(--line)] pt-3 text-[11px] text-[var(--muted)]">
                  <div className="font-bold text-[var(--text)]">Audit history</div>
                  {governance.audit.slice(0, 5).map((entry) => (
                    <div key={entry.id} className="flex items-center justify-between gap-2">
                      <span className="truncate">{entry.action}</span>
                      <span className="shrink-0 tabular-nums">
                        {formatKigaliDate(entry.created, locale)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  </div>
);
