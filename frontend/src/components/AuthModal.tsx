import React, { useState } from 'react';
import { motion } from 'framer-motion';
import { Eye, EyeOff, LogOut, User, X } from 'lucide-react';
import { translate, type Locale } from '../i18n';
import type { ExchangeState } from '../types';

import type { AuthPageMode } from './AuthView';

interface AuthModalProps {
  mode: 'signin' | 'signup';
  state: ExchangeState;
  locale: Locale;
  isDark: boolean;
  onClose: () => void;
  onSwitchMode: (mode: 'signin' | 'signup') => void;
  onOpenFullPage?: (mode: AuthPageMode) => void;
  onSignIn: (phone: string, password: string) => { ok: boolean; error?: string };
  onSignUp: (name: string, phone: string, password: string) => { ok: boolean; error?: string };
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
  onOpenFullPage,
  onSignIn,
  onSignUp,
  onSignOut,
  onQuickSwitchAccount,
}) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isAdult, setIsAdult] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (mode === 'signup') {
      if (!isAdult) {
        setError(translate(locale, 'auth.ageError'));
        return;
      }
      const res = onSignUp(name, phone, password);
      if (!res.ok) {
        setError(res.error ?? translate(locale, 'state.error'));
        return;
      }
      onClose();
      return;
    }

    const res = onSignIn(phone, password);
    if (!res.ok) {
      setError(res.error ?? translate(locale, 'state.error'));
      return;
    }
    onClose();
  };

  return (
    <div
      className="glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.97, y: 8 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        onClick={(e) => e.stopPropagation()}
        className="glass-modal max-h-[90vh] w-full max-w-md min-w-0 overflow-y-auto overflow-x-hidden rounded-[16px] p-4 sm:p-6"
      >
        <div className="flex items-start justify-between gap-2">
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

        {/* Account switcher for play-mode demo workflow (Trader accounts only) */}
        <div className="mt-5 rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] p-3">
          <div className="mb-2 text-[11px] font-bold text-[var(--muted)]">
            {translate(locale, 'auth.demoAccountsTitle')}
          </div>
          <div className="grid grid-cols-1 gap-1.5">
            {state.accounts
              .filter((acc) => !acc.isAdmin)
              .slice(0, 4)
              .map((acc) => {
                const isCurrent = state.user.signedIn && state.user.id === acc.id;
                return (
                  <button
                    key={acc.id}
                    type="button"
                    onClick={() => {
                      onQuickSwitchAccount(acc.id);
                      onClose();
                    }}
                    className={`flex min-w-0 items-center justify-between gap-2 rounded-[8px] border px-3 py-2 text-left text-xs transition-colors ${
                      isCurrent
                        ? 'border-[var(--primary)] bg-[var(--surface)] font-bold text-[var(--text)]'
                        : 'border-transparent bg-[var(--surface)]/60 text-[var(--text)] hover:bg-[var(--surface)]'
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <User className="h-3.5 w-3.5 shrink-0 text-[var(--muted)]" />
                      <span className="truncate">{acc.name}</span>
                    </span>
                    <span className="shrink-0 text-[11px] text-[var(--muted)]">
                      {translate(locale, 'role.trader')}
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
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="mt-1 h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-base text-[var(--text)] focus:border-[var(--primary)] focus:outline-none sm:text-sm"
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
              inputMode="tel"
              autoComplete="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="078 123 4567"
              required
              className="mt-1 h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-base tabular-nums text-[var(--text)] focus:border-[var(--primary)] focus:outline-none sm:text-sm"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="text-xs font-bold text-[var(--muted)]">
              {translate(locale, 'form.password')}
            </label>
            <div className="relative mt-1">
              <input
                id="auth-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="h-11 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] pl-3 pr-11 text-base text-[var(--text)] focus:border-[var(--primary)] focus:outline-none sm:text-sm"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-[6px] text-[var(--muted)] transition-colors hover:text-[var(--text)]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {mode === 'signup' && (
            <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 pt-1 text-xs font-medium text-[var(--text)]">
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
            <div className="break-words rounded-[8px] bg-[var(--no-bg)] px-3 py-2 text-xs font-medium text-[var(--no)]">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={mode === 'signup' && !isAdult}
            className="mt-1 h-11 w-full rounded-[8px] bg-[var(--primary)] text-sm font-bold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
          >
            {mode === 'signin'
              ? translate(locale, 'nav.signIn')
              : translate(locale, 'nav.signUp')}
          </button>
        </form>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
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
          {onOpenFullPage && (
            <div className="flex items-center gap-3 text-xs font-bold">
              {mode === 'signin' && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenFullPage('reset');
                  }}
                  className="text-[var(--primary)] hover:underline"
                >
                  {translate(locale, 'auth.forgotPassword')}
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenFullPage(mode);
                }}
                className="text-[var(--muted)] hover:text-[var(--text)]"
              >
                {translate(locale, 'auth.openFullPage')}
              </button>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};
