import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink } from 'lucide-react';
import type { Locale } from '../i18n';
import { formatCleanAttribution, resolveSourceLogoSrc } from './mediaUrl';
import {
  cleanPublisherLabel,
  formatRelativeCat,
  getDiscoveryCopy,
} from './predictionMath';
import { SourceLogo } from './SourceLogo';
import type { DiscoveryContentItem } from './types';

export interface CarouselCopy {
  prev: string;
  next: string;
  swipeHint: (n: number) => string;
  goToSlide: (idx: number, total: number) => string;
  readSource: string;
}

export function getCarouselCopy(locale: Locale): CarouselCopy {
  if (locale === 'fr') {
    return {
      prev: 'Article précédent',
      next: 'Article suivant',
      swipeHint: (n: number) => `${n} sources`,
      goToSlide: (idx: number, total: number) => `Aller à la source ${idx} sur ${total}`,
      readSource: 'Lire la source',
    };
  }
  if (locale === 'rw') {
    return {
      prev: 'Inkuru ibanza',
      next: 'Inkuru ikurikira',
      swipeHint: (n: number) => `Amasoko ${n}`,
      goToSlide: (idx: number, total: number) => `Jya ku isoko rya ${idx} kuri ${total}`,
      readSource: 'Soma isoko',
    };
  }
  return {
    prev: 'Previous source',
    next: 'Next source',
    swipeHint: (n: number) => `${n} sources`,
    goToSlide: (idx: number, total: number) => `Go to source ${idx} of ${total}`,
    readSource: 'Read source',
  };
}

export interface SwipeableCardCarouselProps {
  slides: React.ReactNode[];
  slideKeys: (string | number)[];
  locale: Locale;
  testId: string;
  /** Reset back to slide 0 whenever this key changes (e.g. story/cluster id). */
  resetKey?: string | number;
  /** Optional class controlling the top offset of the pinned aspect-video overlay (e.g. 'top-[68px]'). */
  mediaOverlayTopClass?: string;
  /** Optional class for horizontal inset / rounding of the pinned overlay (e.g. 'rounded-[14px]'). */
  mediaOverlayClassName?: string;
  /** Whether to render the pinned media counter & desktop prev/next arrows. Defaults to true. */
  showMediaOverlay?: boolean;
  /** Optional class for the pagination dots row underneath the slides. */
  dotsClassName?: string;
  /** Optional class for the horizontal flex track (e.g. 'items-start' on variable-height detail cards). */
  trackClassName?: string;
  /** Callback invoked when the active slide index changes. */
  onActiveIndexChange?: (idx: number) => void;
}

/**
 * Reusable Instagram-style whole-card horizontal scroll-snap carousel.
 * - Native CSS scroll-snap for silky touch swiping and trackpad scrolling
 * - Pinned `1 / N` translucent pill & desktop prev/next arrows positioned over the media frame
 * - Centered clickable pagination dots underneath the swiped card
 * - Single-slide input renders cleanly with zero counter, arrows, or dots
 * - Marks itself `data-swipe-ignore="true"` so swiping never triggers outer tab swipes
 */
