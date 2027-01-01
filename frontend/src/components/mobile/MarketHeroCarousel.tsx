import React, { useRef, useState } from 'react';
import { formatPrice, formatVolumeContracts, translate, type Locale } from '../../i18n';
import type { ExchangeState, Market, Side } from '../../types';
import { getMarketPrices } from '../../utils/marketPricing';
import { CategoryIcon } from '../CategoryIcon';

export interface MarketHeroCarouselProps {
  state: ExchangeState;
  markets: Market[];
  locale: Locale;
  onOpenMarket: (market: Market) => void;
  onQuickTrade: (market: Market, side: Side) => void;
}

/**
 * Mobile horizontal peeking hero carousel for the Home ("For You") feed.
 * Always displays explicit Yes (blue) / No (red) text labels alongside color.
 */
export const MarketHeroCarousel: React.FC<MarketHeroCarouselProps> = ({
  state,
  markets,
  locale,
  onOpenMarket,
  onQuickTrade,
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);
  const items = markets.slice(0, 5);

  if (items.length === 0) return null;

  const handleScroll = () => {
    const el = scrollerRef.current;
    if (!el || el.clientWidth === 0) return;
    const cardWidth = el.scrollWidth / items.length;
    const idx = Math.min(items.length - 1, Math.max(0, Math.round(el.scrollLeft / cardWidth)));
    setActiveIndex(idx);
  };

  const yesWord = translate(locale, 'answer.yes');
  const noWord = translate(locale, 'answer.no');

  return (
    <section className="md:hidden" aria-label="Featured markets" data-testid="mobile-hero-carousel">
      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 no-scrollbar"
      >
        {items.map((m) => {
          const prices = getMarketPrices(state, m);
          const isLive = m.game?.status === 'live';
          return (
            <article
              key={m.id}
              onClick={() => onOpenMarket(m)}
              className="surface-crystal flex w-[86vw] max-w-[340px] shrink-0 snap-start flex-col justify-between gap-3 rounded-[16px] p-4"
            >
              <div className="flex items-start gap-3">
                <CategoryIcon category={m.category} size="md" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
                    {isLive ? (
                      <span className="inline-flex items-center gap-1 text-[#EF4444]">
                        <span className="h-1.5 w-1.5 rounded-full bg-[#EF4444]" />
                        LIVE
                      </span>
                    ) : (
                      <span className="truncate">{m.source}</span>
                    )}
                  </div>
                  <h2 className="mt-0.5 line-clamp-2 text-[16px] font-extrabold leading-snug tracking-[-0.015em] text-[var(--text)]">
                    {m.title[locale]}
                  </h2>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onQuickTrade(m, 'yes');
                  }}
                  className="flex h-11 items-center justify-center gap-1.5 rounded-full bg-[var(--yes-bg)] px-3 text-xs font-extrabold tabular-nums text-[var(--yes)] transition-transform active:scale-95"
                >
                  <span>{yesWord}</span>
                  <span>
                    {prices.bestYesAsk !== null ? formatPrice(prices.bestYesAsk, locale) : '—'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onQuickTrade(m, 'no');
                  }}
                  className="flex h-11 items-center justify-center gap-1.5 rounded-full bg-[var(--no-bg)] px-3 text-xs font-extrabold tabular-nums text-[var(--no-text)] transition-transform active:scale-95"
                >
                  <span>{noWord}</span>
                  <span>
                    {prices.bestNoAsk !== null ? formatPrice(prices.bestNoAsk, locale) : '—'}
                  </span>
                </button>
              </div>

              <div className="flex items-center justify-between text-[11px] font-semibold tabular-nums text-[var(--muted)]">
                <span>{formatVolumeContracts(m.volumeContracts, locale)}</span>
                {prices.chancePct !== null && <span>{prices.chancePct}%</span>}
              </div>
            </article>
          );
        })}
      </div>

      {items.length > 1 && (
        <div className="mt-1 flex items-center justify-center gap-1.5" aria-hidden="true">
          {items.map((m, idx) => (
            <span
              key={m.id}
              className={`h-1.5 rounded-full transition-all ${
                idx === activeIndex ? 'w-4 bg-[var(--primary)]' : 'w-1.5 bg-[var(--muted)]/35'
              }`}
            />
          ))}
        </div>
      )}
    </section>
  );
};
