import React, { useMemo } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import type { Locale } from '../i18n';

export type GenericPredictionStatus =
  | 'open'
  | 'paused'
  | 'closed'
  | 'determined'
  | 'settled'
  | 'voided';

export interface GenericPredictionOutcome {
  id: string;
  label: string;
  /** Integer 0..100 probability, or null when no live price exists yet (never defaults to 50). */
  percentage: number | null;
  marketId: string;
  side: 'yes' | 'no';
  askPrice?: number | null;
}

export interface GenericPredictionPick {
  marketId: string;
  side: 'yes' | 'no';
  label: string;
  qty?: number;
}

export interface PredictionSplitControlProps {
  question: string;
  outcomes: GenericPredictionOutcome[];
  contextLine?: string;
  status: GenericPredictionStatus;
  /** When true (e.g., Yes/No markets), renders neutral balanced styling without biasing either side. */
  neutralPair?: boolean;
  locale: Locale;
  userPick?: GenericPredictionPick | null;
  onSelectOutcome?: (outcome: GenericPredictionOutcome) => void;
  onSeeAll?: () => void;
  testId?: string;
}

function getControlCopy(locale: Locale) {
  if (locale === 'fr') {
    return {
      noPrice: 'Pas encore de prix',
      seeAll: (n: number) => `Voir tout (${n})`,
      yourPick: (label: string, qty?: number) =>
        qty && qty > 0 ? `Votre choix : ${label} (${qty})` : `Votre choix : ${label}`,
      statusLabels: {
        open: '',
        paused: 'En pause',
        closed: 'Fermé',
        determined: 'Déterminé',
        settled: 'Réglé',
        voided: 'Annulé',
      } as Record<GenericPredictionStatus, string>,
    };
  }
  if (locale === 'rw') {
    return {
      noPrice: 'Nta giciro kiraboneka',
      seeAll: (n: number) => `Reba byose (${n})`,
      yourPick: (label: string, qty?: number) =>
        qty && qty > 0 ? `Icyo wahisemo: ${label} (${qty})` : `Icyo wahisemo: ${label}`,
      statusLabels: {
        open: '',
        paused: 'Bihagaze',
        closed: 'Bifunze',
        determined: 'Byemejwe',
        settled: 'Byarangiye',
        voided: 'Byahagaritswe',
      } as Record<GenericPredictionStatus, string>,
    };
  }
  return {
    noPrice: 'No price yet',
    seeAll: (n: number) => `See all (${n})`,
    yourPick: (label: string, qty?: number) =>
      qty && qty > 0 ? `Your pick: ${label} (${qty})` : `Your pick: ${label}`,
    statusLabels: {
      open: '',
      paused: 'Paused',
      closed: 'Closed',
      determined: 'Determined',
      settled: 'Settled',
      voided: 'Voided',
    } as Record<GenericPredictionStatus, string>,
  };
}

