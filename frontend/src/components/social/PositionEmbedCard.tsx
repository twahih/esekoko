import React, { useState } from 'react';
import { CheckCircle2, Layers } from 'lucide-react';
import { formatMoney, formatNumber, type Locale } from '../../i18n';
import type { SocialComboCard, SocialPositionBadge } from '../../social/socialTypes';

function formatRwf(amount: number, locale: Locale = 'en'): string {
  return formatMoney(amount, locale);
}

/**
 * Safely renders plain text with clickable/highlighted @mentions without raw HTML.
 */
export const SafeMentionText: React.FC<{
  text: string;
  className?: string;
  onMentionClick?: (handle: string) => void;
}> = ({ text, className = '', onMentionClick }) => {
  const parts = text.split(/(@[A-Za-z0-9_.-]+)/g);
  return (
    <p className={`whitespace-pre-wrap break-words ${className}`}>
      {parts.map((part, idx) => {
        if (/^@[A-Za-z0-9_.-]+$/.test(part)) {
          const handle = part.slice(1);
          return onMentionClick ? (
            <button
              key={`${part}-${idx}`}
              type="button"
              onClick={() => onMentionClick(handle)}
              className="font-bold text-[#3B82F6] hover:underline dark:text-[#60A5FA]"
            >
              {part}
            </button>
          ) : (
            <span key={`${part}-${idx}`} className="font-bold text-[#3B82F6] dark:text-[#60A5FA]">
              {part}
            </span>
          );
        }
        return <React.Fragment key={idx}>{part}</React.Fragment>;
      })}
    </p>
  );
};

interface PositionBadgeButtonProps {
  badge: SocialPositionBadge;
  onClick?: (badge: SocialPositionBadge) => void;
  compact?: boolean;
}

/** Clickable inline position badge used in posts and live chat. */
export const PositionBadgeButton: React.FC<PositionBadgeButtonProps> = ({
  badge,
  onClick,
  compact = false,
}) => {
  const tone =
    badge.side === 'yes'
      ? 'bg-[#00A870]/15 text-[#00875F] dark:text-[#2EE6A6] hover:bg-[#00A870]/25'
      : 'bg-[#EF4444]/15 text-[#D92D20] dark:text-[#F87171] hover:bg-[#EF4444]/25';

  return (
    <button
      type="button"
      onClick={() => onClick?.(badge)}
      title="View position & market"
      className={`inline-flex max-w-[260px] cursor-pointer items-center truncate rounded-[6px] font-extrabold transition-colors ${
        compact ? 'px-2 py-0.5 text-[10px]' : 'px-2 py-0.5 text-[10px]'
      } ${tone}`}
    >
      {badge.label}
    </button>
  );
};

interface PositionEmbedCardProps {
  position: SocialPositionBadge;
  targetTitle?: string;
  locale?: Locale;
  onOpenMarket?: (marketId: string, label?: string) => void;
  onOpenTraderPositions?: () => void;
}

/**
 * Clickable single-position card inside a post (matches Screenshot 2 & Screenshot 7).
 */
