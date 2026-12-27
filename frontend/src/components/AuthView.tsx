import React, { useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  CheckCircle2,
  KeyRound,
  LogOut,
  Shield,
  User,
  UserPlus,
} from 'lucide-react';
import { formatMoney, translate, type Locale } from '../i18n';
import type { ExchangeServices } from '../api/services';
import type { ExchangeState } from '../types';
import type { LegalPageKey } from './LegalView';

export type AuthPageMode = 'signin' | 'signup' | 'reset' | 'signout' | 'admin-login';

interface AuthViewProps {
  mode: AuthPageMode;
  state: ExchangeState;
  services: ExchangeServices;
  locale: Locale;
  isDark: boolean;
  onChangeMode: (mode: AuthPageMode) => void;
  onSignIn: (phone: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  onSignUp: (name: string, phone: string, password: string, adult: boolean) => Promise<{ ok: boolean; error?: string }>;
  onAdminSignIn: (phone: string, password: string, totpCode?: string) => Promise<{ ok: boolean; error?: string }>;
  onSignOut: () => Promise<void>;
  onQuickSwitchAccount: (accountId: string) => void;
  onBackToMarkets: () => void;
  onGoToPortfolio: () => void;
  onGoToAdminOps: () => void;
  onOpenLegal?: (page: LegalPageKey) => void;
}

export const AuthView: React.FC<AuthViewProps> = ({
  mode,
  state,
  services,
  locale,
  isDark,
  onChangeMode,
  onSignIn,
  onSignUp,
  onAdminSignIn,
  onSignOut,
  onQuickSwitchAccount,
  onBackToMarkets,
  onGoToPortfolio,
  onGoToAdminOps,
  onOpenLegal,
}) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [adult, setAdult] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Password reset state
  const [resetRequested, setResetRequested] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [resetDone, setResetDone] = useState(false);

  // Sign out completed state
  const [signedOutNow, setSignedOutNow] = useState(false);

  const logoSrc = isDark ? '/logo/lockup-dark.svg' : '/logo/lockup-light.svg';

