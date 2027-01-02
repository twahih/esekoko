import React, { useMemo } from 'react';
import type { PortfolioChartPoint, PortfolioRange } from './portfolioTypes';

interface PortfolioValueChartProps {
  points: PortfolioChartPoint[];
  range: PortfolioRange;
  onRangeChange: (next: PortfolioRange) => void;
  positive: boolean;
  depositHint?: string;
  height?: number;
}

const RANGES: PortfolioRange[] = ['1D', '1W', '1M', 'All'];

export const PortfolioValueChart: React.FC<PortfolioValueChartProps> = ({
  points,
  range,
  onRangeChange,
  positive,
  depositHint,
  height = 112,
}) => {
  const stroke = positive ? '#00A870' : '#D92D20';
  const width = 340;
  const padY = 12;
  const padX = 4;

  const { linePath, endX, endY, depositMarkers } = useMemo(() => {
    const safe = points.length >= 2 ? points : [{ ts: 0, value: 0 }, { ts: 1, value: 0 }];
    const vals = safe.map((p) => p.value);
    let min = Math.min(...vals);
    let max = Math.max(...vals);
    if (max - min < 1) {
      min -= 1;
      max += 1;
    }
    const spanX = width - padX * 2;
    const spanY = height - padY * 2;
    const coords = safe.map((p, idx) => {
      const x = padX + (idx / (safe.length - 1)) * spanX;
      const y = padY + (1 - (p.value - min) / (max - min)) * spanY;
      return { x, y, point: p };
    });
    const d = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'}${c.x.toFixed(1)},${c.y.toFixed(1)}`)
      .join(' ');
    const last = coords[coords.length - 1];
    const markers = coords.filter((c) => c.point.isDeposit);
    return {
      linePath: d,
      endX: last.x,
      endY: last.y,
      depositMarkers: markers,
    };
  }, [points, height]);

  return (
    <div className="w-full">
      <div className="w-full overflow-hidden">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          preserveAspectRatio="none"
          className="h-[104px] w-full sm:h-[136px]"
          aria-hidden="true"
        >
          <path
            d={linePath}
            fill="none"
            stroke={stroke}
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          {depositMarkers.map((m, idx) => (
            <circle
              key={`dep-${idx}`}
              cx={m.x}
              cy={height - 4}
              r="3"
              fill="var(--muted)"
              opacity="0.55"
            />
          ))}
          <circle cx={endX} cy={endY} r="3.6" fill={stroke} />
        </svg>
      </div>

      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="grid flex-1 grid-cols-4 gap-1 sm:max-w-[260px]">
          {RANGES.map((r) => {
            const active = r === range;
            return (
              <button
                key={r}
                type="button"
                onClick={() => onRangeChange(r)}
                aria-pressed={active}
                className={`h-8 rounded-full text-xs font-bold transition-colors ${
                  active
                    ? 'bg-[var(--field)] text-[var(--text)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {r}
              </button>
            );
          })}
        </div>
        {depositMarkers.length > 0 && depositHint && (
          <span className="hidden text-[11px] text-[var(--muted)] sm:inline">{depositHint}</span>
        )}
      </div>
    </div>
  );
};
