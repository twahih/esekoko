import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { LogOut, Shield, User, X } from 'lucide-react';
import { translate, type Locale } from '../i18n';
import type { ExchangeState } from '../types';

interface AuthModalProps {
  mode: 'signin' | 'signup' | 'admin';
  state: ExchangeState;
  locale: Locale;
  isDark: boolean;
  onClose: () => void;
  onSwitchMode: (mode: 'signin' | 'signup' | 'admin') => void;
  onSignIn: (phone: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  onSignUp: (name: string, phone: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  onAdminSignIn: (
    phone: string,
    password: string,
    totpCode?: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  onSignOut: () => void;
  onQuickSwitchAccount: (accountId: string) => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  mode,
  state,
  locale,
  isDark,
  onClose,
  onSwitchMode,
  onSignIn,
  onSignUp,
  onAdminSignIn,
  onSignOut,
  onQuickSwitchAccount,
}) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [isAdult, setIsAdult] = useState(true);
  const [totpCode, setTotpCode] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === 'signup') {
      if (!isAdult) {
        setError(translate(locale, 'auth.ageError'));
        return;
      }
      const res = await onSignUp(name, phone, password);
      if (!res.ok) {
        setError(res.error ?? translate(locale, 'state.error'));
        return;
      }
      onClose();
      return;
    }

    const res = mode === 'admin'
      ? await onAdminSignIn(phone, password, totpCode || undefined)
      : await onSignIn(phone, password);
    if (!res.ok) {
      setError(res.error ?? translate(locale, 'state.error'));
      return;
    }
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#08140F]/55 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 8 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-xl"
      >
        <div className="flex items-start justify-between">
          <div>
            <img
              src={isDark ? '/logo/lockup-dark.svg' : '/logo/lockup-light.svg'}
              alt="Esekoko"
              className="h-6 w-auto"
            />
            <h2 className="heading-tight mt-4 text-xl text-[var(--text)]">
              {state.user.signedIn
                ? state.user.name
                : mode === 'signin'
                  ? translate(locale, 'auth.signInTitle')
                  : mode === 'admin'
                    ? 'Secure admin sign-in'
                    : translate(locale, 'auth.signUpTitle')}
            </h2>
            {state.user.signedIn ? (
              <p className="mt-0.5 text-xs text-[var(--muted)]">
                {state.user.phone} ·{' '}
                {state.user.isAdmin
                  ? translate(locale, 'role.admin')
                  : translate(locale, 'role.trader')}
              </p>
            ) : (
              mode === 'signup' && (
                <p className="mt-1 text-xs text-[var(--muted)]">
                  {translate(locale, 'auth.bonusNote')}
                </p>
              )
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={translate(locale, 'trade.cancel')}
            className="flex h-9 w-9 items-center justify-center rounded-[8px] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Account switcher for play-mode demo workflow (Trader vs Admin reviewer) */}
        <div className="mt-5 rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] p-3">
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
                    onClose();
                  }}
                  className={`flex items-center justify-between rounded-[8px] border px-3 py-2 text-left text-xs transition-colors ${
                    isCurrent
                      ? 'border-[var(--primary)] bg-[var(--surface)] font-bold text-[var(--text)]'
                      : 'border-transparent bg-[var(--surface)]/60 text-[var(--text)] hover:bg-[var(--surface)]'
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

        {state.user.signedIn && (
          <button
            type="button"
            onClick={() => {
              onSignOut();
              onClose();
            }}
            className="mt-3 flex h-10 w-full items-center justify-center gap-2 rounded-[8px] border border-[var(--line)] bg-[var(--surface)] text-xs font-bold text-[var(--no)] transition-colors hover:bg-[var(--no-bg)]"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>{translate(locale, 'nav.signOut')}</span>
          </button>
        )}

        <form onSubmit={handleSubmit} className="mt-5 space-y-3 border-t border-[var(--line)] pt-4">
          {mode === 'signup' && (
            <div>
              <label htmlFor="auth-name" className="text-xs font-bold text-[var(--muted)]">
                {translate(locale, 'form.name')}
              </label>
              <input
                id="auth-name"
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="mt-1 h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm text-[var(--text)] focus:outline-none"
              />
            </div>
          )}

          <div>
            <label htmlFor="auth-phone" className="text-xs font-bold text-[var(--muted)]">
              {translate(locale, 'form.phone')}
            </label>
            <input
              id="auth-phone"
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="078 123 4567"
              required
              className="mt-1 h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm text-[var(--text)] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="text-xs font-bold text-[var(--muted)]">
              {translate(locale, 'form.password')}
            </label>
            <input
              id="auth-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
              className="mt-1 h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm text-[var(--text)] focus:outline-none"
            />
          </div>

          {mode === 'admin' && (
            <div>
              <label htmlFor="auth-totp" className="text-xs font-bold text-[var(--muted)]">
                TOTP code (if enabled)
              </label>
              <input
                id="auth-totp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                className="mt-1 h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-sm text-[var(--text)] focus:outline-none"
              />
            </div>
          )}

          {mode === 'signup' && (
            <label className="flex cursor-pointer items-center gap-2.5 pt-1 text-xs font-medium text-[var(--text)]">
              <input
                type="checkbox"
                checked={isAdult}
                onChange={(e) => {
                  setIsAdult(e.target.checked);
                  setError(null);
                }}
                className="h-4 w-4 accent-[var(--primary)]"
              />
              <span>{translate(locale, 'form.adult')}</span>
            </label>
          )}

          {error && (
            <div
              role="alert"
              className="rounded-[8px] bg-[var(--no-bg)] px-3 py-2 text-xs font-medium text-[var(--no)]"
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            className="mt-1 h-11 w-full rounded-[8px] bg-[var(--primary)] text-sm font-bold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
          >
            {mode === 'signin'
              ? translate(locale, 'nav.signIn')
              : mode === 'admin'
                ? 'Admin sign-in'
                : translate(locale, 'nav.signUp')}
          </button>
        </form>

        <div className="mt-3 text-center">
          <button
            type="button"
            onClick={() => {
              setError(null);
              onSwitchMode(mode === 'signin' ? 'signup' : 'signin');
            }}
            className="text-xs font-bold text-[var(--muted)] hover:text-[var(--text)]"
          >
            {mode === 'signin'
              ? translate(locale, 'auth.switchToSignUp')
              : translate(locale, 'auth.switchToSignIn')}
          </button>
          {mode !== 'admin' && (
            <button
              type="button"
              onClick={() => {
                setError(null);
                onSwitchMode('admin');
              }}
              className="ml-4 text-xs font-bold text-[var(--muted)] hover:text-[var(--text)]"
            >
              Admin sign-in
            </button>
          )}
        </div>
      </motion.div>
    </div>
  );
};