export const PositionEmbedCard: React.FC<PositionEmbedCardProps> = ({
  position,
  targetTitle,
  locale = 'en',
  onOpenMarket,
  onOpenTraderPositions,
}) => {
  const payout =
    position.payoutRwf ??
    (position.contracts != null ? position.contracts * 100 : null);
  const cost = position.costRwf ?? null;
  const chance = typeof position.chancePct === 'number' && Number.isFinite(position.chancePct)
    ? Math.round(position.chancePct)
    : null;

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => (onOpenMarket ? onOpenMarket(position.marketId, position.label) : onOpenTraderPositions?.())}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          if (onOpenMarket) onOpenMarket(position.marketId, position.label);
          else onOpenTraderPositions?.();
        }
      }}
      className="group cursor-pointer rounded-[14px] border border-[var(--line)] bg-[var(--surface)] p-3.5 text-left transition-colors hover:border-[#00A870]/60 hover:bg-[var(--field)]/40"
    >
      <div className="flex items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
        <span className="truncate">{position.matchup || targetTitle || 'Esekoko Market'}</span>
        {onOpenTraderPositions && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenTraderPositions();
            }}
            className="shrink-0 font-bold text-[#00875F] hover:underline dark:text-[#2EE6A6]"
          >
            View positions
          </button>
        )}
      </div>

      <div className="mt-2 flex items-center gap-2.5">
        <span
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-extrabold ${
            position.side === 'yes'
              ? 'bg-[#00A870]/15 text-[#00875F] dark:text-[#2EE6A6]'
              : 'bg-[#EF4444]/15 text-[#D92D20] dark:text-[#F87171]'
          }`}
        >
          {position.side === 'yes' ? 'YES' : 'NO'}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-extrabold text-[var(--text)] group-hover:underline">
            {position.label}
          </div>
          <div className="text-[11px] text-[var(--muted)] tabular-nums">
            {chance !== null ? `${chance}% chance` : '— chance'}{payout ? ` · Pays ${formatRwf(payout, locale)}` : ''}
          </div>
        </div>
      </div>

      {(cost != null || position.contracts != null) && (
        <div className="mt-3 flex flex-wrap items-end justify-between gap-3 border-t border-[var(--line)]/60 pt-2.5 text-xs">
          <div>
            <div className="text-[10px] font-bold uppercase tracking-wide text-[var(--muted)]">
              Cost
            </div>
            <div className="font-extrabold tabular-nums text-[var(--text)]">
              {cost != null ? formatRwf(cost, locale) : `${formatNumber(position.contracts ?? 0, locale)} contracts`}
            </div>
          </div>
          {payout != null && (
            <div className="text-right">
              <div className="text-[10px] font-bold uppercase tracking-wide text-[var(--muted)]">
                Potential payout
              </div>
              <div className="font-extrabold tabular-nums text-[#00875F] dark:text-[#2EE6A6]">
                {formatRwf(payout, locale)}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

interface ComboEmbedCardProps {
  combo: SocialComboCard;
  variant?: 'feed' | 'profile';
  locale?: Locale;
  onOpenLeg?: (marketId: string, matchup: string) => void;
  onOpenComboProfile?: () => void;
}

/**
 * Clickable multi-leg combo card matching BOTH:
 * - Feed embed card (image_21f20621.png): "5 MARKETS COMBO", "5 of 5" green pill, Cost, Payout, 7.7X pill
 * - Profile Positions card (image_2f9d472a.png): "6 MARKETS COMBO", "$1,258.62 pays $11,387.88", leg league/matchup/%, "Show 6 markets"
 */
export const ComboEmbedCard: React.FC<ComboEmbedCardProps> = ({
  combo,
  variant = 'feed',
  locale = 'en',
  onOpenLeg,
  onOpenComboProfile,
}) => {
  const initialLimit = variant === 'profile' ? 2 : 3;
  const [expanded, setExpanded] = useState(false);
  const visibleLegs = expanded ? combo.legs : combo.legs.slice(0, initialLimit);
  const hiddenCount = Math.max(0, combo.legs.length - visibleLegs.length);

  if (variant === 'profile') {
    return (
      <div className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4 transition-colors hover:border-[#00A870]/45">
        <div className="flex items-start gap-3">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] border border-[var(--line)] bg-[var(--field)] text-[#00875F] dark:text-[#2EE6A6]">
            <Layers className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <div className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--muted)]">
              {combo.title}
            </div>
            <div className="mt-0.5 text-sm font-extrabold tabular-nums text-[var(--text)]">
              {formatRwf(combo.costRwf, locale)} pays {formatRwf(combo.payoutRwf, locale)}
            </div>
          </div>
        </div>

        <div className="mt-4 space-y-3.5">
          {visibleLegs.map((leg, i) => (
            <button
              key={`${combo.id}-${leg.marketId}-${i}`}
              type="button"
              onClick={() => onOpenLeg?.(leg.marketId, leg.matchup)}
              className="block w-full rounded-[10px] text-left transition-colors hover:bg-[var(--field)]/60 px-1.5 py-1 -mx-1.5"
            >
              <div className="text-[10px] font-bold uppercase tracking-wider text-[var(--muted)]">
                {leg.league}
              </div>
              <div className="mt-0.5 text-sm font-extrabold text-[var(--text)]">
                {leg.matchup}
              </div>
              <div className="mt-1 flex items-center justify-between gap-2 border-l-2 border-[var(--line)] pl-2.5 text-xs">
                <span className="text-[var(--muted)]">{leg.pickLabel}</span>
                <span className="font-bold tabular-nums text-[var(--muted)]">{leg.chancePct}%</span>
              </div>
            </button>
          ))}
        </div>

        {combo.legs.length > initialLimit && (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="mt-3.5 border-b border-dashed border-[var(--muted)] text-xs font-bold text-[var(--text)] hover:text-[#00875F] dark:hover:text-[#2EE6A6]"
          >
            {expanded ? 'Show fewer markets' : `Show ${combo.legs.length} markets`}
          </button>
        )}
      </div>
    );
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpenComboProfile?.()}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpenComboProfile?.();
        }
      }}
      className="cursor-pointer rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-4 text-left transition-colors hover:border-[#00A870]/60"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-extrabold uppercase tracking-wider text-[var(--text)]/90">
          {combo.title}
        </span>
        {combo.status === 'won' && combo.hitCount != null ? (
          <span className="inline-flex items-center gap-1 rounded-full bg-[#00A870]/18 px-2.5 py-0.5 text-[11px] font-extrabold text-[#00875F] dark:text-[#2EE6A6]">
            <CheckCircle2 className="h-3 w-3" />
            <span>
              {combo.hitCount} of {combo.legs.length}
            </span>
          </span>
        ) : (
          <span className="rounded-full bg-[var(--field)] px-2.5 py-0.5 text-[10px] font-bold text-[var(--muted)]">
            {combo.status.toUpperCase()}
          </span>
        )}
      </div>

      <div className="mt-3 space-y-2">
        {visibleLegs.map((leg, i) => (
          <button
            key={`${combo.id}-${leg.marketId}-${i}`}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              if (onOpenLeg) onOpenLeg(leg.marketId, leg.matchup);
              else onOpenComboProfile?.();
            }}
            className="flex w-full items-center gap-2 rounded-[8px] px-1 py-0.5 text-left text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]"
          >
            <CheckCircle2
              className={`h-3.5 w-3.5 shrink-0 ${
                leg.hit !== false
                  ? 'text-[#00875F] dark:text-[#2EE6A6]'
                  : 'text-[var(--muted)]'
              }`}
            />
            <span className="truncate">{leg.pickLabel}</span>
          </button>
        ))}
      </div>

      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setExpanded(true);
          }}
          className="mt-2 border-b border-dashed border-[var(--muted)] text-[11px] font-bold text-[var(--muted)] hover:text-[var(--text)]"
        >
          {hiddenCount} more market{hiddenCount > 1 ? 's' : ''}
        </button>
      )}
      {expanded && combo.legs.length > initialLimit && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setExpanded(false);
          }}
          className="mt-2 border-b border-dashed border-[var(--muted)] text-[11px] font-bold text-[var(--muted)] hover:text-[var(--text)]"
        >
          Show less
        </button>
      )}

      <div className="mt-4 flex flex-wrap items-end gap-6 border-t border-[var(--line)]/60 pt-3">
        <div>
          <div className="text-[10px] font-bold text-[var(--muted)]">Cost</div>
          <div className="text-sm font-extrabold tabular-nums text-[var(--text)]">
            {formatRwf(combo.costRwf, locale)}
          </div>
        </div>
        <div>
          <div className="text-[10px] font-bold text-[var(--muted)]">Payout</div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-extrabold tabular-nums text-[#00875F] dark:text-[#2EE6A6]">
              {formatRwf(combo.payoutRwf, locale)}
            </span>
            {combo.multiplierLabel && (
              <span className="rounded-full bg-[var(--field)] px-2 py-0.5 text-[10px] font-extrabold text-[var(--text)]">
                {combo.multiplierLabel}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
