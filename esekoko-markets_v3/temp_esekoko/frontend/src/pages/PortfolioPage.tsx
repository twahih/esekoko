import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  formatRwf,
  localizedApiError,
  localizedMarketTitle,
  useI18n,
} from "@/i18n";
import { cancelOrder, cashOut, getPortfolio } from "@/lib/api";

export default function PortfolioPage() {
  const { locale, t } = useI18n();
  const queryClient = useQueryClient();
  const portfolioQuery = useQuery({ queryKey: ["portfolio"], queryFn: getPortfolio });
  const refresh = async () => Promise.all([
    queryClient.invalidateQueries({ queryKey: ["portfolio"] }),
    queryClient.invalidateQueries({ queryKey: ["me"] }),
    queryClient.invalidateQueries({ queryKey: ["markets"] }),
    queryClient.invalidateQueries({ queryKey: ["events"] }),
  ]);
  const cashoutMutation = useMutation({
    mutationFn: ({ marketId, side, quantity }: { marketId: number; side: "yes" | "no"; quantity: number }) =>
      cashOut(marketId, side, quantity),
    onSuccess: refresh,
  });
  const cancelMutation = useMutation({
    mutationFn: cancelOrder,
    onSuccess: refresh,
  });

  if (portfolioQuery.isLoading) return <div className="state-panel">{t("state.loading")}</div>;
  if (portfolioQuery.isError || !portfolioQuery.data) {
    return (
      <div className="state-panel" role="alert">
        <p>{localizedApiError(portfolioQuery.error, t)}</p>
        <Button variant="secondary" onClick={() => void portfolioQuery.refetch()}>{t("state.retry")}</Button>
      </div>
    );
  }

  const portfolio = portfolioQuery.data;
  return (
    <div className="page-stack">
      <header className="page-heading">
        <p className="eyebrow">{t("nav.portfolio")}</p>
        <h1>{t("portfolio.title")}</h1>
      </header>
      <section className="summary-grid">
        <article className="card-surface summary-card">
          <span>{t("portfolio.totalValue")}</span>
          <strong>{formatRwf(portfolio.value, locale)}</strong>
        </article>
        <article className="card-surface summary-card">
          <span>{t("portfolio.profitLoss")}</span>
          <strong className={portfolio.profit_loss < 0 ? "negative-value" : "positive-value"}>
            {formatRwf(portfolio.profit_loss, locale)}
          </strong>
        </article>
        <article className="card-surface summary-card">
          <span>{t("wallet.available")}</span>
          <strong>{formatRwf(portfolio.available, locale)}</strong>
        </article>
      </section>

      <section className="page-section card-surface">
        <div className="section-heading">
          <h2>{t("portfolio.openPositions")}</h2>
          <span className="muted">{portfolio.positions.length}</span>
        </div>
        {portfolio.positions.length ? (
          <div className="data-list">
            {portfolio.positions.map((position) => {
              const side = position.yes ? "yes" : "no";
              const quantity = position[side];
              const cashoutValue = position.cashout?.receive;
              return (
                <article className="data-row portfolio-position" key={position.id}>
                  <div className="data-main">
                    <Link to={position.event_id ? `/events/${position.event_id}?market=${position.id}` : `/markets/${position.id}`}>
                      {localizedMarketTitle(position.title, locale, position)}
                    </Link>
                    <span className="muted">
                      {t(`answer.${side}`)} · {quantity} · {t("portfolio.currentValue")}: {formatRwf(position.mark_value, locale)}
                    </span>
                  </div>
                  <div className="data-actions">
                    {position.cashout && cashoutValue !== undefined ? (
                      <>
                        <span>{t("portfolio.cashoutReceive")}: <strong>{formatRwf(cashoutValue, locale)}</strong></span>
                        <Button
                          variant="secondary"
                          disabled={cashoutMutation.isPending}
                          onClick={() => {
                            if (window.confirm(t("portfolio.cashoutConfirm", {
                              amount: formatRwf(cashoutValue, locale),
                            }))) {
                              cashoutMutation.mutate({
                                marketId: position.id,
                                side,
                                quantity,
                              });
                            }
                          }}
                        >
                          {t("trade.cashOut")}
                        </Button>
                      </>
                    ) : <span className="muted">{t("portfolio.cashoutUnavailable")}</span>}
                  </div>
                </article>
              );
            })}
          </div>
        ) : <p className="muted">{t("portfolio.noPositions")}</p>}
      </section>

      <section className="page-section card-surface">
        <div className="section-heading">
          <h2>{t("portfolio.openOrders")}</h2>
          <span className="muted">{portfolio.orders.length}</span>
        </div>
        {portfolio.orders.length ? (
          <div className="data-list">
            {portfolio.orders.map((order) => (
              <article className="data-row" key={order.id}>
                <div className="data-main">
                  <Link to={`/markets/${order.market_id}`}>
                    {localizedMarketTitle(order.title, locale, order)}
                  </Link>
                  <span className="muted">
                    {t(`answer.${order.side}`)} · {order.remaining} · {formatRwf(order.price, locale)}
                  </span>
                </div>
                <Button variant="secondary" disabled={cancelMutation.isPending}
                  onClick={() => cancelMutation.mutate(order.id)}>
                  {t("portfolio.cancelOrder")}
                </Button>
              </article>
            ))}
          </div>
        ) : <p className="muted">{t("portfolio.noOrders")}</p>}
      </section>

      <section className="page-section card-surface">
        <h2>{t("portfolio.settledHistory")}</h2>
        {portfolio.settled.length ? (
          <div className="data-list">
            {portfolio.settled.map((market) => (
              <article className="data-row settled-row" key={market.id}>
                <div className="data-main">
                  <Link to={`/markets/${market.id}`}>{localizedMarketTitle(market.title, locale, market)}</Link>
                  <span className="muted">
                    {t(`market.status.${market.status}`)} · {t(`result.${market.outcome ?? "void"}`)}
                    {" · "}{t("portfolio.profitLoss")}: {formatRwf(market.profit_loss, locale)}
                  </span>
                  {market.determination && (
                    <span className="muted">
                      {market.determination.observed_value} · {market.determination.source_url}
                    </span>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : <p className="muted">{t("portfolio.noSettled")}</p>}
      </section>

      {(cashoutMutation.isError || cancelMutation.isError) && (
        <p className="error-message" role="alert">
          {localizedApiError(cashoutMutation.error ?? cancelMutation.error, t)}
        </p>
      )}
      {cashoutMutation.isSuccess && (
        <p className="success-message" role="status">
          {t("portfolio.cashoutComplete", { amount: formatRwf(cashoutMutation.data.receive, locale) })}
        </p>
      )}
    </div>
  );
}