export const SwipeableCardCarousel: React.FC<SwipeableCardCarouselProps> = ({
  slides,
  slideKeys,
  locale,
  testId,
  resetKey,
  mediaOverlayTopClass = 'top-[68px]',
  mediaOverlayClassName = '',
  showMediaOverlay = true,
  dotsClassName = 'pb-3 pt-1',
  trackClassName = '',
  onActiveIndexChange,
}) => {
  const carouselCopy = getCarouselCopy(locale);
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const count = slides.length;

  useEffect(() => {
    setActiveIndex(0);
    if (scrollerRef.current) {
      scrollerRef.current.scrollLeft = 0;
    }
    onActiveIndexChange?.(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count, resetKey]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null && typeof window !== 'undefined') {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const handleScroll = useCallback(() => {
    if (typeof window === 'undefined') return;
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const el = scrollerRef.current;
      if (!el || el.clientWidth <= 0) return;
      const rawIdx = Math.round(el.scrollLeft / el.clientWidth);
      const clamped = Math.max(0, Math.min(count - 1, rawIdx));
      setActiveIndex((prev) => {
        if (prev !== clamped) {
          onActiveIndexChange?.(clamped);
          return clamped;
        }
        return prev;
      });
    });
  }, [count, onActiveIndexChange]);

  const scrollToIndex = useCallback(
    (idx: number) => {
      const clamped = Math.max(0, Math.min(count - 1, idx));
      setActiveIndex(clamped);
      onActiveIndexChange?.(clamped);
      const el = scrollerRef.current;
      if (!el) return;
      const width = el.clientWidth || 1;
      if (typeof el.scrollTo === 'function') {
        el.scrollTo({ left: clamped * width, behavior: 'smooth' });
      } else {
        el.scrollLeft = clamped * width;
      }
    },
    [count, onActiveIndexChange]
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === 'ArrowLeft' && activeIndex > 0) {
        e.preventDefault();
        scrollToIndex(activeIndex - 1);
      } else if (e.key === 'ArrowRight' && activeIndex < count - 1) {
        e.preventDefault();
        scrollToIndex(activeIndex + 1);
      }
    },
    [activeIndex, count, scrollToIndex]
  );

  if (count === 0) return null;

  // Single slide: render directly with zero carousel chrome, counter, arrows, or dots
  if (count === 1) {
    return <>{slides[0]}</>;
  }

  return (
    <div
      data-testid={testId}
      data-swipe-ignore="true"
      className="relative"
      onKeyDown={handleKeyDown}
    >
      {/* Pinned media-area overlay: `1 / N` counter + desktop prev/next arrows */}
      {showMediaOverlay && (
        <div
          className={`pointer-events-none absolute inset-x-0 z-20 aspect-video ${mediaOverlayTopClass} ${mediaOverlayClassName}`}
        >
          <span
            data-testid={`${testId}-counter`}
            aria-live="polite"
            className="absolute right-3 top-3 rounded-full bg-black/65 px-2.5 py-1 text-[11px] font-bold leading-none tracking-[0.02em] text-white backdrop-blur-sm tabular-nums"
          >
            {activeIndex + 1} / {count}
          </span>

          {activeIndex > 0 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                scrollToIndex(activeIndex - 1);
              }}
              aria-label={carouselCopy.prev}
              data-testid={`${testId}-prev`}
              className="pointer-events-auto absolute left-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/55 text-white shadow-md backdrop-blur-sm transition-all hover:bg-black/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] sm:flex"
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}

          {activeIndex < count - 1 && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                scrollToIndex(activeIndex + 1);
              }}
              aria-label={carouselCopy.next}
              data-testid={`${testId}-next`}
              className="pointer-events-auto absolute right-3 top-1/2 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-black/55 text-white shadow-md backdrop-blur-sm transition-all hover:bg-black/75 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] sm:flex"
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}
        </div>
      )}

      {/* Horizontal scroll-snap track (touch swipe + mouse trackpad) */}
      <div
        ref={scrollerRef}
        onScroll={handleScroll}
        data-swipe-ignore="true"
        data-testid={`${testId}-track`}
        className={`flex snap-x snap-mandatory overflow-x-auto scroll-smooth no-scrollbar ${trackClassName}`}
        style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x pan-y' }}
      >
        {slides.map((slide, idx) => (
          <div
            key={slideKeys[idx] ?? idx}
            data-testid={`${testId}-slide-${idx}`}
            className="w-full shrink-0 snap-start snap-always overflow-hidden"
          >
            {slide}
          </div>
        ))}
      </div>

      {/* Pagination dots ("where you are" indicator) centered underneath the swiped card */}
      <div
        className={`flex items-center justify-center gap-1.5 ${dotsClassName}`}
        role="tablist"
        aria-label={carouselCopy.swipeHint(count)}
      >
        {slideKeys.map((key, idx) => {
          const isActive = idx === activeIndex;
          return (
            <button
              key={`dot-${key}`}
              type="button"
              role="tab"
              aria-selected={isActive}
              aria-label={carouselCopy.goToSlide(idx + 1, count)}
              data-testid={`${testId}-dot-${idx}`}
              onClick={(e) => {
                e.stopPropagation();
                scrollToIndex(idx);
              }}
              className="group flex h-5 items-center justify-center px-0.5 focus-visible:outline-none"
            >
              <span
                className={`block h-1.5 rounded-full transition-all duration-200 ${
                  isActive
                    ? 'w-4 bg-[var(--primary)]'
                    : 'w-1.5 bg-[var(--muted)]/35 group-hover:bg-[var(--muted)]/60'
                }`}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
};

export interface ClusterArticlesCarouselProps {
  items: DiscoveryContentItem[];
  locale: Locale;
  variant?: 'feed' | 'detail';
  onOpenStory?: () => void;
  testId?: string;
}

/**
 * Compact standalone source-card carousel backed by SwipeableCardCarousel.
 * FeedItemCard and StoryDetailView now use SwipeableCardCarousel directly to make
 * the entire article card (header + image + headline + summary) swipeable.
 */
export const ClusterArticlesCarousel: React.FC<ClusterArticlesCarouselProps> = ({
  items,
  locale,
  variant = 'detail',
  onOpenStory,
  testId = 'cluster-articles-carousel',
}) => {
  const copy = getDiscoveryCopy(locale);

  if (items.length === 0) return null;

  const isFeed = variant === 'feed';

  const slides = items.map((item) => {
    const publisher = cleanPublisherLabel(item.publisher_name, item.item_type);
    const attribution = formatCleanAttribution(
      item.publisher_name,
      item.attribution_text,
      item.item_type
    );
    const logoUrl = resolveSourceLogoSrc(item.source_logo_url, item.data_source_id);
    const rel = formatRelativeCat(item.published_at, locale);
    const safeUrl =
      item.canonical_url && /^https?:\/\//i.test(item.canonical_url) ? item.canonical_url : null;

    if (isFeed) {
      return (
        <div
          className="flex min-h-[76px] w-full flex-col justify-between rounded-[12px] border border-[var(--line)] bg-[var(--field)]/60 px-3.5 py-2.5"
          onClick={(e) => {
            e.stopPropagation();
            if (!safeUrl) onOpenStory?.();
          }}
        >
          <div className="flex items-center justify-between gap-2 text-[11.5px] text-[var(--muted)]">
            <div className="flex min-w-0 items-center gap-1.5">
              <SourceLogo
                name={publisher}
                logoUrl={logoUrl}
                sourceId={item.data_source_id}
                size="xs"
              />
              <span className="truncate font-bold text-[var(--text)]">{publisher}</span>
            </div>
            {rel && <span className="shrink-0 whitespace-nowrap tabular-nums">{rel}</span>}
          </div>
          <div className="mt-1.5 flex items-end justify-between gap-2.5">
            <p className="line-clamp-2 min-w-0 flex-1 text-[13px] font-semibold leading-snug text-[var(--text)]">
              {item.title}
            </p>
            {safeUrl ? (
              <a
                href={safeUrl}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex min-h-[32px] shrink-0 items-center gap-1 text-[11.5px] font-bold text-[var(--primary)] hover:underline"
              >
                <span>{copy.readSource}</span>
                <ExternalLink className="h-3 w-3" />
              </a>
            ) : null}
          </div>
        </div>
      );
    }

    return (
      <div className="flex h-full w-full flex-col justify-between rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4">
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
            <div className="flex min-w-0 items-center gap-2">
              <SourceLogo
                name={publisher}
                logoUrl={logoUrl}
                sourceId={item.data_source_id}
                size="xs"
              />
              <span className="truncate font-bold text-[var(--text)]">{attribution}</span>
            </div>
            {rel && <span className="shrink-0 tabular-nums">{rel}</span>}
          </div>
          <h3 className="mt-2 text-[14.5px] font-bold leading-snug text-[var(--text)]">
            {item.title}
          </h3>
          {item.excerpt && (
            <p className="mt-1.5 line-clamp-3 text-[13.5px] leading-relaxed text-[var(--muted)]">
              {item.excerpt}
            </p>
          )}
        </div>
        {safeUrl && (
          <a
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-3 inline-flex min-h-[36px] w-fit items-center gap-1 text-xs font-bold text-[var(--primary)] hover:underline"
          >
            <span>{copy.readSource}</span>
            <ExternalLink className="h-3 w-3" />
          </a>
        )}
      </div>
    );
  });

  return (
    <SwipeableCardCarousel
      slides={slides}
      slideKeys={items.map((it) => it.id)}
      locale={locale}
      testId={testId}
      resetKey={items[0]?.id}
      showMediaOverlay={false}
      dotsClassName="mt-2"
    />
  );
};
