import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeftRight,
  Bell,
  CheckCircle2,
  ChevronRight,
  Globe,
  MessageSquarePlus,
  Moon,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  Star,
  Sun,
  TrendingUp,
  UserRound,
} from 'lucide-react';
import { formatMoney, formatNumber, translate, type Locale } from '../i18n';
import type { ExchangeServices } from '../api/services';
import type { BackendSessionInfo } from '../api/contracts';
import type { ExchangeState } from '../types';
import type { DiscoveryViewMode } from './MarketCard';

interface AccountViewProps {
  state: ExchangeState;
  services?: ExchangeServices;
  locale: Locale;
  isDark: boolean;
  viewMode: DiscoveryViewMode;
  unreadNotifCount: number;
  onNavigate: (view: 'portfolio' | 'wallet' | 'watchlist' | 'suggestions') => void;
  onOpenNotifications: () => void;
  onOpenAuth: (mode: 'signin' | 'signup') => void;
  onSwitchAccount: (accountId: string) => void;
  onUpdateLimit: (newLimit: number) => void;
  onToggleBreak: () => void;
  onToggleViewMode: () => void;
  onCycleLocale: () => void;
  onToggleTheme: () => void;
  onResetDemo: () => void;
  onSignOut: () => void;
  onNotify?: (msg: string) => void;
}

const LIMIT_PRESETS = [10_000, 25_000, 50_000, 100_000, 250_000];