function clampPct(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/**
 * Single reusable, category-agnostic prediction control used everywhere:
 * Today, Story Detail, Watch, Following, and any future screen.
 *
 * - Sits inline under the post copy after a thin divider (no surrounding card box).
 * - 2 outcomes: proportional split pill with dual-layer clip-path text so labels remain
 *   crisp and readable at any split (including 5% / 95% where the fill edge crosses text).
 * - Neutral styling when `neutralPair` is true (Yes / No) so neither side looks "right".
 * - 3+ outcomes: proportional filled rows; >3 shows top 3 + "See all".
 */
export const PredictionSplitControl: React.FC<PredictionSplitControlProps> = ({
  question,
  outcomes,
  contextLine,
  status,
  neutralPair = false,
  locale,
  userPick,
  onSelectOutcome,
  onSeeAll,
  testId = 'prediction-card',
}) => {
  const copy = getControlCopy(locale);
  const isOpen = status === 'open';
  const statusLabel = copy.statusLabels[status] ?? '';

  const visibleRows = useMemo(() => {
    if (outcomes.length <= 3) return outcomes;
    return [...outcomes]
      .sort((a, b) => {
        const pa = clampPct(a.percentage) ?? -1;
        const pb = clampPct(b.percentage) ?? -1;
        return pb - pa;
      })
      .slice(0, 3);
  }, [outcomes]);

  if (!outcomes || outcomes.length === 0) return null;

  const isPicked = (opt: GenericPredictionOutcome) =>
    Boolean(userPick && userPick.marketId === opt.marketId && userPick.side === opt.side);

  const renderTwoOutcomePill = () => {
    const left = outcomes[0];
    const right = outcomes[1];
    const leftPct = clampPct(left.percentage);
    const rightPct = clampPct(right.percentage);
    const hasPrice = leftPct !== null && rightPct !== null;
    const fillPct = hasPrice ? Math.max(0, Math.min(100, leftPct)) : 0;
    const leftPicked = isPicked(left);
    const rightPicked = isPicked(right);

    const trackBgClass = neutralPair
      ? 'bg-[var(--field)] border border-[var(--line)]'
      : 'bg-[#1D2B25]';
    const fillBgClass = neutralPair ? 'bg-[var(--text)]/15' : 'bg-[#2EE6A6]';
    const rightTextClass = neutralPair ? 'text-[var(--text)]' : 'text-white';
    const rightPctClass = neutralPair ? 'text-[var(--muted)]' : 'text-[#2EE6A6]';
    const leftTextOnFillClass = neutralPair ? 'text-[var(--text)]' : 'text-[#051F15]';
    const leftPctOnFillClass = neutralPair ? 'text-[var(--text)]' : 'text-[#051F15]';
    const dividerClass = neutralPair ? 'bg-[var(--line)]' : 'bg-[#091510]/65';

    const renderLabels = (variant: 'dark' | 'onFill') => {
      const lText = variant === 'onFill' ? leftTextOnFillClass : rightTextClass;
      const lPct = variant === 'onFill' ? leftPctOnFillClass : rightPctClass;
      const rText = variant === 'onFill' ? leftTextOnFillClass : rightTextClass;
      const rPct = variant === 'onFill' ? leftPctOnFillClass : rightPctClass;

      return (
        <div className="pointer-events-none grid min-h-[60px] grid-cols-2 items-center gap-3 px-4 py-2.5 sm:px-5">
          <div className="min-w-0 text-left">
            <span className={`block break-words text-[13.5px] font-extrabold leading-[1.2] ${lText}`}>
              {left.label}
              {leftPicked && (
                <Check
                  className="ml-1 inline-block h-3.5 w-3.5 align-[-2px]"
                  strokeWidth={3}
                  aria-hidden="true"
                />
              )}
            </span>
            <span className={`mt-0.5 block text-[15px] font-extrabold tabular-nums leading-tight ${lPct}`}>
              {hasPrice ? `${leftPct}%` : copy.noPrice}
            </span>
          </div>

          <div className="min-w-0 text-right">
            <span className={`block break-words text-[13.5px] font-extrabold leading-[1.2] ${rText}`}>
              {rightPicked && (
                <Check
                  className="mr-1 inline-block h-3.5 w-3.5 align-[-2px]"
                  strokeWidth={3}
                  aria-hidden="true"
                />
              )}
              {right.label}
            </span>
            <span className={`mt-0.5 block text-[15px] font-extrabold tabular-nums leading-tight ${rPct}`}>
              {hasPrice ? `${rightPct}%` : copy.noPrice}
            </span>
          </div>
        </div>
      );
    };

    return (
      <div
        className={`relative mt-2.5 w-full overflow-hidden rounded-[28px] transition-opacity ${trackBgClass} ${
          isOpen ? '' : 'opacity-65'
        }`}
        role="group"
        aria-label={question}
        data-testid="prediction-split-pill"
        data-neutral={neutralPair ? 'true' : 'false'}
      >
        {/* Proportional fill bar */}
        {hasPrice && fillPct > 0 && (
          <div
            aria-hidden="true"
            data-testid="prediction-split-fill"
            className={`pointer-events-none absolute inset-y-0 left-0 transition-[width] duration-300 ease-out ${fillBgClass}`}
            style={{ width: `${fillPct}%` }}
          />
        )}

        {/* Crisp edge divider at exact split point */}
        {hasPrice && fillPct > 0 && fillPct < 100 && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-y-0 z-10 w-[2px] -translate-x-1/2 ${dividerClass}`}
            style={{ left: `${fillPct}%` }}
          />
        )}
        {!hasPrice && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-y-2 left-1/2 z-10 w-px -translate-x-1/2 bg-[var(--line)]"
          />
        )}

        {/* Base text layer (readable on dark/neutral track) */}
        <div className="relative z-10">{renderLabels('dark')}</div>

        {/* Clipped overlay text layer (readable on left fill, stays legible even across text edges) */}
        {hasPrice && fillPct > 0 && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-20"
            style={{ clipPath: `inset(0 ${100 - fillPct}% 0 0)` }}
          >
            {renderLabels('onFill')}
          </div>
        )}

        {/* Full-half interactive tap targets (>= 50% width, >= 60px tall, never cramped) */}
        <div className="absolute inset-0 z-30 grid grid-cols-2">
          {[left, right].map((opt, idx) => {
            const pct = idx === 0 ? leftPct : rightPct;
            const ariaPct = pct !== null ? `${pct}%` : copy.noPrice;
            return (
              <button
                key={opt.id}
                type="button"
                disabled={!isOpen}
                aria-label={`${opt.label}, ${ariaPct}`}
                aria-pressed={isPicked(opt)}
                data-testid={`prediction-option-${idx}`}
                onClick={(e) => {
                  e.stopPropagation();
                  if (isOpen) onSelectOutcome?.(opt);
                }}
                className="h-full w-full cursor-pointer bg-transparent transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--primary)] disabled:cursor-not-allowed"
              />
            );
          })}
        </div>
      </div>
    );
  };

  const renderMultiRows = () => {
    const hasMore = outcomes.length > 3;
    return (
      <div className="mt-2.5 space-y-2" role="group" aria-label={question} data-testid="prediction-multi-rows">
        {visibleRows.map((opt, idx) => {
          const pct = clampPct(opt.percentage);
          const hasPrice = pct !== null;
          const fillPct = hasPrice ? Math.max(0, Math.min(100, pct)) : 0;
          const picked = isPicked(opt);
          const ariaPct = hasPrice ? `${pct}%` : copy.noPrice;

          const rowContent = (variant: 'dark' | 'onFill') => {
            const textCls = variant === 'onFill' ? 'text-[#051F15]' : 'text-white';
            const pctCls = variant === 'onFill' ? 'text-[#051F15]' : 'text-[#2EE6A6]';
            return (
              <div className="pointer-events-none flex min-h-[46px] items-center justify-between gap-3 px-4 py-2">
                <span className={`min-w-0 flex-1 break-words text-left text-[13.5px] font-extrabold leading-snug ${textCls}`}>
                  {opt.label}
                  {picked && (
                    <Check
                      className="ml-1.5 inline-block h-3.5 w-3.5 align-[-2px]"
                      strokeWidth={3}
                      aria-hidden="true"
                    />
                  )}
                </span>
                <span className={`shrink-0 whitespace-nowrap text-[14.5px] font-extrabold tabular-nums ${pctCls}`}>
                  {hasPrice ? `${pct}%` : copy.noPrice}
                </span>
              </div>
            );
          };

          return (
            <button
              key={opt.id}
              type="button"
              disabled={!isOpen}
              aria-label={`${opt.label}, ${ariaPct}`}
              aria-pressed={picked}
              data-testid={`prediction-option-${idx}`}
              onClick={(e) => {
                e.stopPropagation();
                if (isOpen) onSelectOutcome?.(opt);
              }}
              className={`relative block w-full overflow-hidden rounded-[14px] bg-[#1D2B25] text-left transition-opacity focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${
                isOpen ? 'cursor-pointer hover:opacity-95 active:scale-[0.99]' : 'cursor-not-allowed opacity-65'
              }`}
            >
              {hasPrice && fillPct > 0 && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-y-0 left-0 bg-[#2EE6A6] transition-[width] duration-300 ease-out"
                  style={{ width: `${fillPct}%` }}
                />
              )}
              <div className="relative z-10">{rowContent('dark')}</div>
              {hasPrice && fillPct > 0 && (
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 z-20"
                  style={{ clipPath: `inset(0 ${100 - fillPct}% 0 0)` }}
                >
                  {rowContent('onFill')}
                </div>
              )}
            </button>
          );
        })}

        {hasMore && onSeeAll && (
          <button
            type="button"
            data-testid="prediction-see-all"
            onClick={(e) => {
              e.stopPropagation();
              onSeeAll();
            }}
            className="inline-flex min-h-[38px] items-center gap-1 pt-0.5 text-[13px] font-bold text-[var(--primary)] hover:underline focus-visible:outline-none focus-visible:underline"
          >
            <span>{copy.seeAll(outcomes.length)}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        )}
      </div>
    );
  };

  return (
    <div
      data-testid={testId}
      className="border-t border-[var(--line)] pt-3.5"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[15.5px] font-extrabold leading-snug tracking-[-0.02em] text-[var(--text)]">
          {question}
        </p>
        {!isOpen && statusLabel && (
          <span
            data-testid="prediction-status-label"
            className="shrink-0 text-[12px] font-bold text-[var(--muted)]"
          >
            {statusLabel}
          </span>
        )}
      </div>

      {outcomes.length === 2 ? renderTwoOutcomePill() : renderMultiRows()}

      {(contextLine || userPick) && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12.5px] leading-snug text-[var(--muted)]">
          {contextLine && <span>{contextLine}</span>}
          {userPick && (
            <span
              data-testid="prediction-user-pick"
              className="inline-flex items-center gap-1 font-bold text-[var(--primary)]"
            >
              <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={2.5} aria-hidden="true" />
              <span>{copy.yourPick(userPick.label, userPick.qty)}</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
};
