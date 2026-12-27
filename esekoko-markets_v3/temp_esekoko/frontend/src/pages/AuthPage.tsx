import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { localizedApiError, useI18n } from "@/i18n";
import { loginAccount, registerAccount } from "@/lib/api";

export default function AuthPage({ mode, signedIn }: { mode: "login" | "register"; signedIn: boolean }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [adult, setAdult] = useState(false);
  const mutation = useMutation({
    mutationFn: () => mode === "register"
      ? registerAccount({ name: name.trim(), phone: phone.trim(), password, adult })
      : loginAccount({ phone: phone.trim(), password }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["me"] });
      navigate("/portfolio", { replace: true });
    },
  });

  if (signedIn) return <Navigate to="/portfolio" replace />;

  return (
    <section className="auth-layout card-surface">
      <p className="eyebrow">{mode === "register" ? t("nav.signUp") : t("nav.signIn")}</p>
      <h1>{mode === "register" ? t("auth.createTitle") : t("auth.loginTitle")}</h1>
      <p className="muted">{t("auth.demoNote")}</p>
      <form
        className="form-stack"
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          mutation.mutate();
        }}
      >
        {mode === "register" && (
          <label className="form-field">
            <span>{t("form.name")}</span>
            <input required minLength={2} maxLength={60} autoComplete="name" value={name}
              onChange={(event) => setName(event.target.value)} />
          </label>
        )}
        <label className="form-field">
          <span>{t("form.phone")}</span>
          <input required type="tel" autoComplete="tel" inputMode="tel" value={phone}
            placeholder="078 123 4567" onChange={(event) => setPhone(event.target.value)} />
        </label>
        <label className="form-field">
          <span>{t("form.password")}</span>
          <input required type="password" minLength={mode === "register" ? 8 : undefined}
            autoComplete={mode === "register" ? "new-password" : "current-password"} value={password}
            onChange={(event) => setPassword(event.target.value)} />
        </label>
        {mode === "register" && (
          <label className="check-field">
            <input type="checkbox" checked={adult} onChange={(event) => setAdult(event.target.checked)} />
            <span>{t("form.adult")}</span>
          </label>
        )}
        {mutation.isError && (
          <p className="error-message" role="alert">{localizedApiError(mutation.error, t)}</p>
        )}
        <Button type="submit" disabled={mutation.isPending || (mode === "register" && !adult)}>
          {mutation.isPending ? t("state.loading") : mode === "register" ? t("auth.create") : t("nav.signIn")}
        </Button>
      </form>
      <p className="auth-switch">
        {mode === "register" ? t("auth.haveAccount") : t("auth.noAccount")}{" "}
        <Link to={mode === "register" ? "/login" : "/register"}>
          {mode === "register" ? t("nav.signIn") : t("nav.signUp")}
        </Link>
      </p>
      {mode === "login" && (
        <p className="auth-switch"><Link to="/reset">Forgot your password?</Link></p>
      )}
    </section>
  );
}
