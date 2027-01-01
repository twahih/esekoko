import React, { useMemo } from 'react';
import type { Locale } from '../i18n';
import type { ExchangeState } from '../types';
import {
  isPredictionCardRenderable,
  mapCardToSplitControlData,
} from './predictionMath';
import {
  PredictionSplitControl,
  type GenericPredictionOutcome,
} from './PredictionSplitControl';
import type { DiscoveryPredictionCard, DiscoveryPredictionOption } from './types';

export { PredictionSplitControl } from './PredictionSplitControl';
export type {
  GenericPredictionOutcome,
  GenericPredictionPick,
  GenericPredictionStatus,
  PredictionSplitControlProps,
} from './PredictionSplitControl';

export interface PredictionCardProps {
  card: DiscoveryPredictionCard | null | undefined;
  locale: Locale;
  /** Live ExchangeState so odds and user's pick update immediately when the market moves. */
  exchangeState?: ExchangeState | null;
  /** Opens the EXISTING trade ticket with the selected market & side pre-selected. */
  onSelectOutcome?: (params: {
    card: DiscoveryPredictionCard;
    option: DiscoveryPredictionOption;
    marketId: string;
    side: 'yes' | 'no';
  }) => void;
  /** Opens the existing market page (e.g., when tapping "See all" on many-choice markets). */
  onOpenMarket?: (card: DiscoveryPredictionCard) => void;
  /** Legacy compatibility props (kept so callers compile cleanly while migrating). */
  requirePhoneVerification?: boolean;
  onVerifyPhone?: () => void;
  onConfirmOption?: (params: {
    card: DiscoveryPredictionCard;
    option: DiscoveryPredictionOption;
    qty: number;
    cost: number;
    possibleReturn: number;
    possibleLoss: number;
  }) => void | Promise<void>;
  nowEpochSeconds?: number;
  compact?: boolean;
  inlineFeed?: boolean;
}

/**
 * Thin adapter binding DiscoveryPredictionCard payloads + live ExchangeState prices
 * onto the single reusable generic `PredictionSplitControl`.
 */
export const PredictionCard: React.FC<PredictionCardProps> = ({
  card,
  locale,
  exchangeState,
  onSelectOutcome,
  onOpenMarket,
  nowEpochSeconds,
}) => {
  const renderable = isPredictionCardRenderable(card);

  const mapped = useMemo(() => {
    if (!renderable || !card) return null;
    return mapCardToSplitControlData(card, locale, exchangeState, nowEpochSeconds);
  }, [renderable, card, locale, exchangeState, nowEpochSeconds]);

  if (!renderable || !card || !mapped) {
    return null;
  }

  const handleSelect = (selected: GenericPredictionOutcome) => {
    const matchedOpt =
      card.options.find(
        (o) => String(o.market_id) === selected.marketId && o.side === selected.side
      ) ?? card.options[0];
    if (onSelectOutcome && matchedOpt) {
      onSelectOutcome({
        card,
        option: matchedOpt,
        marketId: selected.marketId,
        side: selected.side,
      });
      return;
    }
    onOpenMarket?.(card);
  };

  return (
    <PredictionSplitControl
      question={mapped.question}
      outcomes={mapped.outcomes}
      contextLine={mapped.contextLine || undefined}
      status={mapped.status}
      neutralPair={mapped.neutralPair}
      locale={locale}
      userPick={mapped.userPick}
      onSelectOutcome={handleSelect}
      onSeeAll={onOpenMarket ? () => onOpenMarket(card) : undefined}
      testId="prediction-card"
    />
  );
};
