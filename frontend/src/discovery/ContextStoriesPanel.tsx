import React, { useEffect, useState } from 'react';
import { ArrowRight, Newspaper } from 'lucide-react';
import type { ExchangeServices } from '../api/services';
import type { Locale } from '../i18n';
import { fetchDiscoveryContext } from './discoveryApi';
import { formatRelativeCat, getDiscoveryCopy, pickLocalizedText } from './predictionMath';
import type { DiscoveryStoryCluster } from './types';

export interface ContextStoriesPanelProps {
  services: ExchangeServices;
  locale: Locale;
  marketId?: string | number;
  eventId?: string | number;
  onOpenStory: (storyId: number) => void;
}

/**
 * Bidirectional Context panel embedded inside MarketDetailView and NbaGameDetailView.
 * Surfaces approved story clusters linked to the market/event without resetting trade ticket state.
 */
export const ContextStoriesPanel: React.FC<ContextStoriesPanelProps> = ({
  services,
  locale,
  marketId,
  eventId,
  onOpenStory,
}) => {
  const copy = getDiscoveryCopy(locale);
  const [stories, setStories] = useState<DiscoveryStoryCluster[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    if (services.core.kind !== 'backend') {
      setLoading(false);
      setStories([]);
      return;
    }
    setLoading(true);
    fetchDiscoveryContext(services.http, { marketId, eventId })
      .then((res) => {
        if (active) setStories(res.stories ?? []);
      })
      .catch(() => {
        if (active) setStories([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [services, marketId, eventId]);

  if (loading) {
    return (
      <div className="space-y-3 py-4" data-testid="context-stories-panel">
        <div className="h-16 animate-pulse rounded-[10px] bg-[var(--field)]" />
        <div className="h-16 animate-pulse rounded-[10px] bg-[var(--field)]" />
      </div>
    );
  }

  if (stories.length === 0) {
    return (
      <div
        className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 text-center"
        data-testid="context-stories-panel"
      >
        <Newspaper className="mx-auto h-6 w-6 text-[var(--muted)]" />
        <h4 className="mt-2 text-sm font-bold text-[var(--text)]">{copy.noStoriesTitle}</h4>
        <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">{copy.noStoriesBody}</p>
      </div>
    );
  }

  return (
    <div className="space-y-3" data-testid="context-stories-panel">
      {stories.map((story) => {
        const title = pickLocalizedText(locale, story.title_en, story.title_fr, story.title_rw);
        const summary = pickLocalizedText(
          locale,
          story.summary_en,
          story.summary_fr,
          story.summary_rw
        );
        return (
          <article
            key={story.id}
            className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-4 transition-colors hover:border-[var(--primary)]/45"
          >
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[var(--muted)]">
              <span>{story.category}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">
                {story.source_count} source{story.source_count === 1 ? '' : 's'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{formatRelativeCat(story.published_at, locale)}</span>
              {story.summary_origin === 'ai_assisted' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-[var(--primary)]">{copy.aiAssistedBadge}</span>
                </>
              )}
            </div>
            <h4 className="mt-1.5 text-[15px] font-extrabold leading-snug text-[var(--text)]">
              {title}
            </h4>
            {summary && (
              <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-[var(--muted)]">
                {summary}
              </p>
            )}
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={() => onOpenStory(story.id)}
                className="inline-flex min-h-[36px] items-center gap-1.5 text-xs font-bold text-[var(--primary)] hover:underline"
              >
                <span>{copy.openStory}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </article>
        );
      })}
    </div>
  );
};
