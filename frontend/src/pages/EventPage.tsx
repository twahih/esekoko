import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BetSheet } from "@/components/BetSheet";
import { PriceChart } from "@/components/PriceChart";
import { fileDispute, getEvents, getMarket, getMarkets, type Market, type MarketDetail } from "@/lib/api";
import {
  formatDate,
  formatRwf,
  localizedApiError,
  localizedCategory,
  localizedMarketTitle,
  localizedText,
  useI18n,
} from "@/i18n";

type Side = "yes" | "no";

function currentChance(market: Market) {
  if (market.last !== null) return market.last;
  if (market.ask_yes !== null && market.ask_no !== null) {
    return Math.round((market.ask_yes + 100 - market.ask_no) / 2);
  }
  return market.ask_yes ?? (market.ask_no === null ? null : 100 - market.ask_no);
}

function StateMessage({ error, retry }: { error?: boolean; retry?: () => void }) {
  const { t } = useI18n();
  return (
    <div className="state-panel" role={error ? "alert" : undefined}>
      <p>{error ? t("state.error") : t("state.loadingEvent")}</p>
      {error && retry && <Button variant="secondary" onClick={retry}>{t("state.retry")}</Button>}
    </div>
  );
}

export default function EventPage({ signedIn }: { signedIn: boolean }) {
  const { eventId, marketId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { locale, t } = useI18n();
  const queryClient = useQueryClient();
  const [ticket, setTicket] = useState<{ market: Market; side: Side } | null>(null);
  const [disputeReason, setDisputeReason] = useState("");
  const [now, setNow] = useState(Date.now() / 1000);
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
  const event = eventsQuery.data?.find((item) => item.id === Number(eventId));
  const idFromQuery = Number(searchParams.get("market"));
  const initialMarket =
    event?.markets.find((market) => market.id === idFromQuery) ??
    event?.markets[0] ??
    marketsQuery.data?.find((market) => market.id === Number(marketId));
  const detailQuery = useQuery({
    queryKey: ["market", initialMarket?.id],
    queryFn: () => getMarket(initialMarket!.id),
    enabled: initialMarket !== undefined,
    refetchInterval: 15_000,
  });
  const disputeMutation = useMutation({
    mutationFn: ({ id, reason }: { id: number; reason: string }) => fileDispute(id, reason),
    onSuccess: async (_, variables) => {
      setDisputeReason("");
      await queryClient.invalidateQueries({ queryKey: ["market", variables.id] });
      await queryClient.invalidateQueries({ queryKey: ["notifications"] });
    },
  });

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => window.clearInterval(timer);
  }, []);

  if (eventsQuery.isLoading || marketsQuery.isLoading) return <StateMessage />;
  if (eventsQuery.error || !eventsQuery.data || marketsQuery.error || !marketsQuery.data) {
    return <StateMessage error retry={() => void Promise.all([eventsQuery.refetch(), marketsQuery.refetch()])} />;
  }
  if (!initialMarket) return <div className="state-panel">{t("state.marketUnavailable")}</div>;
  if (detailQuery.isLoading) return <StateMessage />;
  if (detailQuery.error || !detailQuery.data) {
    return <StateMessage error retry={() => void detailQuery.refetch()} />;
  }

  const market: MarketDetail = detailQuery.data;
  const title = event
    ? localizedMarketTitle(event.title, locale, {
      rw: event.title_rw,
      en: event.title_en,
      fr: event.title_fr,
    })
    : localizedMarketTitle(market.title, locale, market);
  const outcomes = event?.markets ?? [market];
  const series = [{
    id: market.id,
    label: localizedMarketTitle(market.title, locale, market),
    points: market.history,
  }];
  const openTicket = (selectedMarket: Market, side: Side) => setTicket({ market: selectedMarket, side });
  const disputeSeconds = Math.max(0, Math.floor((market.determination?.dispute_until ?? now) - now));
  const disputeHours = Math.floor(disputeSeconds / 3600);
  const disputeMinutes = Math.floor((disputeSeconds % 3600) / 60);

  const selectOutcome = (selectedMarketId: number) => {
    const next = new URLSearchParams(searchParams);
    next.set("market", String(selectedMarketId));
    setSearchParams(next);
  };

  return (
    <div className="page-stack event-page">
      <Link className="back-link" to="/">
        <ArrowLeft size={16} aria-hidden="true" />
        {t("market.back")}
      </Link>

      <div className="event-layout">
        <div className="event-main">
          <header className="event-heading">
            <div className="event-heading-meta">
              <span>{localizedCategory(market.category, t)}</span>
              <span className={`status-badge status-${market.status}`}>
                {t(`market.status.${market.status}`)}
              </span>
            </div>
            <h1>{title}</h1>
            {event?.mutually_exclusive
              ? <p className="muted">{t("event.exclusiveNotice")}</p>
              : event?.description
                ? <p className="muted">{localizedText(event.description, locale, {
                  rw: event.description_rw,
                  en: event.description_en,
                  fr: event.description_fr,
                })}</p>
                : null}
            <p className="event-close">{t("market.closes", { date: formatDate(market.closes_at, locale) })}</p>
          </header>

          <section className="event-section card-surface">
            <div className="section-heading">
              <h2>{t("market.outcomes")}</h2>
              <span className="muted">{outcomes.length}</span>
            </div>
            <div className="outcome-list">
              {outcomes.map((outcome) => (
                <article
                  key={outcome.id}
                  className={`outcome-row${outcome.id === market.id ? " selected" : ""}`}
                >
                  <button
                    className="outcome-title-button"
                    type="button"
                    onClick={() => selectOutcome(outcome.id)}
                    aria-current={outcome.id === market.id ? "true" : undefined}
                  >
                    <span>{localizedMarketTitle(outcome.title, locale, outcome)}</span>
                    <span className={`status-badge status-${outcome.status}`}>
                      {t(`market.status.${outcome.status}`)}
                    </span>
                  </button>
                  <strong className="outcome-chance">
                    {currentChance(outcome) === null ? "—" : `${currentChance(outcome)}%`}
                  </strong>
                  <div className="outcome-actions">
                    {(["yes", "no"] as const).map((side) => {
                      const price = side === "yes" ? outcome.ask_yes : outcome.ask_no;
                      return (
                        <Button
                          key={side}
                          variant={side}
                          size="sm"
                          disabled={outcome.status !== "open"}
                          onClick={() => openTicket(outcome, side)}
                        >
                          {t(`answer.${side}`)}{price === null ? "" : ` ${price}`}
                        </Button>
                      );
                    })}
                  </div>
                </article>
              ))}
            </div>
          </section>

          <section className="event-section card-surface">
            <div className="section-heading">
              <h2>{t("market.chart")}</h2>
              <span className="muted">{localizedMarketTitle(market.title, locale, market)}</span>
            </div>
            <PriceChart
              series={series}
              label={`${t("market.chart")}: ${localizedMarketTitle(market.title, locale, market)}`}
            />
          </section>

          <details className="event-section card-surface order-book">
            <summary>
              <span>{t("trade.orderBook")}</span>
              <ChevronDown size={18} aria-hidden="true" />
            </summary>
            <div className="book-columns">
              {(["yes", "no"] as const).map((side) => (
                <div key={side}>
                  <h3>{t(`answer.${side}`)}</h3>
                  {market.book[side].length ? (
                    market.book[side].map(([price, quantity]) => (
                      <div className={`book-row book-${side}`} key={price}>
                        <span>{formatRwf(price, locale)}</span><span>{quantity}</span>
                      </div>
                    ))
                  ) : <p className="muted">{t("state.empty")}</p>}
                </div>
              ))}
            </div>
          </details>

          <section className="event-section card-surface rules-section">
            <h2>{t("market.rules")}</h2>
            <p className="authoritative-rules">{t("market.authoritativeRules")}</p>
            <p className="market-rules-text">{localizedText(market.rules, locale, {
              rw: market.rules_rw,
              en: market.rules_en,
              fr: market.rules_fr,
            })}</p>
            <p className="market-payout-rules">
              {t("market.payoutRules", {
                payout: formatRwf(100, locale),
                voidPayout: formatRwf(50, locale),
              })}
            </p>
            {market.clarifications.map((clarification) => (
              <p className="clarification" key={`${clarification.created}-${clarification.text}`}>
                {localizedText(clarification.text, locale, {
                  rw: clarification.text_rw,
                  en: clarification.text_en,
                  fr: clarification.text_fr,
                })}
                <small className="clarification-meta">
                  {formatDate(clarification.created, locale)} · {clarification.author_name}
                </small>
              </p>
            ))}
            <div className="source-line">
              <strong>{t("market.source")}</strong>
              <span>{market.source}</span>
            </div>
            <div className="market-policy-list">
              <p><strong>{t("market.expectedPublication")}</strong>{" "}
                {market.expected_publication_at
                  ? formatDate(market.expected_publication_at, locale)
                  : t("state.notSpecified")}</p>
              <p><strong>{t("market.latestDetermination")}</strong>{" "}
                {market.latest_determination_at
                  ? formatDate(market.latest_determination_at, locale)
                  : t("state.notSpecified")}</p>
              <p><strong>{t("market.delayPolicy")}</strong> {market.delay_policy}</p>
              <p><strong>{t("market.revisionPolicy")}</strong> {market.revision_policy}</p>
              <p><strong>{t("market.cancellationPolicy")}</strong> {market.cancellation_policy}</p>
            </div>
          </section>

          <section className="event-section card-surface">
            <h2>{t("market.timeline")}</h2>
            <ol className="settlement-timeline">
              {(["scheduled", "open", "paused", "closed", "determined", "disputed", "settled", "voided"] as const)
                .map((status) => {
                  const eventTime = market.audit.find((entry) => entry.to_status === status)?.created;
                  const current = market.status === status;
                  return (
                    <li className={current ? "current" : ""} key={status}>
                      <span>{t(`market.status.${status}`)}</span>
                      {status === "open" && (
                        <small>{t("market.closes", { date: formatDate(market.closes_at, locale) })}</small>
                      )}
                      {eventTime && <small>{formatDate(eventTime, locale)}</small>}
                    </li>
                  );
                })}
            </ol>
            {market.determination && (
              <div className="determination-summary">
                <h3>{t(`result.${market.determination.outcome}`)}</h3>
                <p><strong>{t("market.observedValue")}</strong> {market.determination.observed_value}</p>
                <p><strong>{t("market.source")}</strong> <a href={market.determination.source_url} target="_blank" rel="noreferrer">
                  {market.determination.source_url}
                </a></p>
                <p>{market.determination.evidence_copy}</p>
                {market.determination.dispute_until && (
                  <p>
                    {t("market.disputeDeadline", {
                      date: formatDate(market.determination.dispute_until, locale),
                      hours: disputeHours,
                      minutes: disputeMinutes,
                    })}
                  </p>
                )}
              </div>
            )}
            {market.can_dispute && (
              <form
                className="dispute-form"
                onSubmit={(formEvent) => {
                  formEvent.preventDefault();
                  disputeMutation.mutate({ id: market.id, reason: disputeReason.trim() });
                }}
              >
                <label className="field-label" htmlFor="dispute-reason">{t("market.disputeReason")}</label>
                <textarea
                  id="dispute-reason"
                  minLength={10}
                  maxLength={2000}
                  required
                  value={disputeReason}
                  onChange={(formEvent) => setDisputeReason(formEvent.target.value)}
                />
                <Button type="submit" disabled={disputeMutation.isPending || disputeReason.trim().length < 10}>
                  {disputeMutation.isPending ? t("state.loading") : t("result.dispute")}
                </Button>
                {disputeMutation.isError && (
                  <p className="error-message" role="alert">{localizedApiError(disputeMutation.error, t)}</p>
                )}
                {disputeMutation.isSuccess && (
                  <p className="success-message" role="status">{t("market.disputeSubmitted")}</p>
                )}
              </form>
            )}
            {market.viewer_disputed && (
              <p className="muted">{t("market.disputeAlreadyFiled")}</p>
            )}
          </section>

          <section className="event-section card-surface">
            <h2>{t("market.activity")}</h2>
            {market.history.length ? (
              <div className="activity-list">
                {[...market.history].slice(-8).reverse().map(([created, price], index) => (
                  <div className="activity-row" key={`${created}-${index}`}>
                    <span>{formatDate(created, locale)}</span>
                    <strong>{formatRwf(price, locale)}</strong>
                  </div>
                ))}
              </div>
            ) : <p className="muted">{t("market.historyEmpty")}</p>}
          </section>
        </div>

        <aside className="event-ticket card-surface">
          <p className="eyebrow">{t("trade.ticket")}</p>
          <h2>{localizedMarketTitle(market.title, locale, market)}</h2>
          <p className="ticket-market-price">
            {currentChance(market) === null ? "—" : `${currentChance(market)}%`}
            <span>{t("home.chance")}</span>
          </p>
          <div className="event-ticket-actions">
            {(["yes", "no"] as const).map((side) => (
              <Button
                key={side}
                variant={side}
                size="lg"
                disabled={market.status !== "open"}
                onClick={() => openTicket(market, side)}
              >
                {t(`answer.${side}`)}
                {(side === "yes" ? market.ask_yes : market.ask_no) === null
                  ? ""
                  : ` ${(side === "yes" ? market.ask_yes : market.ask_no)}`}
              </Button>
            ))}
          </div>
          <p className="ticket-disclaimer">{t("home.explainer", { amount: formatRwf(100, locale) })}</p>
        </aside>
      </div>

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
