import React, { useEffect, useRef } from 'react';
import { ChevronDown, MoreHorizontal, Settings } from 'lucide-react';
import { translate, type Locale } from '../../i18n';
import { ResponsivePopoverSheet } from '../mobile/ResponsivePopoverSheet';

export type UnifiedMarketSort =
  | 'start_time'
  | 'trending'
  | 'volatile'
  | 'new'
  | 'closing'
  | 'volume'
  | 'fifty'
  | 'movers';

export type MarketFrequencyFilter =
  | 'all'
  | '15m'
  | 'hourly'
  | 'daily'
  | 'weekly'
  | 'monthly'
  | 'quarterly'
  | 'annual';
export type MarketStatusFilter = 'all' | 'open' | 'closed';
export type ToolbarMenuId = 'sort' | 'frequency' | 'category' | 'more' | null;

interface RadioDotProps {
  active: boolean;
}

const RadioDot: React.FC<RadioDotProps> = ({ active }) => (
  <span
    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-full border ${
      active ? 'border-[var(--primary)]' : 'border-[var(--muted)]/50'
    }`}
  >
    {active && <span className="h-2 w-2 rounded-full bg-[var(--primary)]" />}
  </span>
);

interface ToggleSwitchProps {
  checked: boolean;
}

const ToggleSwitch: React.FC<ToggleSwitchProps> = ({ checked }) => (
  <span
    className={`flex h-5 w-9 shrink-0 items-center rounded-full p-0.5 transition-colors ${
      checked ? 'justify-end bg-[var(--primary)]' : 'justify-start bg-[var(--field)]'
    }`}
  >
    <span className="h-4 w-4 rounded-full bg-white shadow-sm" />
  </span>
);

export interface SortPopoverButtonProps {
  locale: Locale;
  sort: UnifiedMarketSort;
  reverseSort: boolean;
  includeStartTime?: boolean;
  open: boolean;
  align?: 'left' | 'right';
  onToggleOpen: () => void;
  onSelectSort: (value: UnifiedMarketSort) => void;
  onToggleReverse: () => void;
}

export const SortPopoverButton: React.FC<SortPopoverButtonProps> = ({
  locale,
  sort,
  reverseSort,
  includeStartTime = false,
  open,
  align = 'left',
  onToggleOpen,
  onSelectSort,
  onToggleReverse,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (window.innerWidth < 768) return;
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        onToggleOpen();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onToggleOpen();
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onToggleOpen]);

  const sortOptions: Array<{ value: UnifiedMarketSort; label: string }> = [
    ...(includeStartTime
      ? [{ value: 'start_time' as const, label: translate(locale, 'explorer.startTime') }]
      : []),
    { value: 'trending', label: translate(locale, 'explorer.trendingShort') },
    { value: 'volatile', label: translate(locale, 'explorer.volatile') },
    { value: 'new', label: translate(locale, 'explorer.new') },
    { value: 'closing', label: translate(locale, 'kalshi.closingSoon') },
    { value: 'volume', label: translate(locale, 'kalshi.highestVolume') },
    { value: 'fifty', label: translate(locale, 'explorer.fiftyFifty') },
  ];

  const currentSortLabel =
    sortOptions.find((o) => o.value === sort)?.label ??
    translate(locale, 'explorer.trendingShort');

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={onToggleOpen}
        className="inline-flex h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-[var(--line)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)] sm:h-9 sm:gap-1.5 sm:px-3.5"
      >
        <span>{currentSortLabel}</span>
        <ChevronDown className="h-3.5 w-3.5 text-[var(--muted)]" />
      </button>
      <ResponsivePopoverSheet
        open={open}
        onClose={onToggleOpen}
        title={translate(locale, 'explorer.trendingShort')}
        align={align}
        desktopWidthClass="w-56"
      >
        {sortOptions.map((opt) => {
          const active = sort === opt.value || (opt.value === 'volatile' && sort === 'movers');
          return (
            <button
              key={opt.value}
              type="button"
              role="menuitemradio"
              aria-checked={active}
              onClick={() => onSelectSort(opt.value)}
              className="flex h-11 w-full items-center gap-3 rounded-[8px] px-3 text-left text-sm font-semibold text-[var(--text)] hover:bg-[var(--field)] md:h-10"
            >
              <RadioDot active={active} />
              <span>{opt.label}</span>
            </button>
          );
        })}
        <div className="my-1 border-t border-[var(--line)]" />
        <button
          type="button"
          role="switch"
          aria-checked={reverseSort}
          onClick={onToggleReverse}
          className="flex h-11 w-full items-center justify-between rounded-[8px] px-3 text-left text-sm font-semibold text-[var(--text)] hover:bg-[var(--field)] md:h-10"
        >
          <span>{translate(locale, 'explorer.reverseSort')}</span>
          <ToggleSwitch checked={reverseSort} />
        </button>
      </ResponsivePopoverSheet>
    </div>
  );
};

export interface CategoryFilterToolbarProps {
  locale: Locale;
  sort: UnifiedMarketSort;
  reverseSort: boolean;
  frequencyFilter: MarketFrequencyFilter;
  statusFilter: MarketStatusFilter;
  listView: boolean;
  openMenu: ToolbarMenuId;
  quickChip?: {
    label: string;
    active: boolean;
    onClick: () => void;
  };
  extendedFrequency?: boolean;
  categoryFilter?: {
    value: string;
    allLabel: string;
    options: Array<{ value: string; label: string }>;
    onChange: (value: string) => void;
  };
  hideSports?: {
    checked: boolean;
    onToggle: () => void;
  };
  onSetOpenMenu: (menu: ToolbarMenuId) => void;
  onSelectSort: (value: UnifiedMarketSort) => void;
  onToggleReverseSort: () => void;
  onSelectFrequency: (value: MarketFrequencyFilter) => void;
  onSelectStatus: (value: MarketStatusFilter) => void;
  onToggleListView: () => void;
}

export const CategoryFilterToolbar: React.FC<CategoryFilterToolbarProps> = ({
  locale,
  sort,
  reverseSort,
  frequencyFilter,
  statusFilter,
  listView,
  openMenu,
  quickChip,
  extendedFrequency = false,
  categoryFilter,
  hideSports,
  onSetOpenMenu,
  onSelectSort,
  onToggleReverseSort,
  onSelectFrequency,
  onSelectStatus,
  onToggleListView,
}) => {
  const toolbarRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (openMenu !== 'frequency' && openMenu !== 'category' && openMenu !== 'more') return;
    const onPointerDown = (e: MouseEvent) => {
      if (window.innerWidth < 768) return;
      if (toolbarRef.current && !toolbarRef.current.contains(e.target as Node)) {
        onSetOpenMenu(null);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onSetOpenMenu(null);
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openMenu, onSetOpenMenu]);

  const frequencyOptions: Array<{ value: MarketFrequencyFilter; label: string }> = extendedFrequency
    ? [
        { value: 'all', label: translate(locale, 'explorer.freqAll') },
        { value: '15m', label: translate(locale, 'explorer.freq15m') },
        { value: 'hourly', label: translate(locale, 'explorer.freqHourly') },
        { value: 'daily', label: translate(locale, 'explorer.freqDaily') },
        { value: 'weekly', label: translate(locale, 'explorer.freqWeekly') },
        { value: 'monthly', label: translate(locale, 'explorer.freqMonthly') },
        { value: 'quarterly', label: translate(locale, 'explorer.freqQuarterly') },
        { value: 'annual', label: translate(locale, 'explorer.freqAnnually') },
      ]
    : [
        { value: 'all', label: translate(locale, 'explorer.allFrequencies') },
        { value: 'daily', label: translate(locale, 'explorer.freqDaily') },
        { value: 'weekly', label: translate(locale, 'explorer.freqWeekly') },
        { value: 'monthly', label: translate(locale, 'explorer.freqMonthly') },
        { value: 'annual', label: translate(locale, 'explorer.freqAnnual') },
      ];

  const currentFreqLabel =
    frequencyFilter === 'all'
      ? translate(locale, 'explorer.frequency')
      : frequencyOptions.find((o) => o.value === frequencyFilter)?.label ??
        translate(locale, 'explorer.frequency');

  const currentCatLabel =
    !categoryFilter || categoryFilter.value === 'all'
      ? categoryFilter?.allLabel ?? ''
      : categoryFilter.options.find((o) => o.value === categoryFilter.value)?.label ??
        categoryFilter.allLabel;

  return (
    <div
      ref={toolbarRef}
      className={`relative flex flex-nowrap items-center gap-1.5 sm:flex-wrap sm:gap-2`}
    >
      {quickChip && (
        <button
          type="button"
          onClick={quickChip.onClick}
          className={`inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-full border px-3 text-xs font-bold transition-colors sm:h-9 sm:px-3.5 ${
            quickChip.active
              ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
              : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--field)]'
          }`}
        >
          {quickChip.label}
        </button>
      )}

      <SortPopoverButton
        locale={locale}
        sort={sort}
        reverseSort={reverseSort}
        open={openMenu === 'sort'}
        align={quickChip ? 'left' : 'left'}
        onToggleOpen={() => onSetOpenMenu(openMenu === 'sort' ? null : 'sort')}
        onSelectSort={(val) => {
          onSelectSort(val);
          onSetOpenMenu(null);
        }}
        onToggleReverse={onToggleReverseSort}
      />

      {/* Frequency Popover */}
      <div className="relative">
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={openMenu === 'frequency'}
          onClick={() => onSetOpenMenu(openMenu === 'frequency' ? null : 'frequency')}
          className={`inline-flex h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 text-[11px] font-bold transition-colors sm:h-9 sm:gap-1.5 sm:px-3.5 sm:text-xs ${
            frequencyFilter !== 'all'
              ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
              : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--field)]'
          }`}
        >
          <span>{currentFreqLabel}</span>
          <ChevronDown className="h-3.5 w-3.5 text-[var(--muted)]" />
        </button>
        <ResponsivePopoverSheet
          open={openMenu === 'frequency'}
          onClose={() => onSetOpenMenu(null)}
          title={translate(locale, 'explorer.frequency')}
          align="right"
          desktopWidthClass="w-48"
        >
          {frequencyOptions.map((opt) => {
            const active = frequencyFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => {
                  onSelectFrequency(opt.value);
                  onSetOpenMenu(null);
                }}
                className="flex h-11 w-full items-center gap-3 rounded-[8px] px-3 text-left text-sm font-semibold text-[var(--text)] hover:bg-[var(--field)] md:h-10"
              >
                <RadioDot active={active} />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </ResponsivePopoverSheet>
      </div>

      {/* Category Filter Popover (Browse Markets) */}
      {categoryFilter && (
        <div className="relative">
          <button
            type="button"
            aria-haspopup="menu"
            aria-expanded={openMenu === 'category'}
            onClick={() => onSetOpenMenu(openMenu === 'category' ? null : 'category')}
            className={`inline-flex h-10 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 text-[11px] font-bold transition-colors sm:h-9 sm:gap-1.5 sm:px-3.5 sm:text-xs ${
              categoryFilter.value !== 'all'
                ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--field)]'
            }`}
          >
            <span className={categoryFilter.value === 'all' ? 'hidden sm:inline' : ''}>
              {currentCatLabel}
            </span>
            {categoryFilter.value === 'all' && (
              <span className="sm:hidden">Categories</span>
            )}
            <ChevronDown className="h-3.5 w-3.5 text-[var(--muted)]" />
          </button>
          <ResponsivePopoverSheet
            open={openMenu === 'category'}
            onClose={() => onSetOpenMenu(null)}
            title={categoryFilter.allLabel}
            align="right"
            desktopWidthClass="max-h-[360px] w-56 overflow-y-auto"
          >
            {[{ value: 'all', label: categoryFilter.allLabel }, ...categoryFilter.options].map(
              (opt) => {
                const active = categoryFilter.value === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="menuitemradio"
                    aria-checked={active}
                    onClick={() => {
                      categoryFilter.onChange(opt.value);
                      onSetOpenMenu(null);
                    }}
                    className="flex h-11 w-full items-center gap-3 rounded-[8px] px-3 text-left text-sm font-semibold text-[var(--text)] hover:bg-[var(--field)] md:h-10"
                  >
                    <RadioDot active={active} />
                    <span>{opt.label}</span>
                  </button>
                );
              },
            )}
          </ResponsivePopoverSheet>
        </div>
      )}

      {/* Display Options (...) Popover — Hide sports (optional) + List view + market status (no Prediction/Trader) */}
      <div className="relative">
        <button
          type="button"
          aria-label={translate(locale, 'explorer.displayOptions')}
          aria-haspopup="menu"
          aria-expanded={openMenu === 'more'}
          onClick={() => onSetOpenMenu(openMenu === 'more' ? null : 'more')}
          className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--text)] transition-colors hover:bg-[var(--field)] sm:h-9 sm:w-9"
        >
          <MoreHorizontal className="h-4 w-4" />
        </button>
        <ResponsivePopoverSheet
          open={openMenu === 'more'}
          onClose={() => onSetOpenMenu(null)}
          title={translate(locale, 'explorer.displayOptions')}
          align="right"
          desktopWidthClass="w-56"
        >
          {hideSports && (
            <button
              type="button"
              role="switch"
              aria-checked={hideSports.checked}
              onClick={hideSports.onToggle}
              className="flex h-11 w-full items-center justify-between rounded-[8px] px-3 text-left text-sm font-semibold text-[var(--text)] hover:bg-[var(--field)] md:h-10"
            >
              <span>{translate(locale, 'browse.hideSports')}</span>
              <ToggleSwitch checked={hideSports.checked} />
            </button>
          )}
          <button
            type="button"
            role="switch"
            aria-checked={listView}
            onClick={onToggleListView}
            className="flex h-11 w-full items-center justify-between rounded-[8px] px-3 text-left text-sm font-semibold text-[var(--text)] hover:bg-[var(--field)] md:h-10"
          >
            <span>{translate(locale, 'explorer.listView')}</span>
            <ToggleSwitch checked={listView} />
          </button>
          <div className="my-1 border-t border-[var(--line)]" />
          {(
            [
              { value: 'all', label: translate(locale, 'explorer.allMarkets') },
              { value: 'open', label: translate(locale, 'explorer.openMarkets') },
              { value: 'closed', label: translate(locale, 'explorer.closedMarkets') },
            ] as const
          ).map((opt) => {
            const active = statusFilter === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                onClick={() => onSelectStatus(opt.value)}
                className="flex h-11 w-full items-center gap-3 rounded-[8px] px-3 text-left text-sm font-semibold text-[var(--text)] hover:bg-[var(--field)] md:h-10"
              >
                <RadioDot active={active} />
                <span>{opt.label}</span>
              </button>
            );
          })}
        </ResponsivePopoverSheet>
      </div>
    </div>
  );
};

export interface StatusSettingsPopoverProps {
  locale: Locale;
  statusFilter: MarketStatusFilter;
  open: boolean;
  onToggleOpen: () => void;
  onSelectStatus: (value: MarketStatusFilter) => void;
}

export const StatusSettingsPopover: React.FC<StatusSettingsPopoverProps> = ({
  locale,
  statusFilter,
  open,
  onToggleOpen,
  onSelectStatus,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (window.innerWidth < 768) return;
      if (ref.current && !ref.current.contains(e.target as Node)) {
        onToggleOpen();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onToggleOpen();
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onToggleOpen]);

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label={translate(locale, 'explorer.displayOptions')}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={onToggleOpen}
        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--text)] transition-colors hover:bg-[var(--field)] sm:h-9 sm:w-9"
      >
        <Settings className="h-4 w-4" />
      </button>
      <ResponsivePopoverSheet
        open={open}
        onClose={onToggleOpen}
        title={translate(locale, 'explorer.displayOptions')}
        align="right"
        desktopWidthClass="w-60"
      >
        <div className="hidden px-3 py-2 text-[11px] font-extrabold uppercase tracking-[0.04em] text-[var(--muted)] md:block">
          {translate(locale, 'explorer.displayOptions')}
        </div>
        <div className="my-0.5 hidden border-t border-[var(--line)] md:block" />
        {(
          [
            { value: 'all', label: translate(locale, 'explorer.allMarkets') },
            { value: 'open', label: translate(locale, 'explorer.openMarkets') },
            { value: 'closed', label: translate(locale, 'explorer.closedMarkets') },
          ] as const
        ).map((opt) => {
          const active = statusFilter === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              role="menuitemradio"
              aria-checked={active}
              onClick={() => {
                onSelectStatus(opt.value);
                onToggleOpen();
              }}
              className="flex h-11 w-full items-center gap-3 rounded-[8px] px-3 text-left text-sm font-semibold text-[var(--text)] hover:bg-[var(--field)] md:h-10"
            >
              <RadioDot active={active} />
              <span>{opt.label}</span>
            </button>
          );
        })}
      </ResponsivePopoverSheet>
    </div>
  );
};
