import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { formatDate, formatRwf, localizedApiError, localizedMarketTitle, useI18n } from "@/i18n";
import { getNotifications } from "@/lib/api";

export default function NotificationsPage() {
  const { locale, t } = useI18n();
  const query = useQuery({ queryKey: ["notifications"], queryFn: getNotifications, refetchInterval: 30_000 });

  if (query.isLoading) return <div className="state-panel">{t("state.loading")}</div>;
  if (query.isError || !query.data) {
    return (
      <div className="state-panel" role="alert">
        <p>{localizedApiError(query.error, t)}</p>
        <Button variant="secondary" onClick={() => void query.refetch()}>{t("state.retry")}</Button>
      </div>
    );
  }

  return (
    <div className="page-stack">
      <header className="page-heading">
        <p className="eyebrow">{t("nav.notifications")}</p>
        <h1>{t("notifications.title")}</h1>
      </header>
      {query.data.length ? (
        <section className="data-list card-surface">
          {query.data.map((notice) => (
            <article className="data-row notification-row" key={notice.id}>
              <div className="data-main">
                <strong>{t(`notifications.type.${notice.type}`)}</strong>
                <Link to={`/markets/${notice.market_id}`}>
                  {localizedMarketTitle(notice.title, locale, notice)}
                </Link>
                <span className="muted">
                  {notice.type === "filled" && notice.quantity !== undefined && notice.price !== undefined
                    ? `${notice.quantity} · ${formatRwf(notice.price, locale)}`
                    : notice.type === "settled" && notice.outcome
                      ? t(`result.${notice.outcome}`)
                      : notice.evidence ?? ""}
                </span>
              </div>
              <time className="muted">{formatDate(notice.created, locale)}</time>
            </article>
          ))}
        </section>
      ) : (
        <div className="state-panel">{t("notifications.empty")}</div>
      )}
    </div>
  );
}
