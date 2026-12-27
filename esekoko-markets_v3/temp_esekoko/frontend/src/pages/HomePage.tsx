import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BetSheet } from "@/components/BetSheet";
import { FeaturedChart } from "@/components/PriceChart";
import { getEvents, getMarkets, type Market } from "@/lib/api";
import {
  formatDate,
  formatRwf,
  localizedCategory,
  localizedMarketTitle,
  useI18n,
} from "@/i18n";

type Side = "yes" | "no";

const categories = [
  ["all", "category.all"],
  ["Economy", "category.economy"],
  ["Sports", "category.sports"],
  ["Weather & farming", "category.weather"],
  ["Tech & business", "category.business"],
] as const;

function currentChance(market: Market) {
  if (market.last !== null) return market.last;
  if (market.ask_yes !== null && market.ask_no !== null) {
    return Math.round((market.ask_yes + 100 - market.ask_no) / 2);
  }
  return market.ask_yes ?? (market.ask_no === null ? null : 100 - market.ask_no);
}

function sidePrice(market: Market, side: Side) {
  return side === "yes" ? market.ask_yes : market.ask_no;
}

function MarketCard({
  market,
  onBet,
}: {
  market: Market;
  onBet: (market: Market, side: Side) => void;
}) {
  const { locale, t } = useI18n();
  const chance = currentChance(market);
  const marketRoute = market.event_id ? `/events/${market.event_id}` : `/markets/${market.id}`;
  return (
    <article className="market-card">
      <Link className="market-card-main" to={marketRoute}>
        <div className="card-meta">
          <span>{localizedCategory(market.category, t)}</span>
            <span className={`status-badge status-${market.status}`}>
              {t(`market.status.${market.status}`)}
            </span>
        </div>
        <h3>{localizedMarketTitle(market.title, locale, market)}</h3>
        <p className="market-closes">
          {t("market.closes", { date: formatDate(market.closes_at, locale) })}
        </p>
        <div className="market-chance">
          <strong>{chance === null ? "—" : `${chance}%`}</strong>
          <span>{t("home.chance")}</span>
        </div>
      </Link>
      <div className="card-actions">
        {(["yes", "no"] as const).map((side) => (
          <Button
            key={side}
            variant={side}
            className="card-side-button"
            disabled={market.status !== "open"}
            onClick={() => onBet(market, side)}
          >
            {t(`answer.${side}`)}
            {sidePrice(market, side) === null ? "" : ` ${sidePrice(market, side)}`}
          </Button>
        ))}
      </div>
    </article>
  );
}

function PageError({ retry }: { retry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="state-panel" role="alert">
      <p>{t("state.error")}</p>
      <Button variant="secondary" onClick={retry}>{t("state.retry")}</Button>
    </div>
  );
}

