import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { localizedApiError, useI18n } from "@/i18n";
import { confirmPasswordReset, requestPasswordReset } from "@/lib/api";

export default function ResetPage() {
  const { t } = useI18n();
  const [phone, setPhone] = useState("");
  const [token, setToken] = useState("");
  const [password, setPassword] = useState("");
  const [requested, setRequested] = useState(false);
  const requestMutation = useMutation({
    mutationFn: () => requestPasswordReset(phone.trim()),
    onSuccess: (result) => {
      setRequested(true);
      if (result.token) setToken(result.token);
    },
  });
  const confirmMutation = useMutation({
    mutationFn: () => confirmPasswordReset(token.trim(), password),
  });
  const error = requestMutation.error ?? confirmMutation.error;
  return (
    <section className="auth-layout card-surface">
      <p className="eyebrow">Account recovery</p>
      <h1>Reset your password</h1>
      <p className="muted">Demo reset tokens are shown on screen. Production would send them by SMS.</p>
      {!requested ? (
        <form className="form-stack" onSubmit={(event) => {
          event.preventDefault();
          requestMutation.mutate();
        }}>
          <label className="form-field">
            <span>Phone number</span>
            <input required type="tel" value={phone}
              onChange={(event) => setPhone(event.target.value)} />
          </label>
          <Button type="submit" disabled={requestMutation.isPending}>
            {requestMutation.isPending ? "Requesting…" : "Request reset"}
          </Button>
        </form>
      ) : (
        <form className="form-stack" onSubmit={(event) => {
          event.preventDefault();
          confirmMutation.mutate();
        }}>
          <label className="form-field">
            <span>Demo reset token</span>
            <input required value={token}
              onChange={(event) => setToken(event.target.value)} />
          </label>
          <label className="form-field">
            <span>New password</span>
            <input required type="password" minLength={8} value={password}
              onChange={(event) => setPassword(event.target.value)} />
          </label>
          <Button type="submit" disabled={confirmMutation.isPending}>
            {confirmMutation.isPending ? "Resetting…" : "Set new password"}
          </Button>
        </form>
      )}
      {error && <p className="error-message" role="alert">{localizedApiError(error, t)}</p>}
      {confirmMutation.isSuccess && (
        <p className="success-message" role="status">Password reset. <Link to="/login">Sign in</Link></p>
      )}
    </section>
  );
}
