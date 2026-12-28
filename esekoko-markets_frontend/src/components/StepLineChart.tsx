import React, { useMemo, useRef, useState } from 'react';
import monthsRw from '../locales/months.rw.json';
import { formatKigaliDate, formatKigaliTime, type Locale } from '../i18n';
import type { PricePoint } from '../types';

export interface ChartSeries {
  id: string;
  label: string;
  color: string;
  points: PricePoint[];
}

interface StepLineChartProps {
  series: ChartSeries[];
  height?: number;
  locale: Locale;
  showAxes?: boolean;
  compact?: boolean;
  activeSeriesId?: string;
  showEndLabels?: boolean;
  xAxisFormat?: 'date' | 'time';
  strokeWidth?: number;
}

function formatShortChartDate(ts: number, locale: Locale): string {
  const date = new Date(ts);
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Kigali',
    day: 'numeric',
    month: 'numeric',
  }).formatToParts(date);
  const day = parts.find((p) => p.type === 'day')?.value ?? '';
  const monthIdx = Number(parts.find((p) => p.type === 'month')?.value ?? '1') - 1;
  if (locale === 'rw') {
    const m = (monthsRw[monthIdx] ?? '').slice(0, 3);
    return `${day} ${m}`;
  }
  return new Intl.DateTimeFormat(locale === 'fr' ? 'fr-FR' : 'en-US', {
    timeZone: 'Africa/Kigali',
    month: 'short',
    day: 'numeric',
  }).format(date);
}

function formatShortChartTime(ts: number): string {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Africa/Kigali',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(new Date(ts))
    .replace(' ', '')
    .toLowerCase();
}

