import React, { useMemo, useRef, useState } from 'react';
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

function buildStepPath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 1; i < coords.length; i++) {
    const prev = coords[i - 1];
    const curr = coords[i];
    // Horizontal then vertical step line per BRAND.md
    d += ` L ${curr.x.toFixed(1)} ${prev.y.toFixed(1)} L ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }
  return d;
}

export const StepLineChart: React.FC<StepLineChartProps> = ({
  series,
  height = 200,
  locale,
  showAxes = true,
  compact = false,
  activeSeriesId,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const width = 560;
  const padLeft = showAxes ? 6 : 2;
  const padRight = showAxes ? 36 : 10;
  const padTop = 12;
  const padBottom = compact ? 10 : 22;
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
    const pad = Math.max(8, Math.round((rawMax - rawMin) * 0.2));
    const yMin = Math.max(0, Math.floor((rawMin - pad) / 10) * 10);
    const yMax = Math.min(100, Math.ceil((rawMax + pad) / 10) * 10);

    const tMin = Math.min(...allPoints.map((p) => p.ts));
    const tMax = Math.max(...allPoints.map((p) => p.ts));
    const tSpan = Math.max(1, tMax - tMin);
    const ySpan = Math.max(10, yMax - yMin);

    const steps = ySpan <= 30 ? 3 : 4;
    const levels: number[] = [];
    for (let i = 0; i <= steps; i++) {
      levels.push(Math.round(yMin + (ySpan / steps) * i));
    }

    const mapped = series.map((s) => {
      const coords = s.points.map((p) => ({
        x: padLeft + ((p.ts - tMin) / tSpan) * innerW,
        y: padTop + (1 - (p.yes - yMin) / ySpan) * innerH,
        ts: p.ts,
        yes: p.yes,
      }));
      return {
        ...s,
        coords,
        path: buildStepPath(coords),
        last: coords[coords.length - 1],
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
        {/* Faint horizontal gridlines per BRAND.md */}
        {gridLevels.map((lvl) => {
          const y = padTop + (1 - (lvl - minY) / ySpan) * innerH;
          return (
            <g key={lvl}>
              <line
                x1={padLeft}
                x2={padLeft + innerW}
                y1={y}
                y2={y}
                stroke="var(--line)"
                strokeWidth="1"
              />
              {showAxes && (
                <text
                  x={padLeft + innerW + 6}
                  y={y + 3.5}
                  fontSize="10"
                  fill="var(--muted)"
                  className="font-medium tabular-nums"
                >
                  {lvl}%
                </text>
              )}
            </g>
          );
        })}

        {/* Step-line paths (2px per BRAND.md) */}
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
                <circle
                  cx={s.last.x}
                  cy={s.last.y}
                  r="4"
                  fill={s.color}
                  stroke="var(--surface)"
                  strokeWidth="2"
                />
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

        {/* X-axis start / end date ticks */}
        {!compact && maxTs > minTs && (
          <>
            <text
              x={padLeft}
              y={height - 3}
              fontSize="10"
              fill="var(--muted)"
              className="font-medium"
            >
              {formatKigaliDate(minTs, locale)}
            </text>
            <text
              x={padLeft + innerW}
              y={height - 3}
              fontSize="10"
              fill="var(--muted)"
              textAnchor="end"
              className="font-medium"
            >
              {formatKigaliDate(maxTs, locale)}
            </text>
          </>
        )}
      </svg>

      {/* Hover Tooltip */}
      {hoverPoint && hoverIdx !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs shadow-sm"
          style={{
            left: `${Math.min(72, Math.max(2, ((hoverPoint.x - padLeft) / innerW) * 100))}%`,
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
