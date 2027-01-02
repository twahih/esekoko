import React, { useRef } from 'react';
import { ChevronRight, Users } from 'lucide-react';
import { formatMoney, formatVolumeContracts, type Locale } from '../../i18n';
import type { NbaComboLeg } from '../../sports/nbaTypes';
import { ComboDiamondIcon } from '../../components/ComboLaunchButton';
import {
  CATEGORY_TABS,
  type BuilderCategoryId,
  type FeaturedComboIdea,
} from './types';

export interface ComboCategoryStripProps {
  activeCategory: BuilderCategoryId;
  onSelectCategory: (id: BuilderCategoryId) => void;
}

export const ComboCategoryStrip: React.FC<ComboCategoryStripProps> = ({
  activeCategory,
  onSelectCategory,
}) => {
  const catScrollRef = useRef<HTMLDivElement>(null);

  return (
    <div className="border-b border-[var(--line)]/70">
      <div className="relative mx-auto flex max-w-[1260px] items-center px-4 sm:px-6">
        <div
          ref={catScrollRef}
          className="no-scrollbar flex flex-1 items-center gap-1 overflow-x-auto py-3 sm:justify-center sm:gap-2"
        >
          {CATEGORY_TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeCategory === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onSelectCategory(tab.id)}
                className={`relative flex min-w-[74px] shrink-0 flex-col items-center gap-1.5 rounded-[10px] px-3 py-2 text-[11px] font-bold transition-colors ${
                  active
                    ? 'bg-[var(--field)] text-[var(--text)]'
                    : 'text-[var(--muted)] hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
                }`}
              >
                <Icon
                  className={`h-4 w-4 ${active ? 'text-[#00A870]' : 'text-current'}`}
                />
                <span className="whitespace-nowrap">{tab.label}</span>
                {active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-[#00A870]"
                  />
                )}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          aria-label="Scroll categories right"
          onClick={() => catScrollRef.current?.scrollBy({ left: 220, behavior: 'smooth' })}
          className="ml-1 hidden h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)] sm:flex lg:hidden"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
};

export interface FeaturedCombosStripProps {
  ideas: FeaturedComboIdea[];
  locale: Locale;
  onApplyIdea: (legs: NbaComboLeg[]) => void;
}

export const FeaturedCombosStrip: React.FC<FeaturedCombosStripProps> = ({
  ideas,
  locale,
  onApplyIdea,
}) => {
  if (ideas.length === 0) return null;

  return (
    <div className="no-scrollbar flex gap-3 overflow-x-auto pb-1">
      {ideas.map((idea) => (
        <button
          key={idea.id}
          type="button"
          onClick={() => onApplyIdea(idea.legs)}
          className="min-w-[280px] flex-1 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-3.5 text-left transition-colors hover:border-[#00A870]/60"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-7 w-7 items-center justify-center rounded-[7px] border border-[var(--line)] bg-[var(--surface-subtle)] text-[#00A870]">
                <ComboDiamondIcon className="h-3.5 w-3.5" />
              </span>
              <div>
                <div className="text-xs font-extrabold text-[var(--text)]">
                  {formatMoney(idea.stakeRwf, locale)} pays{' '}
                  <span className="text-[#00A870]">
                    {formatMoney(idea.payoutRwf, locale)}
                  </span>
                </div>
                <div className="text-[10px] font-medium text-[var(--muted)]">
                  {idea.label}
                </div>
              </div>
            </div>
          </div>
          <div className="mt-2.5 space-y-0.5 border-t border-[var(--line)]/60 pt-2 text-[11px] font-semibold text-[var(--text)]/90">
            {idea.legs.map((l) => (
              <div key={l.selectionId} className="truncate">
                <span className="uppercase text-[var(--muted)]">{l.side}</span> ·{' '}
                {l.outcomeLabel}
              </div>
            ))}
          </div>
          <div className="mt-2 flex items-center justify-between text-[10px] font-medium text-[var(--muted)]">
            <span className="tabular-nums">
              {formatVolumeContracts(idea.volume, locale)}
            </span>
            <span className="inline-flex items-center gap-1">
              <Users className="h-3 w-3" />
              {idea.legs.length} legs
            </span>
          </div>
        </button>
      ))}
    </div>
  );
};