function buildStepPath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 1; i < coords.length; i++) {
    const prev = coords[i - 1];
    const curr = coords[i];
    d += ` L ${curr.x.toFixed(1)} ${prev.y.toFixed(1)} L ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }
  // Short 6px horizontal tail so glowing endpoint dot never sits on a vertical edge
  const last = coords[coords.length - 1];
  d += ` L ${(last.x + 6).toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
}

export const StepLineChart: React.FC<StepLineChartProps> = ({
  series,
  height = 220,
  locale,
  showAxes = true,
  compact = false,
  activeSeriesId,
  showEndLabels = false,
  xAxisFormat = 'date',
  strokeWidth = 2,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = showEndLabels ? 640 : 460;
  const padLeft = 2;
  const padRight = showAxes ? (showEndLabels ? 98 : 44) : 14;
  const padTop = showEndLabels ? 16 : 10;
  const padBottom = compact ? 10 : 26;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const { minY, maxY, minTs, maxTs, gridLevels, computedSeries } = useMemo(() => {
    const allPoints = series.flatMap((s) => s.points);
    if (allPoints.length === 0) {
      return {
        minY: 0,
        maxY: 100,
        minTs: 0,
        maxTs: 1,
        gridLevels: [0, 25, 50, 75, 100],
        computedSeries: [],
      };
    }

    const vals = allPoints.map((p) => p.yes);
    const rawMin = Math.min(...vals);
    const rawMax = Math.max(...vals);
    const span = rawMax - rawMin;
    // Use clean 0..100 scale when multi-series or wide range, matching Kalshi's crisp 0/25/50/75/100% grid
    const useFullScale = series.length > 1 || span > 35;
    const yMin = useFullScale ? 0 : Math.max(0, Math.floor((rawMin - 10) / 10) * 10);
    const yMax = useFullScale ? 100 : Math.min(100, Math.ceil((rawMax + 10) / 10) * 10);

    const tMin = Math.min(...allPoints.map((p) => p.ts));
    const tMax = Math.max(...allPoints.map((p) => p.ts));
    const tSpan = Math.max(1, tMax - tMin);
    const ySpan = Math.max(10, yMax - yMin);

    const levels = useFullScale
      ? [0, 25, 50, 75, 100]
      : [yMin, Math.round(yMin + ySpan / 3), Math.round(yMin + (ySpan * 2) / 3), yMax];

    const mapped = series.map((s) => {
      const coords = s.points.map((p) => ({
        x: padLeft + ((p.ts - tMin) / tSpan) * innerW,
        y: padTop + (1 - (p.yes - yMin) / ySpan) * innerH,
        ts: p.ts,
        yes: p.yes,
      }));
      const tailLast = coords[coords.length - 1];
      return {
        ...s,
        coords,
        path: buildStepPath(coords),
        last: tailLast ? { ...tailLast, x: tailLast.x + 6 } : undefined,
      };
    });

    return {
      minY: yMin,
      maxY: yMax,
      minTs: tMin,
      maxTs: tMax,
      gridLevels: levels,
      computedSeries: mapped,
    };
  }, [series, innerW, innerH, padLeft, padTop]);

  const maxPoints = computedSeries[0]?.coords.length ?? 0;

  const endLabelPositions = useMemo(() => {
    if (!showEndLabels) return new Map<string, number>();
    const items = computedSeries
      .filter((s) => s.last && s.coords.length > 0)
      .map((s) => ({
        id: s.id,
        y: s.last!.y,
      }))
      .sort((a, b) => a.y - b.y);

    const minGap = 36;
    const minYBound = padTop + 10;
    const maxYBound = padTop + innerH - 12;

    for (let i = 1; i < items.length; i++) {
      if (items[i].y - items[i - 1].y < minGap) {
        items[i].y = items[i - 1].y + minGap;
      }
    }
    if (items.length > 0 && items[items.length - 1].y > maxYBound) {
      const overflow = items[items.length - 1].y - maxYBound;
      items[items.length - 1].y = maxYBound;
      for (let i = items.length - 2; i >= 0; i--) {
        items[i].y = Math.max(minYBound, Math.min(items[i].y - overflow * 0.5, items[i + 1].y - minGap));
      }
    }
    for (let i = 0; i < items.length; i++) {
      items[i].y = Math.max(minYBound, Math.min(maxYBound, items[i].y));
    }

    const map = new Map<string, number>();
    for (const it of items) map.set(it.id, it.y);
    return map;
  }, [showEndLabels, computedSeries, padTop, innerH]);

  const handlePointer = (clientX: number) => {
    if (!containerRef.current || maxPoints <= 1) return;
    const rect = containerRef.current.getBoundingClientRect();
    const relX = ((clientX - rect.left) / rect.width) * width;
    const clamped = Math.max(padLeft, Math.min(padLeft + innerW, relX));
    const ratio = (clamped - padLeft) / innerW;
    const idx = Math.round(ratio * (maxPoints - 1));
    setHoverIdx(Math.max(0, Math.min(maxPoints - 1, idx)));
  };

  const hoverPoint =
    hoverIdx !== null && computedSeries[0]?.coords[hoverIdx]
      ? computedSeries[0].coords[hoverIdx]
      : null;

  const ySpan = Math.max(10, maxY - minY);

  return (
    <div
      ref={containerRef}
      className="relative w-full select-none touch-none"
      onMouseMove={(e) => handlePointer(e.clientX)}
      onMouseLeave={() => setHoverIdx(null)}
      onTouchMove={(e) => {
        if (e.touches[0]) handlePointer(e.touches[0].clientX);
      }}
      onTouchEnd={() => setHoverIdx(null)}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto overflow-visible"
        role="img"
        aria-label="Step-line probability chart"
      >
        {/* Crisp dotted horizontal gridlines */}
        {gridLevels.map((lvl) => {
          const y = padTop + (1 - (lvl - minY) / ySpan) * innerH;
          return (
            <g key={lvl}>
              <line
                x1={padLeft}
                x2={padLeft + innerW + (showEndLabels ? 54 : 6)}
                y1={y}
                y2={y}
                stroke="var(--line)"
                strokeWidth="1"
                strokeDasharray="2 3"
              />
              {showAxes && (
                <text
                  x={width - 2}
                  y={y + 3.5}
                  fontSize="10.5"
                  fill="var(--muted)"
                  textAnchor="end"
                  className="font-medium tabular-nums"
                >
                  {lvl}%
                </text>
              )}
            </g>
          );
        })}

        {/* Step-line paths with glowing live endpoint dot */}
        {computedSeries.map((s) => {
          const isMuted = activeSeriesId && activeSeriesId !== s.id;
          const lastVal = s.coords[s.coords.length - 1]?.yes;
          const labelY = endLabelPositions.get(s.id) ?? s.last?.y ?? 0;
          return (
            <g key={s.id} style={{ opacity: isMuted ? 0.25 : 1, transition: 'opacity 180ms ease' }}>
              <path
                d={s.path}
                fill="none"
                stroke={s.color}
                strokeWidth={strokeWidth}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {s.last && hoverIdx === null && (
                <>
                  <circle
                    cx={s.last.x}
                    cy={s.last.y}
                    r="8"
                    fill={s.color}
                    opacity="0.24"
                  />
                  <circle
                    cx={s.last.x}
                    cy={s.last.y}
                    r="3.8"
                    fill={s.color}
                  />
                  {showEndLabels && typeof lastVal === 'number' && (
                    <g>
                      <text
                        x={s.last.x + 12}
                        y={labelY - 4}
                        fontSize="10.5"
                        fontWeight="800"
                        fill={s.color}
                        letterSpacing="0.04em"
                      >
                        {s.label}
                      </text>
                      <text
                        x={s.last.x + 12}
                        y={labelY + 12}
                        fontSize="17"
                        fontWeight="800"
                        fill={s.color}
                        className="tabular-nums"
                      >
                        {lastVal}%
                      </text>
                    </g>
                  )}
                </>
              )}
            </g>
          );
        })}

        {/* Hover crosshair */}
        {hoverPoint && (
          <g>
            <line
              x1={hoverPoint.x}
              x2={hoverPoint.x}
              y1={padTop}
              y2={padTop + innerH}
              stroke="var(--muted)"
              strokeWidth="1"
              strokeDasharray="3 3"
              opacity="0.7"
            />
            {computedSeries.map((s) => {
              const pt = s.coords[hoverIdx!];
              if (!pt) return null;
              return (
                <circle
                  key={s.id}
                  cx={pt.x}
                  cy={pt.y}
                  r="4.5"
                  fill={s.color}
                  stroke="var(--surface)"
                  strokeWidth="2"
                />
              );
            })}
          </g>
        )}

        {/* Short X-axis date/time ticks matching Kalshi density */}
        {!compact && maxTs > minTs && (
          <>
            {(showEndLabels ? [0, 0.25, 0.5, 0.75, 0.98] : [0, 0.28, 0.56, 0.85]).map((ratio, idx) => {
              const ts = minTs + (maxTs - minTs) * ratio;
              const xPos = padLeft + innerW * ratio;
              return (
                <text
                  key={idx}
                  x={xPos}
                  y={height - 4}
                  fontSize="10.5"
                  fill="var(--muted)"
                  textAnchor={idx === 0 ? 'start' : idx === 4 ? 'end' : 'middle'}
                  className="font-medium tabular-nums"
                >
                  {xAxisFormat === 'time' ? formatShortChartTime(ts) : formatShortChartDate(ts, locale)}
                </text>
              );
            })}
          </>
        )}
      </svg>

      {/* Hover Tooltip */}
      {hoverPoint && hoverIdx !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs shadow-sm"
          style={{
            left: `${Math.min(70, Math.max(2, ((hoverPoint.x - padLeft) / innerW) * 100))}%`,
            transform: 'translateY(-4px)',
          }}
        >
          <div className="mb-1 text-[10px] font-medium text-[var(--muted)]">
            {formatKigaliDate(hoverPoint.ts, locale)} · {formatKigaliTime(hoverPoint.ts)}
          </div>
          <div className="space-y-0.5">
            {computedSeries.map((s) => {
              const pt = s.coords[hoverIdx];
              if (!pt) return null;
              return (
                <div key={s.id} className="flex items-center justify-between gap-3">
                  <span className="flex items-center gap-1.5 text-[var(--text)]">
                    <span
                      className="inline-block h-2 w-2 rounded-full"
                      style={{ backgroundColor: s.color }}
                    />
                    <span className="max-w-[110px] truncate">{s.label}</span>
                  </span>
                  <span className="font-bold text-[var(--text)]">{pt.yes}%</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
