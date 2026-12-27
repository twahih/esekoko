import { useQueries } from "@tanstack/react-query";
import type { Market } from "@/lib/api";
import { getMarket } from "@/lib/api";
import { localizedMarketTitle, useI18n } from "@/i18n";

export interface PriceSeries {
  id: number;
  label: string;
  points: [number, number][];
}

function linePath(points: [number, number][], width: number, height: number) {
  if (!points.length) return "";
  const x = (index: number) => 8 + (index / Math.max(1, points.length - 1)) * (width - 16);
  const y = (price: number) => 8 + ((100 - price) / 100) * (height - 16);
  return points.reduce((path, point, index) => {
    if (index === 0) return `M ${x(index)} ${y(point[1])}`;
    return `${path} H ${x(index)} V ${y(point[1])}`;
  }, "");
}

export function PriceChart({
  series,
  label,
  compact = false,
}: {
  series: PriceSeries[];
  label: string;
  compact?: boolean;
}) {
  const { t } = useI18n();
  const width = 720;
  const height = compact ? 170 : 280;
  const visibleSeries = series.filter((item) => item.points.length > 0);

  if (!visibleSeries.length) {
    return <div className="chart-empty">{t("market.historyEmpty")}</div>;
  }

  return (
    <div className={`chart-wrap${compact ? " chart-wrap-compact" : ""}`}>
      <svg
        className="price-chart"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={label}
        preserveAspectRatio="none"
      >
        {[25, 50, 75].map((price) => {
          const y = 8 + ((100 - price) / 100) * (height - 16);
          return (
            <line
              key={price}
              x1="8"
              x2={width - 8}
              y1={y}
              y2={y}
              className="chart-grid"
            />
          );
        })}
        {visibleSeries.map((item, index) => {
          const colorClass = `chart-line-${index % 3}`;
          const last = item.points[item.points.length - 1];
          const lastY = 8 + ((100 - last[1]) / 100) * (height - 16);
          return (
            <g key={item.id} className={colorClass}>
              <path d={linePath(item.points, width, height)} className="chart-line" />
              <circle cx={width - 8} cy={lastY} r="4.5" className="chart-dot" />
            </g>
          );
        })}
      </svg>
      {series.length > 1 && (
        <div className="chart-legend">
          {series.map((item, index) => (
            <span key={item.id} className={`chart-legend-item chart-line-${index % 3}`}>
              <i aria-hidden="true" />
              {item.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function FeaturedChart({ markets }: { markets: Market[] }) {
  const { locale } = useI18n();
  const queries = useQueries({
    queries: markets.slice(0, 4).map((market) => ({
      queryKey: ["market", market.id],
      queryFn: () => getMarket(market.id),
      staleTime: 15_000,
    })),
  });
  const series: PriceSeries[] = queries.flatMap((query, index) => {
    const detail = query.data;
    const market = markets[index];
    if (!detail || !market) return [];
    return [{
      id: detail.id,
      label: localizedMarketTitle(market.title, locale, market),
      points: detail.history,
    }];
  });

  return (
    <PriceChart
      series={series}
      label={localizedMarketTitle(markets[0]?.title ?? "", locale, markets[0])}
      compact
    />
  );
}