export const AccountView: React.FC<AccountViewProps> = ({
  state,
  services,
  locale,
  isDark,
  viewMode,
  unreadNotifCount,
  onNavigate,
  onOpenNotifications,
  onOpenAuth,
  onSwitchAccount,
  onUpdateLimit,
  onToggleBreak,
  onToggleViewMode,
  onCycleLocale,
  onToggleTheme,
  onResetDemo,
  onSignOut,
  onNotify,
}) => {
  const [limitDraft, setLimitDraft] = useState<number>(state.user.dailyDepositLimit);
  const [confirmReset, setConfirmReset] = useState(false);
  const [kycStatus, setKycStatus] = useState<'none' | 'pending' | 'verified'>('none');
  const [phoneVerified, setPhoneVerified] = useState<boolean>(Boolean(state.user.phoneVerified));
  const [demoSmsCode, setDemoSmsCode] = useState('');
  const [smsCodeInput, setSmsCodeInput] = useState('');
  const [phoneBusy, setPhoneBusy] = useState(false);
  const [nationalId, setNationalId] = useState('');
  const [birthDate, setBirthDate] = useState('1995-01-01');
  const [excludeDays, setExcludeDays] = useState(7);
  const [serverSessions, setServerSessions] = useState<BackendSessionInfo[]>([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);

  const isBackend = services?.core.kind === 'backend';
  const [smsMode, setSmsMode] = useState<'real' | 'demo_on_screen' | 'unconfigured' | 'unknown'>(
    isBackend ? 'unknown' : 'demo_on_screen'
  );

  useEffect(() => {
    setLimitDraft(state.user.dailyDepositLimit);
  }, [state.user.id, state.user.dailyDepositLimit]);

  useEffect(() => {
    if (!services || !state.user.signedIn) return;
    let active = true;
    void services.core.getMe().then((res) => {
      if (active && res.ok && res.data) {
        setKycStatus(res.data.kyc_status);
        if (typeof res.data.phone_verified !== 'undefined') {
          setPhoneVerified(Boolean(res.data.phone_verified));
        }
      }
    });
    if (services.core.kind === 'backend' && services.core.listSessions) {
      setSessionsLoading(true);
      void services.core.listSessions().then((res) => {
        if (!active) return;
        setSessionsLoading(false);
        if (res.ok && res.data) {
          setServerSessions(res.data);
        }
      });
    }
    if (services.core.kind === 'backend') {
      void services.core.getHealth().then((res) => {
        if (!active) return;
        if (res.ok && res.data?.capabilities?.sms_mode) {
          setSmsMode(res.data.capabilities.sms_mode);
        }
      });
    } else {
      setSmsMode('demo_on_screen');
    }
    return () => {
      active = false;
    };
  }, [services, state.user.id, state.user.signedIn]);

  const sideLinks: Array<{
    key: string;
    label: string;
    Icon: React.FC<{ className?: string }>;
    active?: boolean;
    badge?: number;
    onClick: () => void;
  }> = [
    {
      key: 'account',
      label: translate(locale, 'account.title'),
      Icon: UserRound,
      active: true,
      onClick: () => {},
    },
    {
      key: 'portfolio',
      label: translate(locale, 'kalshi.portfolioActivity'),
      Icon: TrendingUp,
      onClick: () => onNavigate('portfolio'),
    },
    {
      key: 'wallet',
      label: translate(locale, 'account.transfers'),
      Icon: ArrowLeftRight,
      onClick: () => onNavigate('wallet'),
    },
    {
      key: 'watchlist',
      label: translate(locale, 'kalshi.watchlist'),
      Icon: Star,
      onClick: () => onNavigate('watchlist'),
    },
    {
      key: 'suggestions',
      label: translate(locale, 'nav.suggest'),
      Icon: MessageSquarePlus,
      onClick: () => onNavigate('suggestions'),
    },
    {
      key: 'notifications',
      label: translate(locale, 'nav.notifications'),
      Icon: Bell,
      badge: unreadNotifCount,
      onClick: onOpenNotifications,
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="pb-24 lg:pb-12"
    >
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[1fr_270px]">
        {/* Left main column matching Kalshi Account & security layout */}
        <div className="min-w-0 max-w-[700px] space-y-8">
          <div>
            <h1 className="heading-tight text-2xl text-[var(--text)] sm:text-[30px]">
              {translate(locale, 'account.title')}
            </h1>
            <p className="mt-1 text-sm text-[var(--muted)]">
              {isBackend
                ? translate(locale, 'account.modeNoteBackend')
                : translate(locale, 'account.modeNote')}
            </p>
          </div>

          {/* Profile Info Card */}
          <section className="overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
            <div className="divide-y divide-[var(--line)]">
              <div className="flex items-center justify-between gap-4 px-5 py-4">
                <div>
                  <div className="text-xs font-medium text-[var(--muted)]">
                    {translate(locale, 'account.fullName')}
                  </div>
                  <div className="mt-0.5 text-sm font-bold text-[var(--text)]">
                    {state.user.signedIn ? state.user.name : translate(locale, 'nav.signIn')}
                  </div>
                </div>
                {!state.user.signedIn && (
                  <button
                    type="button"
                    onClick={() => onOpenAuth('signin')}
                    className="h-8 rounded-[8px] bg-[var(--primary)] px-3 text-xs font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
                  >
                    {translate(locale, 'nav.signIn')}
                  </button>
                )}
              </div>

              <div className="flex items-center justify-between gap-4 px-5 py-4">
                <div>
                  <div className="text-xs font-medium text-[var(--muted)]">
                    {translate(locale, 'account.phone')}
                  </div>
                  <div className="mt-0.5 text-sm font-bold tabular-nums text-[var(--text)]">
                    {state.user.phone || '—'}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-4 px-5 py-4">
                <div>
                  <div className="text-xs font-medium text-[var(--muted)]">
                    {translate(locale, 'account.role')}
                  </div>
                  <div className="mt-0.5 text-sm font-bold text-[var(--text)]">
                    {state.user.isAdmin
                      ? translate(locale, 'role.admin')
                      : translate(locale, 'role.trader')}
                  </div>
                </div>
                <span className="text-xs font-bold tabular-nums text-[var(--muted)]">
                  {formatMoney(state.user.balance, locale)}
                </span>
              </div>

              {state.user.signedIn && (
                <div className="px-5 py-4">
                  <button
                    type="button"
                    onClick={onSignOut}
                    className="text-sm font-bold text-[var(--no-text)] transition-opacity hover:opacity-80"
                  >
                    {translate(locale, 'nav.signOut')}
                  </button>
                </div>
              )}
            </div>
          </section>

          {/* Session Management */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-extrabold text-[var(--text)]">
                  {translate(locale, 'account.sessionsTitle')}
                </h2>
                <p className="mt-0.5 text-sm text-[var(--muted)]">
                  {translate(locale, 'account.sessionsDesc')}
                </p>
              </div>
              {isBackend && state.user.signedIn && serverSessions.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    if (!services?.core.revokeAllSessions) return;
                    void services.core.revokeAllSessions(true).then((res) => {
                      if (!res.ok) {
                        onNotify?.(res.error ?? 'Failed to revoke other sessions.');
                        return;
                      }
                      setServerSessions((prev) => prev.filter((s) => s.current));
                      onNotify?.(`Logged out ${res.data?.revoked ?? 0} other device(s).`);
                    });
                  }}
                  className="h-8 rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
                >
                  Log out other devices
                </button>
              )}
            </div>
            {isBackend ? (
              <div className="divide-y divide-[var(--line)] overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
                {!state.user.signedIn ? (
                  <div className="px-5 py-4 text-xs text-[var(--muted)]">
                    Sign in to view and manage active sessions.
                  </div>
                ) : sessionsLoading ? (
                  <div className="px-5 py-4 text-xs text-[var(--muted)]">
                    {translate(locale, 'state.loading')}
                  </div>
                ) : serverSessions.length === 0 ? (
                  <div className="px-5 py-4 text-xs text-[var(--muted)]">
                    No active sessions found.
                  </div>
                ) : (
                  serverSessions.map((sess) => (
                    <div
                      key={sess.id}
                      className="flex items-center justify-between gap-4 px-5 py-4"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-bold text-[var(--text)]">
                            {sess.user_agent || 'Browser session'}
                          </span>
                          {sess.current && (
                            <span className="text-xs font-bold text-[var(--primary)]">
                              {translate(locale, 'account.currentSession')}
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 text-xs tabular-nums text-[var(--muted)]">
                          {sess.ip || 'Unknown IP'}
                          {sess.created
                            ? ` · ${new Date(sess.created * 1000).toLocaleString()}`
                            : ''}
                          {sess.admin_2fa_verified ? ' · 2FA' : ''}
                        </div>
                      </div>
                      {!sess.current && (
                        <button
                          type="button"
                          onClick={() => {
                            if (!services?.core.revokeSession) return;
                            void services.core.revokeSession(sess.id).then((res) => {
                              if (!res.ok) {
                                onNotify?.(res.error ?? 'Failed to revoke session.');
                                return;
                              }
                              setServerSessions((prev) => prev.filter((item) => item.id !== sess.id));
                              onNotify?.('Session revoked.');
                            });
                          }}
                          className="h-8 shrink-0 rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 text-xs font-bold text-[var(--no-text)] transition-colors hover:bg-[var(--field)]"
                        >
                          Revoke
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            ) : (
              <div className="divide-y divide-[var(--line)] overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
                {state.accounts
                  .filter((acct) => !acct.isAdmin)
                  .map((acct) => {
                    const isActive = state.user.signedIn && state.user.id === acct.id;
                    return (
                      <div
                        key={acct.id}
                        className="flex items-center justify-between gap-4 px-5 py-4"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-[var(--text)]">{acct.name}</span>
                            {isActive && (
                              <span className="text-xs font-bold text-[var(--primary)]">
                                {translate(locale, 'account.currentSession')}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-xs tabular-nums text-[var(--muted)]">
                            {acct.phone} · {translate(locale, 'role.trader')}
                          </div>
                        </div>
                      {!isActive && (
                        <button
                          type="button"
                          onClick={() => onSwitchAccount(acct.id)}
                          className="h-8 shrink-0 rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]"
                        >
                          {translate(locale, 'account.switchBtn')}
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* App & Trade Settings */}
          <section className="space-y-3">
            <h2 className="text-lg font-extrabold text-[var(--text)]">
              {translate(locale, 'account.preferencesTitle')}
            </h2>
            <div className="divide-y divide-[var(--line)] overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)]">
              <button
                type="button"
                onClick={onToggleViewMode}
                className="flex w-full items-center justify-between px-5 py-4 text-left transition-colors hover:bg-[var(--field)]/50"
              >
                <span className="flex items-center gap-3 text-sm font-bold text-[var(--text)]">
                  <SlidersHorizontal className="h-4 w-4 text-[var(--muted)]" />
                  <span>{translate(locale, 'account.tradeSettings')}</span>
                </span>
                <span className="flex items-center gap-1.5 text-xs font-bold text-[var(--muted)]">
                  <span>
                    {viewMode === 'prediction'
                      ? translate(locale, 'kalshi.modePrediction')
                      : translate(locale, 'kalshi.modeTrader')}
                  </span>
                  <ChevronRight className="h-4 w-4" />
                </span>
              </button>

              <button
                type="button"
                onClick={onCycleLocale}
                className="flex w-full items-center justify-between px-5 py-4 text-left transition-colors hover:bg-[var(--field)]/50"
              >
                <span className="flex items-center gap-3 text-sm font-bold text-[var(--text)]">
                  <Globe className="h-4 w-4 text-[var(--muted)]" />
                  <span>{translate(locale, 'kalshi.language')}</span>
                </span>
                <span className="flex items-center gap-1.5 text-xs font-extrabold uppercase text-[var(--muted)]">
                  <span>{locale.toUpperCase()}</span>
                  <ChevronRight className="h-4 w-4" />
                </span>
              </button>

              <button
                type="button"
                onClick={onToggleTheme}
                className="flex w-full items-center justify-between px-5 py-4 text-left transition-colors hover:bg-[var(--field)]/50"
              >
                <span className="flex items-center gap-3 text-sm font-bold text-[var(--text)]">
                  {isDark ? (
                    <Sun className="h-4 w-4 text-[var(--muted)]" />
                  ) : (
                    <Moon className="h-4 w-4 text-[var(--muted)]" />
                  )}
                  <span>
                    {isDark
                      ? translate(locale, 'nav.themeLight')
                      : translate(locale, 'nav.themeDark')}
                  </span>
                </span>
                <ChevronRight className="h-4 w-4 text-[var(--muted)]" />
              </button>
            </div>
          </section>

          {/* Responsible Risk Management */}
          <section className="space-y-3">
            <div>
              <h2 className="text-lg font-extrabold text-[var(--text)]">
                {translate(locale, 'account.riskTitle')}
              </h2>
              <p className="mt-0.5 text-sm text-[var(--muted)]">
                {translate(locale, 'account.riskDesc')}
              </p>
            </div>
            <div className="space-y-5 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
              <div className="space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-[var(--muted)]">
                    {translate(locale, 'limits.deposit')}
                  </span>
                  <span className="font-extrabold tabular-nums text-[var(--text)]">
                    {formatMoney(limitDraft, locale)}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {LIMIT_PRESETS.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setLimitDraft(preset)}
                      className={`h-8 rounded-[8px] border px-3 text-xs font-bold tabular-nums transition-colors ${
                        limitDraft === preset
                          ? 'border-[var(--text)] bg-[var(--text)] text-[var(--bg)]'
                          : 'border-[var(--line)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--field)]'
                      }`}
                    >
                      {formatNumber(preset, locale)}
                    </button>
                  ))}
                </div>
                {limitDraft !== state.user.dailyDepositLimit && (
                  <button
                    type="button"
                    onClick={() => onUpdateLimit(limitDraft)}
                    className="mt-1 h-9 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
                  >
                    {translate(locale, 'account.saveLimit')}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-4">
                <div>
                  <div className="text-sm font-bold text-[var(--text)]">
                    {state.user.onBreak
                      ? translate(locale, 'limits.breakActive')
                      : translate(locale, 'limits.pauseHint')}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onToggleBreak}
                  className={`h-9 shrink-0 rounded-[8px] px-4 text-xs font-bold transition-colors ${
                    state.user.onBreak
                      ? 'bg-[var(--primary)] text-[var(--on-primary)] hover:bg-[var(--primary-hover)]'
                      : 'border border-[var(--line)] bg-[var(--surface-subtle)] text-[var(--text)] hover:bg-[var(--field)]'
                  }`}
                >
                  {state.user.onBreak
                    ? translate(locale, 'limits.resume')
                    : translate(locale, 'limits.break')}
                </button>
              </div>

              {services && state.user.signedIn && (
                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--line)] pt-4">
                  <div className="text-xs font-medium text-[var(--muted)]">
                    Self-exclusion (cancels open orders)
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="Self-exclusion days"
                      value={excludeDays}
                      onChange={(e) => setExcludeDays(Number(e.target.value))}
                      className="h-8 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-2 text-xs font-bold text-[var(--text)]"
                    >
                      <option value={7}>7 days</option>
                      <option value={30}>30 days</option>
                      <option value={90}>90 days</option>
                      <option value={365}>1 year</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => {
                        void services.core.selfExclude(excludeDays).then((res) => {
                          onNotify?.(
                            res.ok
                              ? `Self-exclusion enabled for ${excludeDays} days.`
                              : (res.error ?? 'Failed to apply self-exclusion.')
                          );
                        });
                      }}
                      className="h-8 rounded-[8px] border border-[var(--line)] px-3 text-xs font-bold text-[var(--no-text)] hover:bg-[var(--field)]"
                    >
                      Exclude
                    </button>
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* Phone verification (backend Phase 3 OTP flow) */}
          {services && state.user.signedIn && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Smartphone className="h-4 w-4 text-[var(--primary)]" />
                  <h2 className="text-lg font-extrabold text-[var(--text)]">
                    {translate(locale, 'account.phoneVerifyTitle')}
                  </h2>
                </div>
                <span
                  className={`rounded-[6px] border px-2.5 py-0.5 text-[11px] font-extrabold uppercase ${
                    phoneVerified
                      ? 'border-[var(--primary)]/30 bg-[var(--primary)]/10 text-[var(--primary)]'
                      : 'border-[var(--line)] bg-[var(--field)] text-[var(--muted)]'
                  }`}
                >
                  {phoneVerified ? 'verified' : 'unverified'}
                </span>
              </div>

              {phoneVerified ? (
                <div className="flex items-center gap-2 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-4 text-xs font-bold text-[var(--primary)]">
                  <CheckCircle2 className="h-4 w-4 shrink-0" />
                  <span>{translate(locale, 'account.phoneVerified')}</span>
                </div>
              ) : smsMode === 'unconfigured' ? (
                <div className="rounded-[12px] border border-[var(--no)]/30 bg-[var(--no-bg)] px-5 py-4 text-xs font-medium text-[var(--no)]">
                  {translate(locale, 'account.phoneVerifyUnavailable')}
                </div>
              ) : (
                <div className="space-y-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
                  <p className="text-xs text-[var(--muted)]">
                    {smsMode === 'demo_on_screen'
                      ? translate(locale, 'account.phoneVerifyDesc')
                      : translate(locale, 'account.phoneVerifyDescSms')}
                  </p>
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={phoneBusy}
                      onClick={() => {
                        setPhoneBusy(true);
                        void services.core.startPhoneVerification().then((res) => {
                          setPhoneBusy(false);
                          if (!res.ok) {
                            onNotify?.(res.error ?? 'Failed to start verification');
                            return;
                          }
                          if (res.data?.code) {
                            setDemoSmsCode(res.data.code);
                            onNotify?.('Simulated test code generated (fake SMS adapter).');
                          } else if (res.data?.simulated) {
                            onNotify?.(translate(locale, 'account.phoneVerifyUnavailable'));
                          } else {
                            onNotify?.('Verification code sent via SMS.');
                          }
                        });
                      }}
                      className="h-9 rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3.5 text-xs font-bold text-[var(--text)] hover:bg-[var(--field)] disabled:opacity-50"
                    >
                      {smsMode === 'demo_on_screen'
                        ? translate(locale, 'account.sendCode')
                        : translate(locale, 'account.sendCodeSms')}
                    </button>
                    {demoSmsCode && (
                      <span className="rounded-[6px] bg-[var(--primary)]/10 px-2.5 py-1 text-xs font-extrabold tabular-nums text-[var(--primary)]">
                        {translate(locale, 'account.demoCodeShown', { code: demoSmsCode })}
                      </span>
                    )}
                  </div>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      setPhoneBusy(true);
                      void services.core.verifyPhone(smsCodeInput).then((res) => {
                        setPhoneBusy(false);
                        if (!res.ok) {
                          onNotify?.(res.error ?? 'Verification failed');
                          return;
                        }
                        setPhoneVerified(true);
                        setSmsCodeInput('');
                        onNotify?.(translate(locale, 'account.phoneVerified'));
                      });
                    }}
                    className="flex flex-wrap items-end gap-2.5 pt-1"
                  >
                    <label className="flex-1 min-w-[180px] space-y-1">
                      <span className="text-[11px] font-bold text-[var(--muted)]">
                        {translate(locale, 'account.codeLabel')}
                      </span>
                      <input
                        type="text"
                        inputMode="numeric"
                        minLength={6}
                        maxLength={6}
                        required
                        value={smsCodeInput}
                        onChange={(e) =>
                          setSmsCodeInput(e.target.value.replace(/[^\d]/g, '').slice(0, 6))
                        }
                        placeholder="123456"
                        className="h-10 w-full rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs font-bold tabular-nums text-[var(--text)]"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={phoneBusy}
                      className="h-10 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-extrabold text-[var(--on-primary)] hover:bg-[var(--primary-hover)] disabled:opacity-50"
                    >
                      {translate(locale, 'account.verifyBtn')}
                    </button>
                  </form>
                </div>
              )}
            </section>
          )}

          {/* Identity Verification (KYC — manual Admin review required) */}
          {services && state.user.signedIn && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-lg font-extrabold text-[var(--text)]">
                  Identity verification (KYC)
                </h2>
                <span
                  className={`rounded-[6px] border px-2.5 py-0.5 text-[11px] font-extrabold uppercase ${
                    kycStatus === 'verified'
                      ? 'border-[var(--primary)]/30 bg-[var(--primary)]/10 text-[var(--primary)]'
                      : kycStatus === 'pending'
                        ? 'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                        : 'border-[var(--line)] bg-[var(--field)] text-[var(--muted)]'
                  }`}
                >
                  {kycStatus === 'verified'
                    ? 'Verified'
                    : kycStatus === 'pending'
                      ? 'Pending manual review'
                      : 'Not verified'}
                </span>
              </div>
              {kycStatus === 'verified' ? (
                <div className="rounded-[12px] border border-[var(--primary)]/30 bg-[var(--surface)] px-5 py-4 text-xs font-medium text-[var(--text)]">
                  Identity verified after manual admin review.
                </div>
              ) : kycStatus === 'pending' ? (
                <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] px-5 py-4 text-xs font-medium text-[var(--muted)]">
                  Submission received. Your account is pending manual review by an administrator and is not verified yet.
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void services.core.submitKyc({ nationalId, birthDate }).then((res) => {
                      if (!res.ok) {
                        onNotify?.(res.error ?? 'KYC submission failed');
                        return;
                      }
                      const nextStatus = res.data?.status ?? 'pending';
                      setKycStatus(nextStatus);
                      setNationalId('');
                      onNotify?.(
                        nextStatus === 'verified'
                          ? 'KYC verified by admin review.'
                          : 'KYC submitted for manual admin review.'
                      );
                    });
                  }}
                  className="grid grid-cols-1 gap-3 rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5 sm:grid-cols-[1fr_160px_auto]"
                >
                  <input
                    type="text"
                    inputMode="numeric"
                    value={nationalId}
                    onChange={(e) => setNationalId(e.target.value.replace(/[^\d]/g, '').slice(0, 16))}
                    placeholder="16-digit Rwandan National ID"
                    className="h-10 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs tabular-nums text-[var(--text)]"
                  />
                  <input
                    type="date"
                    value={birthDate}
                    onChange={(e) => setBirthDate(e.target.value)}
                    className="h-10 rounded-[8px] border border-[var(--line)] bg-[var(--field)] px-3 text-xs text-[var(--text)]"
                  />
                  <button
                    type="submit"
                    className="h-10 rounded-[8px] bg-[var(--primary)] px-4 text-xs font-extrabold text-[var(--on-primary)] hover:bg-[var(--primary-hover)]"
                  >
                    Submit for review
                  </button>
                </form>
              )}
            </section>
          )}

          {/* Reset demo data (mock mode only) */}
          {!isBackend && (
            <section className="rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-5">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="text-sm font-bold text-[var(--text)]">
                    {translate(locale, 'account.resetDemo')}
                  </div>
                  <p className="mt-0.5 text-xs text-[var(--muted)]">
                    {translate(locale, 'account.resetDemoDesc')}
                  </p>
                </div>
                {confirmReset ? (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="h-9 rounded-[8px] border border-[var(--line)] px-3 text-xs font-bold text-[var(--text)]"
                    >
                      {translate(locale, 'trade.cancel')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setConfirmReset(false);
                        onResetDemo();
                      }}
                      className="h-9 rounded-[8px] bg-[var(--no-solid)] px-3 text-xs font-bold text-white transition-colors hover:bg-[var(--no-solid-hover)] whitespace-nowrap"
                    >
                      {translate(locale, 'account.resetDemo')}
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3.5 text-xs font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>{translate(locale, 'account.resetDemo')}</span>
                  </button>
                )}
              </div>
            </section>
          )}
        </div>

        {/* Right sticky sub-navigation sidebar matching Kalshi web screenshot 2 */}
        <aside className="hidden lg:block">
          <div className="sticky top-[88px] overflow-hidden rounded-[12px] border border-[var(--line)] bg-[var(--surface)] p-2">
            <nav aria-label="Account sections" className="space-y-0.5">
              {sideLinks.map(({ key, label, Icon, active, badge, onClick }) => (
                <button
                  key={key}
                  type="button"
                  onClick={onClick}
                  className={`flex w-full items-center justify-between gap-2.5 rounded-[8px] px-3 py-2.5 text-left text-sm font-bold transition-colors ${
                    active
                      ? 'bg-[var(--field)] text-[var(--text)]'
                      : 'text-[var(--muted)] hover:bg-[var(--field)]/60 hover:text-[var(--text)]'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span className="truncate">{label}</span>
                  </span>
                  {badge != null && badge > 0 && (
                    <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[var(--primary)] px-1.5 text-[10px] font-extrabold tabular-nums text-[var(--on-primary)]">
                      {badge}
                    </span>
                  )}
                </button>
              ))}
            </nav>
          </div>
        </aside>
      </div>
    </motion.div>
  );
};