  const switchMode = (next: AuthPageMode) => {
    setError(null);
    setSignedOutNow(false);
    setResetDone(false);
    onChangeMode(next);
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      if (mode === 'signup') {
        if (!adult) {
          setError(translate(locale, 'auth.ageError'));
          return;
        }
        const res = await onSignUp(name.trim(), phone.trim(), password, adult);
        if (!res.ok) {
          setError(res.error ?? translate(locale, 'state.error'));
          return;
        }
        onBackToMarkets();
        return;
      }

      if (mode === 'admin-login') {
        const res = await onAdminSignIn(phone.trim(), password, totpCode.trim() || undefined);
        if (!res.ok) {
          setError(res.error ?? translate(locale, 'state.error'));
          return;
        }
        onGoToAdminOps();
        return;
      }

      const res = await onSignIn(phone.trim(), password);
      if (!res.ok) {
        setError(res.error ?? translate(locale, 'state.error'));
        return;
      }
      onBackToMarkets();
    } finally {
      setPending(false);
    }
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await services.core.requestPasswordReset(phone.trim());
      if (!res.ok) {
        setError(res.error ?? translate(locale, 'state.error'));
        return;
      }
      setResetRequested(true);
      if (res.data?.token) setResetToken(res.data.token);
    } finally {
      setPending(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const res = await services.core.confirmPasswordReset(resetToken.trim(), password);
      if (!res.ok) {
        setError(res.error ?? translate(locale, 'state.error'));
        return;
      }
      setResetDone(true);
    } finally {
      setPending(false);
    }
  };

  const handleSignOutAction = async () => {
    setError(null);
    setPending(true);
    try {
      await onSignOut();
      setSignedOutNow(true);
    } finally {
      setPending(false);
    }
  };

  const activeOpenOrders = state.orders.filter(
    (o) => o.userId === state.user.id && o.status === 'open'
  ).length;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="mx-auto max-w-[460px] pb-24 pt-2 lg:pb-14"
    >
      {state.user.signedIn && (
        <button
          type="button"
          onClick={onBackToMarkets}
          className="mb-5 inline-flex items-center gap-1.5 text-xs font-bold text-[var(--muted)] transition-colors hover:text-[var(--text)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{translate(locale, 'auth.backToMarkets')}</span>
        </button>
      )}

      <div className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-sm sm:p-7">
        <div className="flex items-center justify-between">
          <img src={logoSrc} alt="Esekoko" className="h-6 w-auto" />
          <div className="flex items-center gap-1 rounded-[8px] border border-[var(--line)] bg-[var(--field)] p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className={`rounded-[6px] px-2.5 py-1 transition-colors ${
                mode === 'signin'
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {translate(locale, 'nav.signIn')}
            </button>
            <button
              type="button"
              onClick={() => switchMode('signup')}
              className={`rounded-[6px] px-2.5 py-1 transition-colors ${
                mode === 'signup'
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {translate(locale, 'nav.signUp')}
            </button>
            <button
              type="button"
              onClick={() => switchMode('admin-login')}
              className={`rounded-[6px] px-2.5 py-1 transition-colors ${
                mode === 'admin-login'
                  ? 'bg-[var(--surface)] text-[var(--primary)] shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {translate(locale, 'role.admin')}
            </button>
          </div>
        </div>

        {/* SIGN OUT PAGE */}
        {mode === 'signout' && (
          <div className="mt-6 space-y-5">
            {state.user.signedIn && !signedOutNow ? (
              <>
                <div>
                  <h1 className="heading-tight text-2xl text-[var(--text)]">
                    {translate(locale, 'auth.signOutTitle')}
                  </h1>
                  <p className="mt-1.5 text-sm text-[var(--muted)]">
                    {translate(locale, 'auth.signOutConfirmDesc')}
                  </p>
                </div>

                <div className="space-y-2 rounded-[12px] border border-[var(--line)] bg-[var(--surface-subtle)] p-4 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[var(--muted)]">
                      {translate(locale, 'account.fullName')}
                    </span>
                    <span className="font-bold text-[var(--text)]">{state.user.name}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[var(--muted)]">
                      {translate(locale, 'account.phone')}
                    </span>
                    <span className="font-bold tabular-nums text-[var(--text)]">
                      {state.user.phone}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[var(--muted)]">
                      {translate(locale, 'nav.wallet')}
                    </span>
                    <span className="font-extrabold tabular-nums text-[var(--text)]">
                      {formatMoney(state.user.balance, locale)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-[var(--muted)]">
                      {translate(locale, 'portfolio.openOrders')}
                    </span>
                    <span className="font-bold tabular-nums text-[var(--text)]">
                      {activeOpenOrders}
                    </span>
                  </div>
                </div>

                <div className="flex flex-col gap-2.5">
                  <button
                    type="button"
                    disabled={pending}
                    onClick={() => void handleSignOutAction()}
                    className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[8px] bg-[var(--no-text)] text-sm font-extrabold text-white transition-opacity hover:opacity-90 disabled:opacity-50"
                  >
                    <LogOut className="h-4 w-4" />
                    <span>{translate(locale, 'nav.signOut')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={onBackToMarkets}
                    className="h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--surface)] text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                  >
                    {translate(locale, 'trade.cancel')}
                  </button>
                </div>
              </>
            ) : (
              <div className="space-y-5 text-center">
                <CheckCircle2 className="mx-auto h-10 w-10 text-[var(--primary)]" />
                <div>
                  <h1 className="heading-tight text-2xl text-[var(--text)]">
                    {translate(locale, 'auth.signOutSuccessTitle')}
                  </h1>
                  <p className="mt-1.5 text-sm text-[var(--muted)]">
                    {services.config.mode === 'mock'
                      ? translate(locale, 'auth.signOutSuccessDesc')
                      : translate(locale, 'auth.signOutBackendSuccessDesc')}
                  </p>
                </div>
                <div className="flex flex-col gap-2.5">
                  <button
                    type="button"
                    onClick={() => switchMode('signin')}
                    className="h-11 w-full rounded-[8px] bg-[var(--primary)] text-sm font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
                  >
                    {translate(locale, 'auth.signInAgain')}
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* PASSWORD RESET PAGE */}
        {mode === 'reset' && (
          <div className="mt-6 space-y-5">
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.04em] text-[var(--primary)]">
                <KeyRound className="h-3.5 w-3.5" />
                <span>Account recovery</span>
              </div>
              <h1 className="heading-tight mt-1 text-2xl text-[var(--text)]">
                {translate(locale, 'auth.resetTitle')}
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
                {translate(locale, 'auth.resetDesc')}
              </p>
            </div>

            {resetDone ? (
              <div className="space-y-4">
                <div className="rounded-[10px] border border-[var(--primary)]/30 bg-[var(--primary)]/10 p-4 text-xs font-bold text-[var(--text)]">
                  {translate(locale, 'auth.resetSuccess')}
                </div>
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="h-11 w-full rounded-[8px] bg-[var(--primary)] text-sm font-extrabold text-[var(--on-primary)] hover:bg-[var(--primary-hover)]"
                >
                  {translate(locale, 'nav.signIn')}
                </button>
              </div>
            ) : !resetRequested ? (
              <form onSubmit={(e) => void handleRequestReset(e)} className="space-y-3.5">
                <div>
                  <label htmlFor="reset-phone" className="text-xs font-bold text-[var(--muted)]">
                    {translate(locale, 'form.phone')}
                  </label>
                  <input
                    id="reset-phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="078 123 4567"
                    className="mt-1 h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm text-[var(--text)] focus:outline-none"
                  />
                </div>
                {error && (
                  <div role="alert" className="rounded-[8px] bg-[var(--no-bg)] px-3 py-2 text-xs font-medium text-[var(--no)]">
                    {error}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={pending}
                  className="h-11 w-full rounded-[8px] bg-[var(--primary)] text-sm font-extrabold text-[var(--on-primary)] hover:bg-[var(--primary-hover)] disabled:opacity-50"
                >
                  {pending ? translate(locale, 'state.loading') : translate(locale, 'auth.resetRequestBtn')}
                </button>
              </form>
            ) : (
              <form onSubmit={(e) => void handleConfirmReset(e)} className="space-y-3.5">
                <div>
                  <label htmlFor="reset-token" className="text-xs font-bold text-[var(--muted)]">
                    {translate(locale, 'auth.resetTokenLabel')}
                  </label>
                  <input
                    id="reset-token"
                    type="text"
                    required
                    value={resetToken}
                    onChange={(e) => setResetToken(e.target.value)}
                    className="mt-1 h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm font-mono text-[var(--text)] focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="reset-password" className="text-xs font-bold text-[var(--muted)]">
                    {translate(locale, 'auth.resetNewPassword')}
                  </label>
                  <input
                    id="reset-password"
                    type="password"
                    minLength={8}
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="mt-1 h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm text-[var(--text)] focus:outline-none"
                  />
                </div>
                {error && (
                  <div role="alert" className="rounded-[8px] bg-[var(--no-bg)] px-3 py-2 text-xs font-medium text-[var(--no)]">
                    {error}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={pending}
                  className="h-11 w-full rounded-[8px] bg-[var(--primary)] text-sm font-extrabold text-[var(--on-primary)] hover:bg-[var(--primary-hover)] disabled:opacity-50"
                >
                  {pending ? translate(locale, 'state.loading') : translate(locale, 'auth.resetConfirmBtn')}
                </button>
              </form>
            )}

            <div className="text-center">
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className="text-xs font-bold text-[var(--muted)] hover:text-[var(--text)]"
              >
                {translate(locale, 'auth.switchToSignIn')}
              </button>
            </div>
          </div>
        )}

        {/* SIGN IN / SIGN UP / ADMIN LOGIN */}
        {(mode === 'signin' || mode === 'signup' || mode === 'admin-login') && (
          <div className="mt-6 space-y-5">
            <div>
              {mode === 'admin-login' && (
                <div className="mb-1 inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-[0.04em] text-[var(--primary)]">
                  <Shield className="h-3.5 w-3.5" />
                  <span>RBAC + TOTP</span>
                </div>
              )}
              <h1 className="heading-tight text-2xl text-[var(--text)]">
                {mode === 'signup'
                  ? translate(locale, 'auth.signUpTitle')
                  : mode === 'admin-login'
                    ? translate(locale, 'auth.adminSignInTitle')
                    : translate(locale, 'auth.signInTitle')}
              </h1>
              <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
                {mode === 'signup'
                  ? translate(locale, 'auth.bonusNote')
                  : mode === 'admin-login'
                    ? translate(locale, 'auth.adminSignInDesc')
                    : services.config.mode === 'mock'
                      ? translate(locale, 'account.modeNote')
                      : translate(locale, 'auth.signInBackendNote')}
              </p>
            </div>

            {mode !== 'admin-login' && services.config.mode === 'mock' && (
              <div className="rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] p-3">
                <div className="mb-2 text-[11px] font-bold text-[var(--muted)]">
                  {translate(locale, 'auth.demoAccountsTitle')}
                </div>
                <div className="grid grid-cols-1 gap-1.5">
                  {state.accounts.slice(0, 4).map((acc) => {
                    const isCurrent = state.user.signedIn && state.user.id === acc.id;
                    return (
                      <button
                        key={acc.id}
                        type="button"
                        onClick={() => {
                          onQuickSwitchAccount(acc.id);
                          if (acc.isAdmin) onGoToAdminOps();
                          else onBackToMarkets();
                        }}
                        className={`flex items-center justify-between rounded-[8px] border px-3 py-2 text-left text-xs transition-colors ${
                          isCurrent
                            ? 'border-[var(--primary)] bg-[var(--surface)] font-bold text-[var(--text)]'
                            : 'border-transparent bg-[var(--surface)]/70 text-[var(--text)] hover:bg-[var(--surface)]'
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          {acc.isAdmin ? (
                            <Shield className="h-3.5 w-3.5 text-[var(--primary)]" />
                          ) : (
                            <User className="h-3.5 w-3.5 text-[var(--muted)]" />
                          )}
                          <span>{acc.name}</span>
                        </span>
                        <span className="text-[11px] text-[var(--muted)]">
                          {acc.isAdmin
                            ? translate(locale, 'role.admin')
                            : translate(locale, 'role.trader')}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-3.5">
              {mode === 'signup' && (
                <div>
                  <label htmlFor="page-auth-name" className="text-xs font-bold text-[var(--muted)]">
                    {translate(locale, 'form.name')}
                  </label>
                  <input
                    id="page-auth-name"
                    type="text"
                    required
                    minLength={2}
                    maxLength={60}
                    autoComplete="name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="mt-1 h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm text-[var(--text)] focus:outline-none"
                  />
                </div>
              )}

              <div>
                <label htmlFor="page-auth-phone" className="text-xs font-bold text-[var(--muted)]">
                  {translate(locale, 'form.phone')}
                </label>
                <input
                  id="page-auth-phone"
                  type="tel"
                  required
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="078 123 4567"
                  className="mt-1 h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm text-[var(--text)] focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="page-auth-password" className="text-xs font-bold text-[var(--muted)]">
                  {translate(locale, 'form.password')}
                </label>
                <input
                  id="page-auth-password"
                  type="password"
                  required
                  minLength={mode === 'signup' ? 8 : undefined}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="mt-1 h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm text-[var(--text)] focus:outline-none"
                />
              </div>

              {mode === 'admin-login' && (
                <div>
                  <label htmlFor="page-auth-totp" className="text-xs font-bold text-[var(--muted)]">
                    {translate(locale, 'auth.totpCodeLabel')}
                  </label>
                  <input
                    id="page-auth-totp"
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    value={totpCode}
                    onChange={(e) => setTotpCode(e.target.value.replace(/[^\d]/g, '').slice(0, 6))}
                    placeholder="123456"
                    className="mt-1 h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm tabular-nums text-[var(--text)] focus:outline-none"
                  />
                </div>
              )}

              {mode === 'signup' && (
                <label className="flex cursor-pointer items-center gap-2.5 pt-1 text-xs font-medium text-[var(--text)]">
                  <input
                    type="checkbox"
                    checked={adult}
                    onChange={(e) => {
                      setAdult(e.target.checked);
                      setError(null);
                    }}
                    className="h-4 w-4 accent-[var(--primary)]"
                  />
                  <span>{translate(locale, 'form.adult')}</span>
                </label>
              )}

              {error && (
                <div role="alert" className="rounded-[8px] bg-[var(--no-bg)] px-3 py-2 text-xs font-medium text-[var(--no)]">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={pending || (mode === 'signup' && !adult)}
                className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[8px] bg-[var(--primary)] text-sm font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)] disabled:opacity-50"
              >
                {mode === 'signup' && <UserPlus className="h-4 w-4" />}
                {mode === 'admin-login' && <Shield className="h-4 w-4" />}
                <span>
                  {pending
                    ? translate(locale, 'state.loading')
                    : mode === 'signup'
                      ? translate(locale, 'nav.signUp')
                      : translate(locale, 'nav.signIn')}
                </span>
              </button>
            </form>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--line)] pt-4 text-xs">
              <button
                type="button"
                onClick={() => switchMode(mode === 'signup' ? 'signin' : 'signup')}
                className="font-bold text-[var(--muted)] hover:text-[var(--text)]"
              >
                {mode === 'signup'
                  ? translate(locale, 'auth.switchToSignIn')
                  : translate(locale, 'auth.switchToSignUp')}
              </button>
              {mode === 'signin' && (
                <button
                  type="button"
                  onClick={() => switchMode('reset')}
                  className="font-bold text-[var(--primary)] hover:underline"
                >
                  {translate(locale, 'auth.forgotPassword')}
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {onOpenLegal && (
        <div className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[11px] font-medium text-[var(--muted)]">
          {(
            [
              ['terms', 'legal.termsTitle'],
              ['rules', 'legal.rulesTitle'],
              ['privacy', 'legal.privacyTitle'],
              ['responsible-play', 'legal.responsibleTitle'],
            ] as const
          ).map(([page, labelKey]) => (
            <button
              key={page}
              type="button"
              onClick={() => onOpenLegal(page)}
              className="transition-colors hover:text-[var(--text)]"
            >
              {translate(locale, labelKey)}
            </button>
          ))}
        </div>
      )}
    </motion.div>
  );
};