export default function HomePage({ signedIn }: { signedIn: boolean }) {
  const { locale, t } = useI18n();
  const [searchParams, setSearchParams] = useSearchParams();
  const [ticket, setTicket] = useState<{ market: Market; side: Side } | null>(null);
  const category = searchParams.get("category") ?? "all";
  const search = (searchParams.get("q") ?? "").trim().toLocaleLowerCase(locale);
  const eventsQuery = useQuery({
    queryKey: ["events"],
    queryFn: getEvents,
    refetchInterval: 15_000,
  });
  const marketsQuery = useQuery({
    queryKey: ["markets"],
    queryFn: getMarkets,
    refetchInterval: 15_000,
  });

  const markets = useMemo(() => {
    const items = marketsQuery.data ?? [];
    return items.filter((market) => {
      const matchesCategory = category === "all" || market.category === category;
      const title = localizedMarketTitle(market.title, locale, market).toLocaleLowerCase(locale);
      const matchesSearch = !search || title.includes(search) ||
        (market.event_title ?? "").toLocaleLowerCase(locale).includes(search);
      return matchesCategory && matchesSearch;
    });
  }, [category, locale, marketsQuery.data, search]);

  if (eventsQuery.isLoading || marketsQuery.isLoading) {
    return <div className="state-panel" aria-live="polite">{t("state.loadingMarkets")}</div>;
  }
  if (eventsQuery.error || !eventsQuery.data || marketsQuery.error || !marketsQuery.data) {
    return <PageError retry={() => void Promise.all([eventsQuery.refetch(), marketsQuery.refetch()])} />;
  }

  const openMarkets = markets.filter((market) => market.status === "open");
  const eventVolumes = new Map<number, number>();
  for (const event of eventsQuery.data) {
    eventVolumes.set(
      event.id,
      event.markets.reduce((total, market) => total + market.volume, 0),
    );
  }
  const featured = [...eventsQuery.data]
    .filter((event) => event.markets.some((market) => market.status === "open"))
    .sort((a, b) => (eventVolumes.get(b.id) ?? 0) - (eventVolumes.get(a.id) ?? 0))[0];
  const trending = [...openMarkets].sort((a, b) => b.volume - a.volume).slice(0, 5);
  const closing = [...openMarkets].sort((a, b) => a.closes_at - b.closes_at).slice(0, 4);
  const showFeatured = Boolean(featured && category === "all" && !search);
  const groupedMarketIds = new Set(showFeatured ? featured?.markets.map((market) => market.id) : []);
  const cards = markets.filter((market) => !groupedMarketIds.has(market.id));

  const openBet = (market: Market, side: Side) => setTicket({ market, side });
  const renderCard = (market: Market) => (
    <MarketCard key={market.id} market={market} onBet={openBet} />
  );

  return (
    <div className="page-stack">
      <section className="home-intro">
        <p className="eyebrow">{t("tagline")}</p>
        <h1>{t("home.title")}</h1>
        <p>{t("home.explainer", { amount: formatRwf(100, locale) })}</p>
      </section>

      <nav className="category-tabs" aria-label={t("category.all")}>
        {categories.map(([value, key]) => (
          <button
            type="button"
            key={value}
            className={category === value ? "category-tab active" : "category-tab"}
            aria-pressed={category === value}
            onClick={() => {
              const next = new URLSearchParams(searchParams);
              if (value === "all") next.delete("category");
              else next.set("category", value);
              setSearchParams(next);
            }}
          >
            {t(key)}
          </button>
        ))}
      </nav>

      {search && <p className="search-caption">{t("nav.search")}: “{searchParams.get("q")}”</p>}

      {showFeatured && featured && (
        <section className="discovery-layout">
          <div className="discovery-main">
            <Link to={`/events/${featured.id}`} className="feature-link">
              <div className="section-heading">
                <div>
                  <p className="eyebrow">{t("home.featured")}</p>
                  <h2>{localizedMarketTitle(featured.title, locale, {
                    rw: featured.title_rw,
                    en: featured.title_en,
                    fr: featured.title_fr,
                  })}</h2>
                  <span className="muted">{t("home.marketCount", { count: featured.markets.length })}</span>
                </div>
                <ArrowUpRight size={20} aria-hidden="true" />
              </div>
            </Link>
            <div className="featured-event">
              <div className="featured-outcomes">
                {featured.markets.map((market) => {
                  const chance = currentChance(market);
                  return (
                    <div className="featured-outcome" key={market.id}>
                      <Link to={`/events/${featured.id}?market=${market.id}`}>
                        <span className="outcome-name">{localizedMarketTitle(market.title, locale, market)}</span>
                        <strong>{chance === null ? "—" : `${chance}%`}</strong>
                      </Link>
                      <div className="featured-actions">
                        {(["yes", "no"] as const).map((side) => (
                          <Button
                            key={side}
                            variant={side}
                            size="sm"
                            disabled={market.status !== "open"}
                            onClick={() => openBet(market, side)}
                          >
                            {t(`answer.${side}`)}
                            {sidePrice(market, side) === null ? "" : ` ${sidePrice(market, side)}`}
                          </Button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
              <div className="featured-chart">
                <FeaturedChart markets={featured.markets} />
              </div>
            </div>
          </div>

          <aside className="trending-rail">
            <h2>{t("home.trending")}</h2>
            {trending.length ? trending.map((market, index) => (
              <Link
                to={market.event_id ? `/events/${market.event_id}?market=${market.id}` : `/markets/${market.id}`}
                className="trending-item"
                key={market.id}
              >
                <span className="trending-rank">{index + 1}</span>
                <span className="trending-title">{localizedMarketTitle(market.title, locale, market)}</span>
                <strong>{currentChance(market) === null ? "—" : `${currentChance(market)}%`}</strong>
              </Link>
            )) : <p className="muted">{t("state.empty")}</p>}
            <p className="muted volume-note">
              {t("home.volume")}: {new Intl.NumberFormat(locale === "fr" ? "fr-FR" : "en-RW").format(
                trending.reduce((total, market) => total + market.volume, 0),
              )}
            </p>
            <h3 className="closing-heading">{t("home.closingSoon")}</h3>
            {closing.map((market) => (
              <Link
                to={market.event_id ? `/events/${market.event_id}?market=${market.id}` : `/markets/${market.id}`}
                className="closing-item"
                key={market.id}
              >
                <span>{localizedMarketTitle(market.title, locale, market)}</span>
                <small>{formatDate(market.closes_at, locale)}</small>
              </Link>
            ))}
          </aside>
        </section>
      )}

      {cards.length > 0 ? (
        <section className="market-section">
          <div className="section-heading">
            <h2>{t("home.viewAll")}</h2>
            <Link to="/events" className="text-link">
              {t("home.viewAll")} <ChevronRight size={16} />
            </Link>
          </div>
          <div className="market-grid">{cards.map(renderCard)}</div>
        </section>
      ) : !showFeatured ? (
        <section className="market-section">
          {markets.length ? (
            <div className="market-grid">{markets.map(renderCard)}</div>
          ) : (
            <div className="state-panel">{t("home.noMarkets")}</div>
          )}
        </section>
      ) : null}

      {ticket && (
        <BetSheet
          market={ticket.market}
          initialSide={ticket.side}
          signedIn={signedIn}
          open
          onClose={() => setTicket(null)}
        />
      )}
    </div>
  );
}
