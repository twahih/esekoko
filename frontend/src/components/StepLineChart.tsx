import React, { useMemo, useRef, useState } from 'react';
import monthsRw from '../locales/months.rw.json';
import { formatKigaliDate, formatKigaliTime, type Locale } from '../i18n';
import type { PricePoint } from '../types';

export type ChartTimeframe = 'LIVE' | '1H' | '3H' | '6H' | '1D' | '1W' | '1M' | 'ALL';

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
  timeframe?: ChartTimeframe;
  strokeWidth?: number;
}

export interface ContinuousHistoryOptions {
  /** Shared left boundary timestamp (ms) across sibling series. */
  anchorStartMs?: number;
  /** Shared right boundary timestamp (ms), e.g. Date.now(). */
  anchorEndMs?: number;
  /** Current live implied price (1..99) reflected at anchorEndMs. */
  currentPrice?: number | null;
}

/**
 * Normalizes a price series to the requested calendar window ending at `anchorEndMs`
 * (or latest timestamp), anchors the left edge (never collapses to a single point),
 * and reflects the current live price at the right edge so step lines always span cleanly edge-to-edge.
 */
export function filterHistoryByTimeframe(
  points: PricePoint[],
  timeframe: ChartTimeframe,
  anchorEndOrOptions?: number | ContinuousHistoryOptions
): PricePoint[] {
  const opts: ContinuousHistoryOptions =
    typeof anchorEndOrOptions === 'number'
      ? { anchorEndMs: anchorEndOrOptions }
      : anchorEndOrOptions ?? {};

  const hasCurrentPrice =
    typeof opts.currentPrice === 'number' &&
    Number.isFinite(opts.currentPrice) &&
    opts.currentPrice > 0 &&
    opts.currentPrice < 100;
  const liveVal = hasCurrentPrice ? Math.round(opts.currentPrice!) : null;

  const sorted = [...points]
    .filter((p) => Number.isFinite(p.ts) && p.ts > 0 && Number.isFinite(p.yes))
    .sort((a, b) => a.ts - b.ts);

  const windowMs =
    timeframe === '1H'
      ? 3600_000
      : timeframe === '3H'
        ? 3 * 3600_000
        : timeframe === 'LIVE'
          ? 4 * 3600_000
          : timeframe === '6H'
            ? 6 * 3600_000
            : timeframe === '1D'
              ? 24 * 3600_000
              : timeframe === '1W'
                ? 7 * 24 * 3600_000
                : timeframe === '1M'
                  ? 30 * 24 * 3600_000
                  : 24 * 3600_000;

  if (sorted.length === 0) {
    if (liveVal === null) return [];
    const endTs =
      opts.anchorEndMs && Number.isFinite(opts.anchorEndMs) && opts.anchorEndMs > 0
        ? opts.anchorEndMs
        : Date.now();
    const startTs =
      timeframe === 'ALL' &&
      opts.anchorStartMs &&
      Number.isFinite(opts.anchorStartMs) &&
      opts.anchorStartMs > 0 &&
      opts.anchorStartMs < endTs - 300_000
        ? opts.anchorStartMs
        : endTs - windowMs;
    return [
      { ts: startTs, yes: liveVal },
      { ts: endTs, yes: liveVal },
    ];
  }

  const latest = sorted[sorted.length - 1];
  const earliest = sorted[0];
  const endTs = Math.max(
    latest.ts,
    opts.anchorEndMs && Number.isFinite(opts.anchorEndMs) && opts.anchorEndMs > 0
      ? opts.anchorEndMs
      : latest.ts
  );

  let startTs: number;
  if (timeframe === 'ALL') {
    const validAnchorStart =
      opts.anchorStartMs != null &&
      Number.isFinite(opts.anchorStartMs) &&
      opts.anchorStartMs > 0 &&
      opts.anchorStartMs < endTs;
    const candidateStart = validAnchorStart
      ? Math.min(opts.anchorStartMs!, earliest.ts)
      : earliest.ts;
    startTs = endTs - candidateStart >= 300_000 ? candidateStart : endTs - 3600_000;
  } else {
    startTs = endTs - windowMs;
  }

  const inWindow = sorted.filter((p) => p.ts >= startTs && p.ts <= endTs);

  let beforeStart: PricePoint | null = null;
  for (let i = sorted.length - 1; i >= 0; i--) {
    if (sorted[i].ts < startTs) {
      beforeStart = sorted[i];
      break;
    }
  }

  const firstVal = beforeStart?.yes ?? inWindow[0]?.yes ?? latest.yes;
  const endVal = liveVal ?? latest.yes;

  if (inWindow.length === 0) {
    return [
      { ts: startTs, yes: firstVal },
      { ts: endTs, yes: endVal },
    ];
  }

  const result: PricePoint[] = [];
  if (inWindow[0].ts > startTs) {
    result.push({ ts: startTs, yes: firstVal });
  }
  result.push(...inWindow);
  if (result[result.length - 1].ts < endTs) {
    result.push({ ts: endTs, yes: endVal });
  } else if (liveVal !== null && result[result.length - 1].yes !== liveVal) {
    result[result.length - 1] = { ts: endTs, yes: liveVal };
  }

  if (result.length === 1) {
    return [{ ts: endTs - 3600_000, yes: result[0].yes }, result[0]];
  }
  return result;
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

function computeNiceYAxis(rawMin: number, rawMax: number, multiSeries: boolean): {
  yMin: number;
  yMax: number;
  levels: number[];
} {
  const span = Math.max(4, rawMax - rawMin);
  // Generous vertical padding so lines sit cleanly inside the frame (never jammed on top/bottom)
  const pad = Math.max(4, Math.round(span * 0.18));
  const paddedMin = Math.max(0, rawMin - pad);
  const paddedMax = Math.min(100, rawMax + pad);
  const targetSpan = paddedMax - paddedMin;

  // Use clean full 0–100 grid only when span genuinely needs it
  if (targetSpan >= 68 || (multiSeries && targetSpan >= 58)) {
    return { yMin: 0, yMax: 100, levels: [0, 25, 50, 75, 100] };
  }

  // Pick Kalshi-style crisp step sizes (5, 10, 12, 15, 20, 25) aiming for 4–5 gridlines
  const candidates = [5, 10, 12, 15, 20, 25];
  let step = 25;
  for (const c of candidates) {
    if (targetSpan / c <= 4.4) {
      step = c;
      break;
    }
  }

  let yMin = Math.max(0, Math.floor(paddedMin / step) * step);
  let yMax = Math.min(100, Math.ceil(paddedMax / step) * step);

  if (yMax - yMin < step * 2) {
    yMin = Math.max(0, yMin - step);
    yMax = Math.min(100, yMax + step);
  }

  const levels: number[] = [];
  for (let v = yMin; v <= yMax; v += step) {
    levels.push(v);
  }
  if (levels[levels.length - 1] < yMax) {
    levels.push(yMax);
  }
  // Keep axis label count clean (4 to 6 labels max)
  if (levels.length > 6) {
    const stride = Math.ceil(levels.length / 5);
    const trimmed = levels.filter((_, idx) => idx % stride === 0 || idx === levels.length - 1);
    return { yMin, yMax: trimmed[trimmed.length - 1], levels: trimmed };
  }
  return { yMin, yMax, levels };
}

function buildStepPath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return '';
  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
  for (let i = 1; i < coords.length; i++) {
    const prev = coords[i - 1];
    const curr = coords[i];
    d += ` L ${curr.x.toFixed(1)} ${prev.y.toFixed(1)} L ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
  }
  if (coords.length === 1) {
    const last = coords[0];
    d += ` L ${(last.x + 6).toFixed(1)} ${last.y.toFixed(1)}`;
  }
  return d;
}

function getCoordAtTimestamp<T extends { ts: number }>(coords: T[], targetTs: number): T | undefined {
  if (coords.length === 0) return undefined;
  let match = coords[0];
  for (let i = 1; i < coords.length; i++) {
    if (coords[i].ts <= targetTs) {
      match = coords[i];
    } else {
      break;
    }
  }
  return match;
}

export const StepLineChart: React.FC<StepLineChartProps> = ({
  series,
  height = 240,
  locale,
  showAxes = true,
  compact = false,
  activeSeriesId,
  showEndLabels = false,
  xAxisFormat,
  timeframe = 'ALL',
  strokeWidth = 2,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [hoverTs, setHoverTs] = useState<number | null>(null);

  const width = showEndLabels ? 640 : 480;
  const padLeft = 2;
  const padRight = showAxes ? (showEndLabels ? 104 : 46) : 14;
  const padTop = showEndLabels ? 16 : 12;
  const padBottom = compact ? 10 : 28;
  const innerW = width - padLeft - padRight;
  const innerH = height - padTop - padBottom;

  const { minY, maxY, minTs, maxTs, gridLevels, computedSeries } = useMemo(() => {
    const allPoints = series.flatMap((s) => s.points);
    if (allPoints.length === 0) {
      return {
        minY: 0,
        maxY: 100,
        minTs: 0,
        maxTs: 0,
        gridLevels: [0, 25, 50, 75, 100],
        computedSeries: [],
      };
    }

    const vals = allPoints.map((p) => p.yes);
    const rawMin = Math.min(...vals);
    const rawMax = Math.max(...vals);
    const { yMin, yMax, levels } = computeNiceYAxis(rawMin, rawMax, series.length > 1);

    const tMin = Math.min(...allPoints.map((p) => p.ts));
    const tMax = Math.max(...allPoints.map((p) => p.ts));
    const tSpan = Math.max(1, tMax - tMin);
    const ySpan = Math.max(10, yMax - yMin);

    const mapped = series.map((s) => {
      const coords = s.points.map((p) => ({
        x: padLeft + ((p.ts - tMin) / tSpan) * innerW,
        y: padTop + (1 - (p.yes - yMin) / ySpan) * innerH,
        ts: p.ts,
        yes: p.yes,
      }));
      const tailLast = coords[coords.length - 1];
      const endX = coords.length === 1 && tailLast ? tailLast.x + 6 : tailLast?.x;
      return {
        ...s,
        coords,
        path: buildStepPath(coords),
        last: tailLast && endX !== undefined ? { ...tailLast, x: endX } : undefined,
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

  // Decide X-axis tick format from timeframe & actual elapsed span
  const effectiveXAxisFormat = useMemo<'date' | 'time'>(() => {
    if (xAxisFormat) return xAxisFormat;
    if (
      timeframe === 'LIVE' ||
      timeframe === '1H' ||
      timeframe === '3H' ||
      timeframe === '6H' ||
      timeframe === '1D'
    ) {
      return 'time';
    }
    const spanHours = (maxTs - minTs) / 3600_000;
    if (spanHours > 0 && spanHours <= 36) return 'time';
    return 'date';
  }, [xAxisFormat, timeframe, maxTs, minTs]);

  const maxPoints = useMemo(
    () => Math.max(0, ...computedSeries.map((s) => s.coords.length)),
    [computedSeries]
  );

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
    const minYBound = padTop + 12;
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
        items[i].y = Math.max(
          minYBound,
          Math.min(items[i].y - overflow * 0.5, items[i + 1].y - minGap)
        );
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
    if (!containerRef.current || maxPoints === 0 || maxTs <= minTs) return;
    const rect = containerRef.current.getBoundingClientRect();
    const relX = ((clientX - rect.left) / rect.width) * width;
    const clamped = Math.max(padLeft, Math.min(padLeft + innerW, relX));
    const ratio = (clamped - padLeft) / innerW;
    setHoverTs(minTs + ratio * (maxTs - minTs));
  };

  const hoverX =
    hoverTs !== null && maxTs > minTs
      ? padLeft + ((hoverTs - minTs) / (maxTs - minTs)) * innerW
      : null;

  const ySpan = Math.max(10, maxY - minY);
  const tickRatios = showEndLabels ? [0, 0.25, 0.5, 0.75, 0.98] : [0, 0.33, 0.66, 0.98];

  return (
    <div
      ref={containerRef}
      className="relative w-full select-none touch-none"
      onMouseMove={(e) => handlePointer(e.clientX)}
      onMouseLeave={() => setHoverTs(null)}
      onTouchMove={(e) => {
        if (e.touches[0]) handlePointer(e.touches[0].clientX);
      }}
      onTouchEnd={() => setHoverTs(null)}
    >
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-auto overflow-visible"
        role="img"
        aria-label="Step-line probability chart"
      >
        {/* Crisp dashed horizontal gridlines */}
        {gridLevels.map((lvl) => {
          const y = padTop + (1 - (lvl - minY) / ySpan) * innerH;
          return (
            <g key={lvl}>
              <line
                x1={padLeft}
                x2={padLeft + innerW + (showEndLabels ? 62 : 6)}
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

        {/* Step-line paths with live endpoint dot + Kalshi-style right-edge labels */}
        {computedSeries.map((s) => {
          const isMuted = activeSeriesId && activeSeriesId !== s.id;
          const lastVal = s.coords[s.coords.length - 1]?.yes;
          const labelY = endLabelPositions.get(s.id) ?? s.last?.y ?? 0;
          const shortTag = s.label.length > 8 ? `${s.label.slice(0, 7).trim()}…` : s.label;
          return (
            <g key={s.id} style={{ opacity: isMuted ? 0.35 : 1, transition: 'opacity 180ms ease' }}>
              <path
                d={s.path}
                fill="none"
                stroke={s.color}
                strokeWidth={isMuted ? Math.max(1.4, strokeWidth - 0.5) : strokeWidth}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {s.last && hoverTs === null && (
                <>
                  <circle
                    cx={s.last.x}
                    cy={s.last.y}
                    r="7.5"
                    fill={s.color}
                    opacity="0.2"
                  />
                  <circle cx={s.last.x} cy={s.last.y} r="3.6" fill={s.color} />
                  {showEndLabels && typeof lastVal === 'number' && (
                    <g>
                      <text
                        x={s.last.x + 10}
                        y={labelY - 4}
                        fontSize="10"
                        fontWeight="800"
                        fill={s.color}
                        letterSpacing="0.04em"
                      >
                        {shortTag.toUpperCase()}
                      </text>
                      <text
                        x={s.last.x + 10}
                        y={labelY + 12}
                        fontSize="16"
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

        {computedSeries.length === 0 && !compact && (
          <text
            x={padLeft + innerW / 2}
            y={padTop + innerH / 2 + 4}
            fontSize="12"
            fontWeight="600"
            fill="var(--muted)"
            textAnchor="middle"
          >
            No trades or quotes yet
          </text>
        )}

        {/* Hover crosshair */}
        {hoverTs !== null && hoverX !== null && (
          <g>
            <line
              x1={hoverX}
              x2={hoverX}
              y1={padTop}
              y2={padTop + innerH}
              stroke="var(--muted)"
              strokeWidth="1"
              strokeDasharray="3 3"
              opacity="0.7"
            />
            {computedSeries.map((s) => {
              const pt = getCoordAtTimestamp(s.coords, hoverTs);
              if (!pt) return null;
              return (
                <circle
                  key={s.id}
                  cx={hoverX}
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

        {/* Adaptive X-axis date/time ticks based on timeframe window */}
        {!compact && maxTs > minTs && (
          <>
            {tickRatios.map((ratio, idx) => {
              const ts = minTs + (maxTs - minTs) * ratio;
              const xPos = padLeft + innerW * ratio;
              const isLast = idx === tickRatios.length - 1;
              return (
                <text
                  key={idx}
                  x={xPos}
                  y={height - 4}
                  fontSize="10.5"
                  fill="var(--muted)"
                  textAnchor={idx === 0 ? 'start' : isLast ? 'end' : 'middle'}
                  className="font-medium tabular-nums"
                >
                  {effectiveXAxisFormat === 'time'
                    ? formatShortChartTime(ts)
                    : formatShortChartDate(ts, locale)}
                </text>
              );
            })}
          </>
        )}
      </svg>

      {/* Hover Tooltip */}
      {hoverTs !== null && hoverX !== null && (
        <div
          className="pointer-events-none absolute top-0 z-10 rounded-[10px] border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5 text-xs shadow-md"
          style={{
            left: `${Math.min(68, Math.max(2, ((hoverX - padLeft) / innerW) * 100))}%`,
            transform: 'translateY(-4px)',
          }}
        >
          <div className="mb-1 text-[10px] font-medium tabular-nums text-[var(--muted)]">
            {formatKigaliDate(hoverTs, locale)} · {formatKigaliTime(hoverTs)}
          </div>
          <div className="space-y-0.5">
            {computedSeries.map((s) => {
              const pt = getCoordAtTimestamp(s.coords, hoverTs);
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
                  <span className="font-bold tabular-nums text-[var(--text)]">{pt.yes}%</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
