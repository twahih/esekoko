import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { formatRwf, localizedApiError, useI18n } from "@/i18n";
import { getAccount, makePayment, refreshPayment } from "@/lib/api";

export default function WalletPage() {
  const { locale, t } = useI18n();
  const queryClient = useQueryClient();
  const [amount, setAmount] = useState(1000);
  const [direction, setDirection] = useState<"deposit" | "withdraw">("deposit");
  const accountQuery = useQuery({ queryKey: ["me"], queryFn: getAccount });
  const paymentMutation = useMutation({
    mutationFn: () => makePayment(direction, amount),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["me"] }),
        queryClient.invalidateQueries({ queryKey: ["portfolio"] }),
      ]);
    },
  });
  const refreshMutation = useMutation({
    mutationFn: refreshPayment,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["me"] }),
        queryClient.invalidateQueries({ queryKey: ["portfolio"] }),
      ]);
    },
  });

  if (accountQuery.isLoading) return <div className="state-panel">{t("state.loading")}</div>;
  if (accountQuery.isError) {
    return (
      <div className="state-panel" role="alert">
        <p>{localizedApiError(accountQuery.error, t)}</p>
        <Button variant="secondary" onClick={() => void accountQuery.refetch()}>{t("state.retry")}</Button>
      </div>
    );
  }
  if (!accountQuery.data) return <Navigate to="/login" replace />;

  const account = accountQuery.data;
  return (
    <div className="page-stack">
      <header className="page-heading">
        <p className="eyebrow">{t("nav.wallet")}</p>
        <h1>{t("wallet.title")}</h1>
      </header>
      <section className="summary-grid">
        <article className="card-surface summary-card">
          <span>{t("wallet.balance")}</span>
          <strong>{formatRwf(account.balance, locale)}</strong>
        </article>
        <article className="card-surface summary-card">
          <span>{t("wallet.available")}</span>
          <strong>{formatRwf(account.available, locale)}</strong>
        </article>
      </section>
      <section className="card-surface wallet-panel">
        <h2>{t("wallet.moveFunds")}</h2>
        <p className="muted">{t("wallet.demoNotice")}</p>
        <div className="ticket-tabs" role="tablist" aria-label={t("wallet.moveFunds")}>
          {(["deposit", "withdraw"] as const).map((item) => (
            <button key={item} type="button" role="tab" aria-selected={direction === item}
              onClick={() => {
                setDirection(item);
                paymentMutation.reset();
              }}>
              {t(`wallet.${item}`)}
            </button>
          ))}
        </div>
        <form className="form-stack" onSubmit={(event: FormEvent) => {
          event.preventDefault();
          paymentMutation.mutate();
        }}>
          <label className="form-field">
            <span>{t("trade.amount")}</span>
            <input type="number" min="100" max="5000000" step="100" required value={amount}
              onChange={(event) => setAmount(Number(event.target.value))} />
          </label>
          <Button type="submit" disabled={paymentMutation.isPending || amount < 100}>
            {paymentMutation.isPending ? t("state.loading") : t(`wallet.${direction}`)}
          </Button>
        </form>
        {paymentMutation.isError && (
          <p className="error-message" role="alert">{localizedApiError(paymentMutation.error, t)}</p>
        )}
        {paymentMutation.isSuccess && (
          <p className="success-message" role="status">
            {t("wallet.paymentResult", { status: t(`wallet.status.${paymentMutation.data.status}`) })}
          </p>
        )}
      </section>
      <section className="card-surface page-section">
        <h2>{t("wallet.history")}</h2>
        {account.payments?.length ? (
          <div className="data-list">
            {account.payments.map((payment) => (
              <article className="data-row" key={payment.id}>
                <div className="data-main">
                  <strong>{t(`wallet.${payment.direction === "withdrawal" ? "withdraw" : "deposit"}`)}</strong>
                  <span className="muted">{t(`wallet.status.${payment.status}`)}</span>
                </div>
                <div className="data-actions">
                  <strong>{formatRwf(payment.amount, locale)}</strong>
                  {payment.status === "pending" && (
                    <Button variant="secondary" disabled={refreshMutation.isPending}
                      onClick={() => refreshMutation.mutate(payment.id)}>
                      {t("wallet.checkStatus")}
                    </Button>
                  )}
                </div>
              </article>
            ))}
          </div>
        ) : <p className="muted">{t("wallet.noHistory")}</p>}
      </section>
      {refreshMutation.isError && (
        <p className="error-message" role="alert">{localizedApiError(refreshMutation.error, t)}</p>
      )}
    </div>
  );
}
