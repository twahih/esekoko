import React from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeftRight,
  Bell,
  ChevronRight,
  FileText,
  Globe,
  History,
  KeyRound,
  LogOut,
  MessageSquarePlus,
  Moon,
  Plus,
  Radio,
  SlidersHorizontal,
  Star,
  Sun,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { formatMoney, translate, type Locale } from '../i18n';
import type { ExchangeState } from '../types';
import type { DiscoveryViewMode } from './MarketCard';

export type AccountNavTarget =
  | 'home'
  | 'browse'
  | 'live'
  | 'social'
  | 'account'
  | 'portfolio'
  | 'wallet'
  | 'suggestions'
  | 'watchlist'
  | 'legal';

interface AccountDrawerProps {
  state: ExchangeState;
  availableCash: number;
  unreadNotifCount: number;
  liveEventCount?: number;
  viewMode: DiscoveryViewMode;
  locale: Locale;
  isDark: boolean;
  onClose: () => void;
  onNavigate: (view: AccountNavTarget) => void;
  onOpenDeposit: () => void;
  onOpenNotifications: () => void;
  onOpenAuth: (mode: 'signin' | 'signup') => void;
  onToggleViewMode: () => void;
  onSignOut: () => void;
  onCycleLocale: () => void;
  onToggleTheme: () => void;
}

