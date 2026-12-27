import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Navigate, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { formatDate, localizedApiError, useI18n } from "@/i18n";
import {
  excludeAccount,
  getAccount,
  logoutAccount,
  setDepositLimit,
  startPhoneVerification,
  verifyPhone,
} from "@/lib/api";

export default function AccountPage() {
  const { locale, t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [limit, setLimit] = useState<number | null>(null);
  const [days, setDays] = useState(1);
  const [verificationCode, setVerificationCode] = useState("");
  const [demoCode, setDemoCode] = useState("");
  const accountQuery = useQuery({ queryKey: ["me"], queryFn: getAccount });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ["me"] });
  const limitMutation = useMutation({ mutationFn: setDepositLimit, onSuccess: refresh });
  const excludeMutation = useMutation({ mutationFn: excludeAccount, onSuccess: refresh });
  const startVerificationMutation = useMutation({
    mutationFn: startPhoneVerification,
    onSuccess: (result) => setDemoCode(result.code ?? ""),
  });
  const verifyMutation = useMutation({
    mutationFn: () => verifyPhone(verificationCode),
    onSuccess: refresh,
  });
  const logoutMutation = useMutation({
    mutationFn: logoutAccount,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      navigate("/", { replace: true });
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
  const depositLimit = account.deposit_limit ?? 50000;
  const limitValue = limit ?? depositLimit;
  const excluded = (account.excluded_until ?? 0) > Date.now() / 1000;
  const error = limitMutation.error ?? excludeMutation.error ?? logoutMutation.error
    ?? startVerificationMutation.error ?? verifyMutation.error;
  return (
    <div className="page-stack">
      <header className="page-heading">
        <p className="eyebrow">{t("account.title")}</p>
        <h1>{account.name}</h1>
        <p className="muted">{account.phone}</p>
      </header>
      <section className="card-surface page-section">
        <h2>Phone verification</h2>
        {account.phone_verified ? (
          <p className="success-message" role="status">Phone verified.</p>
        ) : (
          <>
            <p className="muted">Demo verification uses code 123456. Production would send it by SMS.</p>
            <Button variant="secondary" disabled={startVerificationMutation.isPending}
              onClick={() => startVerificationMutation.mutate()}>
              {startVerificationMutation.isPending ? t("state.loading") : "Send demo code"}
            </Button>
            {demoCode && <p className="success-message" role="status">Demo code: {demoCode}</p>}
            <form className="form-inline" onSubmit={(event) => {
              event.preventDefault();
              verifyMutation.mutate();
            }}>
              <label className="form-field">
                <span>Verification code</span>
                <input inputMode="numeric" minLength={6} maxLength={6}
                  value={verificationCode}
                  onChange={(event) => setVerificationCode(event.target.value)} />
              </label>
              <Button type="submit" disabled={verifyMutation.isPending}>Verify phone</Button>
            </form>
          </>
        )}
      </section>
      <section className="card-surface page-section">
        <h2>{t("limits.title")}</h2>
        <p className="muted">{t("limits.explainer")}</p>
        <form className="form-stack" onSubmit={(event) => {
          event.preventDefault();
          limitMutation.mutate(limitValue);
        }}>
          <label className="form-field">
            <span>{t("limits.deposit")}</span>
            <input type="number" min="100" max={depositLimit} step="100"
              value={limitValue} onChange={(event) => setLimit(Number(event.target.value))} />
          </label>
          <Button type="submit" variant="secondary" disabled={limitMutation.isPending}>
            {limitMutation.isPending ? t("state.loading") : t("limits.save")}
          </Button>
        </form>
      </section>
      <section className="card-surface page-section">
        <h2>{t("limits.break")}</h2>
        {excluded ? (
          <p className="muted">{t("limits.excludedUntil", {
            date: formatDate(account.excluded_until ?? 0, locale),
          })}</p>
        ) : (
          <>
            <p className="muted">{t("limits.breakExplainer")}</p>
            <div className="form-inline">
              <label className="form-field">
                <span>{t("limits.days")}</span>
                <select value={days} onChange={(event) => setDays(Number(event.target.value))}>
                  {[1, 7, 30, 90, 365].map((value) => (
                    <option key={value} value={value}>{t("limits.dayCount", { count: value })}</option>
                  ))}
                </select>
              </label>
              <Button variant="secondary" disabled={excludeMutation.isPending}
                onClick={() => {
                  if (window.confirm(t("limits.confirmBreak", { count: days }))) {
                    excludeMutation.mutate(days);
                  }
                }}>
                {excludeMutation.isPending ? t("state.loading") : t("limits.break")}
              </Button>
            </div>
          </>
        )}
      </section>
      {error && <p className="error-message" role="alert">{localizedApiError(error, t)}</p>}
      {limitMutation.isSuccess && <p className="success-message" role="status">{t("limits.saved")}</p>}
      {excludeMutation.isSuccess && <p className="success-message" role="status">{t("limits.breakStarted")}</p>}
      <Button variant="secondary" onClick={() => logoutMutation.mutate()} disabled={logoutMutation.isPending}>
        {logoutMutation.isPending ? t("state.loading") : t("nav.signOut")}
      </Button>
    </div>
  );
}
