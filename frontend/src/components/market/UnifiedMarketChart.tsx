import React from 'react';
import {
  StepLineChart,
  type ChartSeries,
  type ChartTimeframe,
} from '../StepLineChart';
import type { Locale } from '../../i18n';

export interface UnifiedChartLegendItem {
  id: string;
  label: string;
  value: number | null;
  delta?: number;
  color: string;
}

export interface UnifiedMarketChartProps {
  series: ChartSeries[];
  legendItems: UnifiedChartLegendItem[];
  locale: Locale;
  timeframe: ChartTimeframe;
  timeframes: readonly ChartTimeframe[];
  onChangeTimeframe: (tf: ChartTimeframe) => void;
  volumeContent: React.ReactNode;
  height?: number;
  strokeWidth?: number;
}

/**
 * NBA/Kalshi-style unified step-line chart used consistently across NBA,
 * Rwanda Premier League, and all other focused market categories.
 * Intentionally keeps every series at full opacity (no outcome-click muting).
 */
export const UnifiedMarketChart: React.FC<UnifiedMarketChartProps> = ({
  series,
  legendItems,
  locale,
  timeframe,
  timeframes,
  onChangeTimeframe,
  volumeContent,
  height = 220,
  strokeWidth = 2,
}) => {
  return (
    <div className="border-t border-[var(--line)]/80 pt-3.5">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          {legendItems.map((item) => (
            <div key={item.id} className="inline-flex items-baseline gap-1.5 tabular-nums">
              <span
                className="h-2 w-2 shrink-0 self-center rounded-full"
                style={{ backgroundColor: item.color }}
              />
              <span className="text-xs font-bold text-[var(--muted)]">{item.label}</span>
              <span className="text-sm font-extrabold text-[var(--text)]">
                {item.value !== null ? `${item.value}%` : '—'}
              </span>
              {typeof item.delta === 'number' && item.delta !== 0 && (
                <span
                  className={`text-[11px] font-extrabold ${
                    item.delta > 0
                      ? 'text-[#00875F] dark:text-[#2EE6A6]'
                      : 'text-[#D92D20] dark:text-[#F87171]'
                  }`}
                >
                  {item.delta > 0 ? `▲ ${item.delta}` : `▼ ${Math.abs(item.delta)}`} pts
                </span>
              )}
            </div>
          ))}
        </div>
        <span className="text-base font-extrabold tracking-[-0.03em] text-[var(--muted)]/80">
          esekoko
        </span>
      </div>

      <StepLineChart
        series={series}
        height={height}
        locale={locale}
        showAxes
        showEndLabels
        timeframe={timeframe}
        strokeWidth={strokeWidth}
      />

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 pb-1">
        <span className="text-xs font-semibold tabular-nums text-[var(--muted)]">
          {volumeContent}
        </span>
        <div className="flex items-center gap-1">
          {timeframes.map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => onChangeTimeframe(tf)}
              className={`rounded-[6px] px-2.5 py-1 text-[11px] font-extrabold transition-colors ${
                timeframe === tf
                  ? 'bg-[var(--field)] text-[var(--text)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {tf}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
