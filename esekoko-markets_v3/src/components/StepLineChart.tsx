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
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 460;
  const padLeft = showAxes ? 2 : 2;
  const padRight = showAxes ? 44 : 14;
  const padTop = 10;
  const padBottom = compact ? 10 : 24;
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
                x2={padLeft + innerW + 6}
                y1={y}
                y2={y}
                stroke="var(--line)"
                strokeWidth="1"
                strokeDasharray="2 3"
              />
              {showAxes && (
                <text
                  x={padLeft + innerW + 14}
                  y={y + 3.5}
                  fontSize="10.5"
                  fill="var(--muted)"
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
          return (
            <g key={s.id} style={{ opacity: isMuted ? 0.25 : 1, transition: 'opacity 180ms ease' }}>
              <path
                d={s.path}
                fill="none"
                stroke={s.color}
                strokeWidth="2"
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

        {/* Short X-axis date ticks matching Kalshi density */}
        {!compact && maxTs > minTs && (
          <>
            {[0, 0.28, 0.56, 0.85].map((ratio, idx) => {
              const ts = minTs + (maxTs - minTs) * ratio;
              const xPos = padLeft + innerW * ratio;
              return (
                <text
                  key={idx}
                  x={xPos}
                  y={height - 4}
                  fontSize="10.5"
                  fill="var(--muted)"
                  textAnchor={idx === 0 ? 'start' : 'middle'}
                  className="font-medium tabular-nums"
                >
                  {formatShortChartDate(ts, locale)}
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