export const AccountDrawer: React.FC<AccountDrawerProps> = ({
  state,
  availableCash,
  unreadNotifCount,
  liveEventCount = 0,
  viewMode,
  locale,
  isDark,
  onClose,
  onNavigate,
  onOpenDeposit,
  onOpenNotifications,
  onOpenAuth,
  onToggleViewMode,
  onSignOut,
  onCycleLocale,
  onToggleTheme,
}) => {
  const go = (view: AccountNavTarget) => {
    onNavigate(view);
    onClose();
  };

  const initials = state.user.signedIn
    ? state.user.name
        .split(' ')
        .map((p) => p[0])
        .join('')
        .slice(0, 2)
        .toUpperCase()
    : '?';

  const modeLabel =
    viewMode === 'prediction'
      ? translate(locale, 'kalshi.modePrediction')
      : translate(locale, 'kalshi.modeTrader');

  return (
    <>
      {/* ============================================================ */}
      {/* DESKTOP: Top-right Dropdown Popover (matches Kalshi web)     */}
      {/* ============================================================ */}
      <div className="fixed inset-0 z-50 hidden md:block">
        {/* Lightweight transparent backdrop to close on outside click */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          onClick={onClose}
          className="glass-backdrop fixed inset-0"
        />

        <div className="pointer-events-none relative mx-auto h-full max-w-[1280px] px-6">
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            role="menu"
            aria-label="Account menu"
            className="glass-popover pointer-events-auto absolute right-6 top-[60px] flex max-h-[calc(100vh-76px)] w-[300px] flex-col overflow-hidden rounded-[14px]"
          >
            {/* 3 Circular Primary Action Buttons (Watchlist / Add funds / Suggest) - Authenticated only */}
            {state.user.signedIn && (
              <div className="grid grid-cols-3 gap-2 border-b border-[var(--line)] px-4 py-5">
                <button
                  type="button"
                  onClick={() => go('watchlist')}
                  className="group flex flex-col items-center gap-2 text-center"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--primary)] text-[var(--on-primary)] transition-transform group-hover:scale-105">
                    <Star className="h-5 w-5" />
                  </span>
                  <span className="text-[11px] font-bold text-[var(--text)]">
                    {translate(locale, 'kalshi.watchlist')}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenDeposit();
                  }}
                  className="group flex flex-col items-center gap-2 text-center"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--primary)] text-[var(--on-primary)] transition-transform group-hover:scale-105">
                    <Plus className="h-5 w-5 stroke-[2.5]" />
                  </span>
                  <span className="text-[11px] font-bold text-[var(--text)]">
                    {translate(locale, 'kalshi.addFunds')}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => go('suggestions')}
                  className="group flex flex-col items-center gap-2 text-center"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--primary)] text-[var(--on-primary)] transition-transform group-hover:scale-105">
                    <MessageSquarePlus className="h-5 w-5" />
                  </span>
                  <span className="text-[11px] font-bold text-[var(--text)]">
                    {translate(locale, 'kalshi.suggestShort')}
                  </span>
                </button>
              </div>
            )}

            {/* Clean bold text menu rows */}
            <div className="overflow-y-auto py-2">
              {state.user.signedIn && (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => go('browse')}
                    className="flex w-full items-center justify-between px-5 py-2.5 text-left text-[14px] font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]/70 xl:hidden"
                  >
                    <span>{translate(locale, 'nav.markets')}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => go('social')}
                    className="flex w-full items-center justify-between px-5 py-2.5 text-left text-[14px] font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]/70 xl:hidden"
                  >
                    <span>Social</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => go('account')}
                    className="flex w-full items-center justify-between px-5 py-2.5 text-left text-[14px] font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]/70"
                  >
                    <span>{translate(locale, 'account.title')}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => go('portfolio')}
                    className="flex w-full items-center justify-between px-5 py-2.5 text-left text-[14px] font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]/70"
                  >
                    <span>{translate(locale, 'kalshi.portfolioActivity')}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => go('wallet')}
                    className="flex w-full items-center justify-between px-5 py-2.5 text-left text-[14px] font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]/70"
                  >
                    <span>{translate(locale, 'account.transfers')}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => go('watchlist')}
                    className="flex w-full items-center justify-between px-5 py-2.5 text-left text-[14px] font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]/70"
                  >
                    <span>{translate(locale, 'kalshi.watchlist')}</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => go('suggestions')}
                    className="flex w-full items-center justify-between px-5 py-2.5 text-left text-[14px] font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]/70"
                  >
                    <span>{translate(locale, 'nav.suggest')}</span>
                  </button>
                </>
              )}

              <button
                type="button"
                role="menuitem"
                onClick={() => go('legal')}
                className="flex w-full items-center justify-between px-5 py-2.5 text-left text-[14px] font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]/70"
              >
                <span>{translate(locale, 'legal.rulesTitle')}</span>
              </button>

              <div className="my-2 border-t border-[var(--line)]" />

              <button
                type="button"
                role="menuitem"
                onClick={onToggleViewMode}
                className="flex w-full items-center justify-between px-5 py-2 text-left text-[13px] font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]/70"
              >
                <span>{translate(locale, 'account.tradeSettings')}</span>
                <span className="text-xs font-bold text-[var(--muted)]">{modeLabel}</span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={onCycleLocale}
                className="flex w-full items-center justify-between px-5 py-2 text-left text-[13px] font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]/70"
              >
                <span>{translate(locale, 'kalshi.language')}</span>
                <span className="text-xs font-extrabold uppercase text-[var(--muted)]">
                  {locale.toUpperCase()}
                </span>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={onToggleTheme}
                className="flex w-full items-center justify-between px-5 py-2 text-left text-[13px] font-bold text-[var(--text)] transition-colors hover:bg-[var(--field)]/70"
              >
                <span>
                  {isDark
                    ? translate(locale, 'nav.themeLight')
                    : translate(locale, 'nav.themeDark')}
                </span>
                {isDark ? (
                  <Sun className="h-3.5 w-3.5 text-[var(--muted)]" />
                ) : (
                  <Moon className="h-3.5 w-3.5 text-[var(--muted)]" />
                )}
              </button>

              <div className="my-2 border-t border-[var(--line)]" />

              {state.user.signedIn ? (
                <>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onClose();
                      onOpenAuth('signin');
                    }}
                    className="flex w-full items-center justify-between px-5 py-2 text-left text-[13px] font-bold text-[var(--muted)] transition-colors hover:bg-[var(--field)]/70 hover:text-[var(--text)]"
                  >
                    <span>{translate(locale, 'kalshi.accountSwitch')}</span>
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      onSignOut();
                      onClose();
                    }}
                    className="flex w-full items-center justify-between px-5 py-2 text-left text-[13px] font-bold text-[var(--muted)] transition-colors hover:bg-[var(--field)]/70 hover:text-[var(--text)]"
                  >
                    <span>{translate(locale, 'nav.signOut')}</span>
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    onClose();
                    onOpenAuth('signin');
                  }}
                  className="flex w-full items-center justify-between px-5 py-2 text-left text-[14px] font-bold text-[var(--primary)] transition-colors hover:bg-[var(--field)]/70"
                >
                  <span>{translate(locale, 'nav.signIn')}</span>
                </button>
              )}
            </div>
          </motion.div>
        </div>
      </div>

      {/* ============================================================ */}
      {/* MOBILE: Full-screen sheet from top-left menu (IMG_1485)      */}
      {/* ============================================================ */}
      <motion.aside
        initial={{ x: '-100%' }}
        animate={{ x: 0 }}
        exit={{ x: '-100%' }}
        transition={{ type: 'spring', stiffness: 420, damping: 40 }}
        role="dialog"
        aria-modal="true"
        aria-label="Account menu"
        className="glass-drawer fixed inset-0 z-50 flex flex-col md:hidden"
      >
        {/* Top bar: Circular X on LEFT, Name + Avatar on RIGHT (exact IMG_1485 match) */}
        <div className="flex items-center justify-between px-5 pb-4 pt-safe pt-5">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close menu"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-[var(--line)] bg-[var(--surface)] text-[var(--text)] transition-colors hover:bg-[var(--field)]"
          >
            <X className="h-5 w-5" />
          </button>

          <button
            type="button"
            onClick={() => {
              if (state.user.signedIn) {
                go('account');
              } else {
                onClose();
                onOpenAuth('signin');
              }
            }}
            className="flex items-center gap-3 text-right"
          >
            <div>
              <div className="max-w-[180px] truncate text-base font-extrabold tracking-[-0.02em] text-[var(--text)]">
                {state.user.signedIn ? state.user.name : translate(locale, 'nav.signIn')}
              </div>
              {state.user.signedIn && (
                <div className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                  {formatMoney(availableCash, locale)} ·{' '}
                  {state.user.isAdmin
                    ? translate(locale, 'role.admin')
                    : translate(locale, 'role.trader')}
                </div>
              )}
            </div>
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[#2EE6A6] to-[#1763D6] text-xs font-extrabold text-white shadow-sm">
              {initials}
            </div>
          </button>
        </div>

        {/* 3 Large Rounded-Square Quick-Action Tiles (Authenticated only) */}
        {state.user.signedIn && (
          <div className="grid grid-cols-3 gap-2.5 px-5 pb-5">
            <button
              type="button"
              onClick={() => go('wallet')}
              className="flex flex-col items-center justify-center gap-2 rounded-[16px] border border-[var(--line)] bg-[var(--surface)] py-4 text-center transition-colors hover:bg-[var(--field)]"
            >
              <ArrowLeftRight className="h-5 w-5 text-[var(--text)]" />
              <span className="text-xs font-bold text-[var(--text)]">
                {translate(locale, 'account.transfers')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => go('suggestions')}
              className="flex flex-col items-center justify-center gap-2 rounded-[16px] border border-[var(--line)] bg-[var(--surface)] py-4 text-center transition-colors hover:bg-[var(--field)]"
            >
              <MessageSquarePlus className="h-5 w-5 text-[var(--text)]" />
              <span className="text-xs font-bold text-[var(--text)]">
                {translate(locale, 'kalshi.suggestShort')}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenDeposit();
              }}
              className="flex flex-col items-center justify-center gap-2 rounded-[16px] bg-[var(--primary)] py-4 text-center text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              <Wallet className="h-5 w-5" />
              <span className="text-xs font-extrabold">
                {translate(locale, 'wallet.deposit')}
              </span>
            </button>
          </div>
        )}

        {/* Spacious full-width icon + label + chevron rows */}
        <div className="flex-1 overflow-y-auto px-3 pb-safe">
          <div className="space-y-0.5">
            {state.user.signedIn && (
              <button
                type="button"
                onClick={onToggleViewMode}
                className="flex w-full items-center justify-between rounded-[10px] px-3 py-3.5 text-left transition-colors hover:bg-[var(--field)]/60"
              >
                <span className="flex items-center gap-4 text-[15px] font-bold text-[var(--text)]">
                  <SlidersHorizontal className="h-5 w-5 text-[var(--muted)]" />
                  <span>{translate(locale, 'account.tradeSettings')}</span>
                </span>
                <span className="flex items-center gap-1.5 text-xs font-bold text-[var(--muted)]">
                  <span>{modeLabel}</span>
                  <ChevronRight className="h-4 w-4" />
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={onCycleLocale}
              className="flex w-full items-center justify-between rounded-[10px] px-3 py-3.5 text-left transition-colors hover:bg-[var(--field)]/60"
            >
              <span className="flex items-center gap-4 text-[15px] font-bold text-[var(--text)]">
                <Globe className="h-5 w-5 text-[var(--muted)]" />
                <span>{translate(locale, 'account.preferencesTitle')}</span>
              </span>
              <span className="flex items-center gap-1.5 text-xs font-extrabold uppercase text-[var(--muted)]">
                <span>{locale.toUpperCase()}</span>
                <ChevronRight className="h-4 w-4" />
              </span>
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              className="flex w-full items-center justify-between rounded-[10px] px-3 py-3.5 text-left transition-colors hover:bg-[var(--field)]/60"
            >
              <span className="flex items-center gap-4 text-[15px] font-bold text-[var(--text)]">
                {isDark ? (
                  <Sun className="h-5 w-5 text-[var(--muted)]" />
                ) : (
                  <Moon className="h-5 w-5 text-[var(--muted)]" />
                )}
                <span>
                  {isDark
                    ? translate(locale, 'nav.themeLight')
                    : translate(locale, 'nav.themeDark')}
                </span>
              </span>
              <ChevronRight className="h-4 w-4 text-[var(--muted)]" />
            </button>

            {state.user.signedIn && (
              <>
                <button
                  type="button"
                  onClick={() => go('live')}
                  className="flex w-full items-center justify-between rounded-[10px] px-3 py-3.5 text-left transition-colors hover:bg-[var(--field)]/60"
                >
                  <span className="flex items-center gap-4 text-[15px] font-bold text-[var(--text)]">
                    <Radio className="h-5 w-5 text-[var(--muted)]" />
                    <span>{locale === 'fr' ? 'Sports en direct' : locale === 'rw' ? 'Imikino imbonankubone' : 'Live Sports'}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    {liveEventCount > 0 && (
                      <span className="text-xs font-extrabold tabular-nums text-[#EF4444]">
                        {liveEventCount}
                      </span>
                    )}
                    <ChevronRight className="h-4 w-4 text-[var(--muted)]" />
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => go('social')}
                  className="flex w-full items-center justify-between rounded-[10px] px-3 py-3.5 text-left transition-colors hover:bg-[var(--field)]/60"
                >
                  <span className="flex items-center gap-4 text-[15px] font-bold text-[var(--text)]">
                    <Users className="h-5 w-5 text-[var(--muted)]" />
                    <span>Social</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-[var(--muted)]" />
                </button>

                <button
                  type="button"
                  onClick={() => go('watchlist')}
                  className="flex w-full items-center justify-between rounded-[10px] px-3 py-3.5 text-left transition-colors hover:bg-[var(--field)]/60"
                >
                  <span className="flex items-center gap-4 text-[15px] font-bold text-[var(--text)]">
                    <Star className="h-5 w-5 text-[var(--muted)]" />
                    <span>{translate(locale, 'kalshi.watchlist')}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-[var(--muted)]" />
                </button>

                <button
                  type="button"
                  onClick={() => go('portfolio')}
                  className="flex w-full items-center justify-between rounded-[10px] px-3 py-3.5 text-left transition-colors hover:bg-[var(--field)]/60"
                >
                  <span className="flex items-center gap-4 text-[15px] font-bold text-[var(--text)]">
                    <History className="h-5 w-5 text-[var(--muted)]" />
                    <span>{translate(locale, 'kalshi.portfolioActivity')}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-[var(--muted)]" />
                </button>

                <button
                  type="button"
                  onClick={() => go('account')}
                  className="flex w-full items-center justify-between rounded-[10px] px-3 py-3.5 text-left transition-colors hover:bg-[var(--field)]/60"
                >
                  <span className="flex items-center gap-4 text-[15px] font-bold text-[var(--text)]">
                    <KeyRound className="h-5 w-5 text-[var(--muted)]" />
                    <span>{translate(locale, 'account.title')}</span>
                  </span>
                  <ChevronRight className="h-4 w-4 text-[var(--muted)]" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenNotifications();
                  }}
                  className="flex w-full items-center justify-between rounded-[10px] px-3 py-3.5 text-left transition-colors hover:bg-[var(--field)]/60"
                >
                  <span className="flex items-center gap-4 text-[15px] font-bold text-[var(--text)]">
                    <Bell className="h-5 w-5 text-[var(--muted)]" />
                    <span>{translate(locale, 'nav.notifications')}</span>
                  </span>
                  <span className="flex items-center gap-2">
                    {unreadNotifCount > 0 && (
                      <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-[var(--primary)] px-1.5 text-[10px] font-extrabold tabular-nums text-[var(--on-primary)]">
                        {unreadNotifCount}
                      </span>
                    )}
                    <ChevronRight className="h-4 w-4 text-[var(--muted)]" />
                  </span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => go('legal')}
              className="flex w-full items-center justify-between rounded-[10px] px-3 py-3.5 text-left transition-colors hover:bg-[var(--field)]/60"
            >
              <span className="flex items-center gap-4 text-[15px] font-bold text-[var(--text)]">
                <FileText className="h-5 w-5 text-[var(--muted)]" />
                <span>{translate(locale, 'account.resources')}</span>
              </span>
              <ChevronRight className="h-4 w-4 text-[var(--muted)]" />
            </button>

          </div>

          <div className="mt-4 px-3 pb-6">
            {state.user.signedIn ? (
              <button
                type="button"
                onClick={() => {
                  onSignOut();
                  onClose();
                }}
                className="flex w-full items-center gap-4 py-3 text-left text-[15px] font-bold text-[var(--text)] transition-colors hover:opacity-75"
              >
                <LogOut className="h-5 w-5 text-[var(--muted)]" />
                <span>{translate(locale, 'nav.signOut')}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenAuth('signup');
                }}
                className="flex h-12 w-full items-center justify-center rounded-[12px] bg-[var(--primary)] text-sm font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
              >
                {translate(locale, 'nav.signUp')}
              </button>
            )}
          </div>
        </div>
      </motion.aside>
    </>
  );
};
