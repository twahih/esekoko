import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  FileCheck2,
  KeyRound,
  LogOut,
  Moon,
  Scale,
  ShieldCheck,
  Sun,
  User,
} from 'lucide-react';
import { formatMoney, translate, type Locale } from '../i18n';
import type { ExchangeServices } from '../api/services';
import type { ExchangeState, Market } from '../types';
import type { LegalPageKey } from './LegalView';
import { MobileAuthSplash } from './mobile/MobileAuthSplash';

export type AuthPageMode = 'signin' | 'signup' | 'reset' | 'signout';

interface AuthViewProps {
  mode: AuthPageMode;
  state: ExchangeState;
  services: ExchangeServices;
  locale: Locale;
  isDark: boolean;
  hideFooterLegal?: boolean;
  onCycleLocale?: () => void;
  onToggleTheme?: () => void;
  onChangeMode: (mode: AuthPageMode) => void;
  onSignIn: (phone: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  onSignUp: (
    name: string,
    phone: string,
    password: string,
    adult: boolean
  ) => Promise<{ ok: boolean; error?: string }>;
  onSignOut: () => Promise<void>;
  onQuickSwitchAccount: (accountId: string) => void;
  onBackToMarkets: () => void;
  onGoToPortfolio: () => void;
  onOpenLegal?: (page: LegalPageKey) => void;
}

const AUTH_COPY = {
  en: {
    eyebrow: 'Rwanda event exchange · Play money · 18+',
    headline: 'Trade on real events shaping Rwanda.',
    subheadline:
      'Pick Yes or No on sports, economy, weather, and finance — settled against published official sources.',
    livePreviewTitle: 'Open markets',
    yesChance: 'Yes',
    trust1Title: 'Fixed RWF 100 settlement',
    trust1Body: 'Winners pay RWF 100, losers RWF 0, voids refund RWF 50.',
    trust2Title: 'Published sources & dual review',
    trust2Body: 'Verified against FERWAFA, BNR, NISR, and official feeds.',
    trust3Title: 'Play money, full audit trail',
    trust3Body: 'No bank cards stored. Every order stays in your ledger.',
    passwordMinHint: 'Minimum 8 characters',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    signingIn: 'Signing in...',
    creatingAccount: 'Creating account...',
    accountRecovery: 'Account recovery',
    backToSignIn: 'Back to sign in',
    signInHeading: 'Welcome back',
    signUpHeading: 'Create your account',
    phonePlaceholder: '078 123 4567',
    namePlaceholder: 'Your full name',
  },
  fr: {
    eyebrow: 'Bourse d’événements du Rwanda · Argent fictif · 18+',
    headline: 'Échangez sur les événements au Rwanda.',
    subheadline:
      'Oui ou Non sur le sport, l’économie, la météo et la finance — réglé selon des sources officielles publiées.',
    livePreviewTitle: 'Marchés ouverts',
    yesChance: 'Oui',
    trust1Title: 'Règlement fixe à 100 RWF',
    trust1Body: 'Gagnant 100 RWF, perdant 0 RWF, annulé 50 RWF.',
    trust2Title: 'Sources officielles et double contrôle',
    trust2Body: 'Vérifié via FERWAFA, BNR, NISR et flux officiels.',
    trust3Title: 'Argent fictif, historique complet',
    trust3Body: 'Aucune carte enregistrée. Tout reste dans votre journal.',
    passwordMinHint: '8 caractères minimum',
    showPassword: 'Afficher le mot de passe',
    hidePassword: 'Masquer le mot de passe',
    signingIn: 'Connexion...',
    creatingAccount: 'Création du compte...',
    accountRecovery: 'Récupération du compte',
    backToSignIn: 'Retour à la connexion',
    signInHeading: 'Bon retour',
    signUpHeading: 'Créer votre compte',
    phonePlaceholder: '078 123 4567',
    namePlaceholder: 'Votre nom complet',
  },
  rw: {
    eyebrow: 'Isoko ry’ibibera mu Rwanda · Amafaranga yo gukina · 18+',
    headline: 'Cura amasezerano ku bibera mu Rwanda.',
    subheadline:
      'Hitamo Yego cyangwa Oya kuri siporo, ubukungu, ikirere n’imari — bikemurwa ku masoko yemewe.',
    livePreviewTitle: 'Amasoko afunguye',
    yesChance: 'Yego',
    trust1Title: 'Kwishyura kuri RWF 100',
    trust1Body: 'Uwatsinze abona RWF 100, uwatsinzwe 0, isheshejwe 50.',
    trust2Title: 'Amasoko yemewe n’igenzura rya babiri',
    trust2Body: 'Bigenzurwa kuri FERWAFA, BNR, NISR n’amasoko yemewe.',
    trust3Title: 'Amafaranga yo gukina, nta makarita',
    trust3Body: 'Nta karita ibikwa. Buri komande ibikwa mu mateka yawe.',
    passwordMinHint: 'Nibura inyuguti 8',
    showPassword: 'Erekana ijambo ry’ibanga',
    hidePassword: 'Hisha ijambo ry’ibanga',
    signingIn: 'Kwinjira...',
    creatingAccount: 'Gufungura konti...',
    accountRecovery: 'Kugarura konti',
    backToSignIn: 'Subira kwinjira',
    signInHeading: 'Murakaza neza',
    signUpHeading: 'Fungura konti yawe',
    phonePlaceholder: '078 123 4567',
    namePlaceholder: 'Amazina yawe yose',
  },
} as const;

function getMarketChancePct(market: Market): number {
  if (typeof market.midpointYes === 'number' && Number.isFinite(market.midpointYes)) {
    return Math.max(1, Math.min(99, Math.round(market.midpointYes)));
  }
  if (typeof market.lastYesPrice === 'number' && Number.isFinite(market.lastYesPrice)) {
    return Math.max(1, Math.min(99, Math.round(market.lastYesPrice)));
  }
  if (typeof market.askYes === 'number' && Number.isFinite(market.askYes)) {
    return Math.max(1, Math.min(99, Math.round(market.askYes)));
  }
  return 50;
}

export const AuthView: React.FC<AuthViewProps> = ({
  mode,
  state,
  services,
  locale,
  isDark,
  hideFooterLegal = false,
  onCycleLocale,
  onToggleTheme,
  onChangeMode,
  onSignIn,
  onSignUp,
  onSignOut,
  onQuickSwitchAccount,
  onBackToMarkets,
  onGoToPortfolio: _onGoToPortfolio,
  onOpenLegal,
}) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [adult, setAdult] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Password reset state
  const [resetRequested, setResetRequested] = useState(false);
  const [resetToken, setResetToken] = useState('');
  const [resetNotice, setResetNotice] = useState<string | null>(null);
  const [resetDone, setResetDone] = useState(false);
  const [smsMode, setSmsMode] = useState<
    'loading' | 'real' | 'demo_on_screen' | 'unconfigured' | 'unknown'
  >(services.core.kind === 'backend' ? 'loading' : 'demo_on_screen');

  // Sign out completed state
  const [signedOutNow, setSignedOutNow] = useState(false);
  const [showMobileSplash, setShowMobileSplash] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const path = window.location.pathname.replace(/\/+$/, '') || '/';
    return (path === '/' || path === '/auth') && !state.user.signedIn;
  });

  const copy = AUTH_COPY[locale] ?? AUTH_COPY.en;
  const logoSrc = isDark ? '/logo/lockup-dark.svg' : '/logo/lockup-light.svg';

  const previewMarkets = useMemo(() => {
    const now = Date.now();
    const open = (state.markets ?? []).filter(
      (m) => m.status === 'open' && (!m.closesAt || m.closesAt > now)
    );
    const sorted = [...open].sort((a, b) => {
      const volA = a.volumeContracts ?? a.humanVolumeContracts ?? 0;
      const volB = b.volumeContracts ?? b.humanVolumeContracts ?? 0;
      if (volB !== volA) return volB - volA;
      return (a.closesAt ?? 0) - (b.closesAt ?? 0);
    });
    const picked: Market[] = [];
    const seenCategories = new Set<string>();
    for (const m of sorted) {
      if (picked.length >= 3) break;
      if (!seenCategories.has(m.category)) {
        seenCategories.add(m.category);
        picked.push(m);
      }
    }
    if (picked.length < 3) {
      for (const m of sorted) {
        if (picked.length >= 3) break;
        if (!picked.some((p) => p.id === m.id)) picked.push(m);
      }
    }
    return picked;
  }, [state.markets]);

  useEffect(() => {
    if (mode !== 'reset' && mode !== 'signin') return;
    if (services.core.kind !== 'backend') {
      setSmsMode('demo_on_screen');
      return;
    }
    let active = true;
    setSmsMode('loading');
    void services.core.getHealth().then((res) => {
      if (!active) return;
      if (res.ok && res.data?.capabilities?.sms_mode) {
        setSmsMode(res.data.capabilities.sms_mode);
      } else {
        setSmsMode('unknown');
      }
    });
    return () => {
      active = false;
    };
  }, [mode, services]);

  const switchMode = (next: AuthPageMode) => {
    setError(null);
    setShowPassword(false);
    setSignedOutNow(false);
    setResetRequested(false);
    setResetToken('');
    setResetNotice(null);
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
      if (res.data?.simulated && !res.data?.token) {
        setError(translate(locale, 'auth.resetUnavailable'));
        return;
      }
      setResetRequested(true);
      if (res.data?.token) {
        setResetToken(res.data.token);
        setResetNotice(translate(locale, 'auth.resetNoticeDemo'));
      } else {
        setResetNotice(translate(locale, 'auth.resetNoticeSmsSent'));
      }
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

  const isAuthSplit = mode === 'signin' || mode === 'signup';

  const trustPillars = [
    { icon: Scale, title: copy.trust1Title, body: copy.trust1Body },
    { icon: FileCheck2, title: copy.trust2Title, body: copy.trust2Body },
    { icon: ShieldCheck, title: copy.trust3Title, body: copy.trust3Body },
  ];

  const sessionNote =
    services.core.kind === 'backend'
      ? translate(locale, 'account.modeNoteBackend')
      : translate(locale, 'account.modeNote');

  return (
    <>
      {showMobileSplash && !state.user.signedIn && (mode === 'signin' || mode === 'signup') && (
        <div className="fixed inset-0 z-50 md:hidden">
          <MobileAuthSplash
            locale={locale}
            logoSrc={logoSrc}
            onCreateAccount={() => {
              setShowMobileSplash(false);
              switchMode('signup');
            }}
            onSignIn={() => {
              setShowMobileSplash(false);
              switchMode('signin');
            }}
            onOpenLegal={(page) => {
              setShowMobileSplash(false);
              onOpenLegal?.(page);
            }}
          />
        </div>
      )}

      <div className="mx-auto flex min-h-[calc(100vh-64px)] w-full max-w-[1120px] min-w-0 flex-col overflow-x-hidden">
        {/* Minimal dedicated auth top bar — NO duplicate Sign in / Create account buttons */}
        {!state.user.signedIn && (
          <div className="flex h-16 shrink-0 items-center justify-between gap-4 py-3">
            <button
              type="button"
              onClick={() => switchMode('signin')}
              aria-label="Esekoko"
              className="flex shrink-0 items-center py-1"
            >
              <img src={logoSrc} alt="Esekoko" className="h-[22px] w-auto lg:h-[25px]" />
            </button>

            <div className="flex shrink-0 items-center gap-1">
              {onCycleLocale && (
                <button
                  type="button"
                  onClick={onCycleLocale}
                  title="Language: RW / EN / FR"
                  className="flex h-9 min-w-[38px] items-center justify-center rounded-[8px] px-2 text-xs font-bold uppercase text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
                >
                  {locale.toUpperCase()}
                </button>
              )}
              {onToggleTheme && (
                <button
                  type="button"
                  onClick={onToggleTheme}
                  aria-label={
                    isDark ? translate(locale, 'nav.themeLight') : translate(locale, 'nav.themeDark')
                  }
                  className="flex h-9 w-9 items-center justify-center rounded-[8px] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
                >
                  {isDark ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </button>
              )}
            </div>
          </div>
        )}

        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className={`flex w-full min-w-0 flex-1 flex-col justify-center pb-10 pt-2 sm:pt-4 ${
            isAuthSplit ? 'max-w-[1120px]' : 'mx-auto max-w-[440px]'
          }`}
        >
          {state.user.signedIn && (
            <button
              type="button"
              onClick={onBackToMarkets}
              className="mb-5 inline-flex min-h-[36px] self-start items-center gap-1.5 text-xs font-bold text-[var(--muted)] transition-colors hover:text-[var(--text)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>{translate(locale, 'auth.backToMarkets')}</span>
            </button>
          )}

          {isAuthSplit ? (
            <div className="grid grid-cols-1 items-center gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(380px,420px)] lg:gap-20">
              {/* LEFT COLUMN (Desktop): Calm, spacious editorial anchor */}
              <section className="hidden min-w-0 flex-col lg:flex" aria-label="About Esekoko">
                <p className="text-xs font-semibold tracking-[0.01em] text-[var(--primary)]">
                  {copy.eyebrow}
                </p>
                <h1
                  className="heading-tight mt-3 max-w-[14ch] text-[clamp(2.25rem,3.4vw,3.15rem)] font-extrabold leading-[1.06] tracking-[-0.03em] text-[var(--text)]"
                  style={{ textWrap: 'balance' }}
                >
                  {copy.headline}
                </h1>
                <p className="mt-4 max-w-[46ch] text-[15px] leading-[1.6] text-[var(--muted)]">
                  {copy.subheadline}
                </p>

                {/* Live market pulse (shown only when real open markets exist) */}
                {previewMarkets.length > 0 && (
                  <div className="mt-9 max-w-[480px] border-t border-[var(--line)] pt-5">
                    <div className="mb-2 text-xs font-semibold text-[var(--muted)]">
                      {copy.livePreviewTitle}
                    </div>
                    <div className="divide-y divide-[var(--line)]/70">
                      {previewMarkets.map((market) => {
                        const chance = getMarketChancePct(market);
                        const title = market.title[locale] || market.title.en;
                        return (
                          <div
                            key={market.id}
                            className="flex items-center justify-between gap-5 py-3"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-[11px] font-medium text-[var(--muted)]">
                                {market.category}
                              </div>
                              <div className="mt-0.5 line-clamp-1 text-sm font-semibold text-[var(--text)]">
                                {title}
                              </div>
                            </div>
                            <div className="shrink-0 text-right tabular-nums">
                              <span className="text-base font-extrabold text-[var(--primary)]">
                                {chance}%
                              </span>
                              <span className="ml-1.5 text-[11px] font-medium text-[var(--muted)]">
                                {copy.yesChance}
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Calm 3-column trust footer line */}
                <div className="mt-10 grid max-w-[540px] grid-cols-3 gap-6 border-t border-[var(--line)]/80 pt-6">
                  {trustPillars.map((pillar) => {
                    const Icon = pillar.icon;
                    return (
                      <div key={pillar.title} className="min-w-0">
                        <Icon className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                        <h3 className="mt-2 text-xs font-bold leading-snug text-[var(--text)]">
                          {pillar.title}
                        </h3>
                        <p className="mt-1 text-[11px] leading-relaxed text-[var(--muted)]">
                          {pillar.body}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </section>

              {/* RIGHT COLUMN (Desktop) / PRIMARY VIEW (Mobile): Single, focused auth card */}
              <div className="mx-auto w-full min-w-0 max-w-[420px] lg:mx-0">
                <div className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[0_12px_40px_-20px_rgba(0,0,0,0.28)] sm:p-7">
                  {/* Single segmented mode toggle — uses button role so E2E helpers switch cleanly */}
                  <div
                    role="group"
                    aria-label={mode === 'signup' ? copy.signUpHeading : copy.signInHeading}
                    className="grid w-full grid-cols-2 gap-1 rounded-[10px] bg-[var(--field)] p-1"
                  >
                    <button
                      type="button"
                      aria-pressed={mode === 'signin'}
                      onClick={() => switchMode('signin')}
                      className={`min-h-[38px] whitespace-nowrap rounded-[7px] px-3 text-xs font-bold transition-all ${
                        mode === 'signin'
                          ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {translate(locale, 'nav.signIn')}
                    </button>
                    <button
                      type="button"
                      aria-pressed={mode === 'signup'}
                      onClick={() => switchMode('signup')}
                      className={`min-h-[38px] whitespace-nowrap rounded-[7px] px-3 text-xs font-bold transition-all ${
                        mode === 'signup'
                          ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {translate(locale, 'nav.signUp')}
                    </button>
                  </div>

                  <div className="mt-6">
                    <h2
                      className="heading-tight text-[24px] font-extrabold leading-tight tracking-[-0.02em] text-[var(--text)]"
                      style={{ textWrap: 'balance' }}
                    >
                      {mode === 'signup' ? copy.signUpHeading : copy.signInHeading}
                    </h2>
                    {mode === 'signup' && (
                      <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
                        {translate(locale, 'auth.bonusNote')}
                      </p>
                    )}

                    {/* Local/mock demo quick switcher (never shown in backend build) */}
                    {services.core.kind !== 'backend' && (
                      <div className="mt-4 rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] p-2.5">
                        <div className="mb-1.5 text-[11px] font-bold text-[var(--muted)]">
                          {translate(locale, 'auth.demoAccountsTitle')}
                        </div>
                        <div className="grid grid-cols-1 gap-1">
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
                                    onBackToMarkets();
                                  }}
                                  className={`flex min-h-[38px] min-w-0 items-center justify-between gap-2 rounded-[8px] border px-2.5 py-1.5 text-left text-xs transition-colors ${
                                    isCurrent
                                      ? 'border-[var(--primary)] bg-[var(--surface)] font-bold text-[var(--text)]'
                                      : 'border-transparent bg-[var(--surface)]/70 text-[var(--text)] hover:bg-[var(--surface)]'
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
                    )}

                    <form onSubmit={(e) => void handleAuthSubmit(e)} className="mt-5 space-y-4">
                      {mode === 'signup' && (
                        <div>
                          <label
                            htmlFor="page-auth-name"
                            className="block text-xs font-semibold text-[var(--text)]"
                          >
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
                            placeholder={copy.namePlaceholder}
                            className="mt-1.5 h-11 w-full rounded-[10px] border border-[var(--line)] bg-[var(--field)] px-3.5 text-base text-[var(--text)] placeholder:text-[var(--muted)]/70 transition-colors focus:border-[var(--primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/25 sm:text-sm"
                          />
                        </div>
                      )}

                      <div>
                        <label
                          htmlFor="page-auth-phone"
                          className="block text-xs font-semibold text-[var(--text)]"
                        >
                          {translate(locale, 'form.phone')}
                        </label>
                        <input
                          id="page-auth-phone"
                          type="tel"
                          required
                          inputMode="tel"
                          autoComplete="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder={copy.phonePlaceholder}
                          className="mt-1.5 h-11 w-full rounded-[10px] border border-[var(--line)] bg-[var(--field)] px-3.5 text-base tabular-nums text-[var(--text)] placeholder:text-[var(--muted)]/70 transition-colors focus:border-[var(--primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/25 sm:text-sm"
                        />
                      </div>

                      <div>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <label
                            htmlFor="page-auth-password"
                            className="text-xs font-semibold text-[var(--text)]"
                          >
                            {translate(locale, 'form.password')}
                          </label>
                          {mode === 'signin' && smsMode !== 'unconfigured' && (
                            <button
                              type="button"
                              onClick={() => switchMode('reset')}
                              className="text-xs font-semibold text-[var(--primary)] transition-colors hover:underline"
                            >
                              {translate(locale, 'auth.forgotPassword')}
                            </button>
                          )}
                        </div>
                        <div className="relative mt-1.5">
                          <input
                            id="page-auth-password"
                            type={showPassword ? 'text' : 'password'}
                            required
                            minLength={mode === 'signup' ? 8 : undefined}
                            autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            className="h-11 w-full rounded-[10px] border border-[var(--line)] bg-[var(--field)] pl-3.5 pr-11 text-base text-[var(--text)] placeholder:text-[var(--muted)]/70 transition-colors focus:border-[var(--primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/25 sm:text-sm"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={showPassword ? copy.hidePassword : copy.showPassword}
                            aria-pressed={showPassword}
                            className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-[8px] text-[var(--muted)] transition-colors hover:bg-[var(--surface)]/70 hover:text-[var(--text)]"
                          >
                            {showPassword ? (
                              <EyeOff className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                        {mode === 'signup' && (
                          <p className="mt-1.5 text-[11px] font-medium text-[var(--muted)]">
                            {copy.passwordMinHint}
                          </p>
                        )}
                      </div>

                      {mode === 'signup' && (
                        <label className="flex min-h-[40px] cursor-pointer items-center gap-2.5 text-xs font-medium text-[var(--text)]">
                          <input
                            type="checkbox"
                            checked={adult}
                            onChange={(e) => {
                              setAdult(e.target.checked);
                              setError(null);
                            }}
                            className="h-4 w-4 shrink-0 rounded accent-[var(--primary)]"
                          />
                          <span>{translate(locale, 'form.adult')}</span>
                        </label>
                      )}

                      {error && (
                        <div
                          role="alert"
                          className="break-words rounded-[10px] border border-[var(--no)]/30 bg-[var(--no-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--no)]"
                        >
                          {error}
                        </div>
                      )}

                      <button
                        type="submit"
                        disabled={pending || (mode === 'signup' && !adult)}
                        className="btn-crystal-primary mt-1 inline-flex h-12 w-full items-center justify-center rounded-[10px] bg-[var(--primary)] px-4 text-sm font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {pending
                          ? mode === 'signup'
                            ? copy.creatingAccount
                            : copy.signingIn
                          : mode === 'signup'
                            ? translate(locale, 'nav.signUp')
                            : translate(locale, 'nav.signIn')}
                      </button>

                      <p className="pt-1 text-center text-[11px] text-[var(--muted)]">
                        {sessionNote}
                      </p>
                    </form>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* SIGN OUT & PASSWORD RESET PAGES — calm, focused single card */
            <div className="rounded-[18px] border border-[var(--line)] bg-[var(--surface)] p-6 shadow-[0_12px_40px_-20px_rgba(0,0,0,0.28)] sm:p-7">
              <button
                type="button"
                onClick={() => switchMode('signin')}
                className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--muted)] transition-colors hover:text-[var(--text)]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>{copy.backToSignIn}</span>
              </button>

              {mode === 'signout' && (
                <div className="mt-5 space-y-5">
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
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-medium text-[var(--muted)]">
                            {translate(locale, 'account.fullName')}
                          </span>
                          <span className="truncate font-bold text-[var(--text)]">
                            {state.user.name}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-medium text-[var(--muted)]">
                            {translate(locale, 'account.phone')}
                          </span>
                          <span className="font-bold tabular-nums text-[var(--text)]">
                            {state.user.phone}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-medium text-[var(--muted)]">
                            {translate(locale, 'nav.wallet')}
                          </span>
                          <span className="font-extrabold tabular-nums text-[var(--text)]">
                            {formatMoney(state.user.balance, locale)}
                          </span>
                        </div>
                        <div className="flex items-center justify-between gap-3">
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
                          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-[10px] bg-[var(--no-solid)] text-sm font-extrabold text-white transition-colors hover:bg-[var(--no-solid-hover)] disabled:opacity-50"
                        >
                          <LogOut className="h-4 w-4" />
                          <span>{translate(locale, 'nav.signOut')}</span>
                        </button>
                        <button
                          type="button"
                          onClick={onBackToMarkets}
                          className="h-11 w-full rounded-[10px] border border-[var(--line)] bg-[var(--surface)] text-xs font-bold text-[var(--text)] hover:bg-[var(--field)]"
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
                          {translate(locale, 'auth.signOutSuccessDesc')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => switchMode('signin')}
                        className="h-11 w-full rounded-[10px] bg-[var(--primary)] text-sm font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
                      >
                        {translate(locale, 'auth.signInAgain')}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {mode === 'reset' && (
                <div className="mt-5 space-y-5">
                  <div>
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--primary)]">
                      <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{copy.accountRecovery}</span>
                    </div>
                    <h1 className="heading-tight mt-1 text-2xl text-[var(--text)]">
                      {translate(locale, 'auth.resetTitle')}
                    </h1>
                    <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">
                      {smsMode === 'unconfigured'
                        ? translate(locale, 'auth.resetUnavailable')
                        : smsMode === 'demo_on_screen'
                          ? translate(locale, 'auth.resetDesc')
                          : translate(locale, 'auth.resetDescSms')}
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
                        className="h-11 w-full rounded-[10px] bg-[var(--primary)] text-sm font-extrabold text-[var(--on-primary)] hover:bg-[var(--primary-hover)]"
                      >
                        {translate(locale, 'nav.signIn')}
                      </button>
                    </div>
                  ) : smsMode === 'unconfigured' ? (
                    <div
                      role="alert"
                      className="rounded-[10px] border border-[var(--no)]/30 bg-[var(--no-bg)] p-4 text-xs font-medium text-[var(--no)]"
                    >
                      {translate(locale, 'auth.resetUnavailable')}
                    </div>
                  ) : !resetRequested ? (
                    <form onSubmit={(e) => void handleRequestReset(e)} className="space-y-4">
                      <div>
                        <label
                          htmlFor="reset-phone"
                          className="block text-xs font-semibold text-[var(--text)]"
                        >
                          {translate(locale, 'form.phone')}
                        </label>
                        <input
                          id="reset-phone"
                          type="tel"
                          required
                          inputMode="tel"
                          autoComplete="tel"
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder={copy.phonePlaceholder}
                          className="mt-1.5 h-11 w-full rounded-[10px] border border-[var(--line)] bg-[var(--field)] px-3.5 text-base tabular-nums text-[var(--text)] placeholder:text-[var(--muted)]/70 transition-colors focus:border-[var(--primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/25 sm:text-sm"
                        />
                      </div>
                      {error && (
                        <div
                          role="alert"
                          className="rounded-[10px] border border-[var(--no)]/30 bg-[var(--no-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--no)]"
                        >
                          {error}
                        </div>
                      )}
                      <button
                        type="submit"
                        disabled={pending || smsMode === 'loading'}
                        className="h-11 w-full rounded-[10px] bg-[var(--primary)] text-sm font-extrabold text-[var(--on-primary)] hover:bg-[var(--primary-hover)] disabled:opacity-50"
                      >
                        {pending || smsMode === 'loading'
                          ? translate(locale, 'state.loading')
                          : translate(locale, 'auth.resetRequestBtn')}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={(e) => void handleConfirmReset(e)} className="space-y-4">
                      {resetNotice && (
                        <div className="break-words rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3.5 py-2.5 text-xs font-medium text-[var(--muted)]">
                          {resetNotice}
                        </div>
                      )}
                      <div>
                        <label
                          htmlFor="reset-token"
                          className="block text-xs font-semibold text-[var(--text)]"
                        >
                          {smsMode === 'demo_on_screen'
                            ? translate(locale, 'auth.resetTokenLabel')
                            : translate(locale, 'auth.resetCodeLabel')}
                        </label>
                        <input
                          id="reset-token"
                          type="text"
                          required
                          value={resetToken}
                          onChange={(e) => setResetToken(e.target.value)}
                          className="mt-1.5 h-11 w-full rounded-[10px] border border-[var(--line)] bg-[var(--field)] px-3.5 font-mono text-base text-[var(--text)] transition-colors focus:border-[var(--primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/25 sm:text-sm"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="reset-password"
                          className="block text-xs font-semibold text-[var(--text)]"
                        >
                          {translate(locale, 'auth.resetNewPassword')}
                        </label>
                        <div className="relative mt-1.5">
                          <input
                            id="reset-password"
                            type={showPassword ? 'text' : 'password'}
                            minLength={8}
                            required
                            autoComplete="new-password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            className="h-11 w-full rounded-[10px] border border-[var(--line)] bg-[var(--field)] pl-3.5 pr-11 text-base text-[var(--text)] transition-colors focus:border-[var(--primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/25 sm:text-sm"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={showPassword ? copy.hidePassword : copy.showPassword}
                            aria-pressed={showPassword}
                            className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-[8px] text-[var(--muted)] transition-colors hover:bg-[var(--surface)]/70 hover:text-[var(--text)]"
                          >
                            {showPassword ? (
                              <EyeOff className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Eye className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        </div>
                      </div>
                      {error && (
                        <div
                          role="alert"
                          className="rounded-[10px] border border-[var(--no)]/30 bg-[var(--no-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--no)]"
                        >
                          {error}
                        </div>
                      )}
                      <button
                        type="submit"
                        disabled={pending}
                        className="h-11 w-full rounded-[10px] bg-[var(--primary)] text-sm font-extrabold text-[var(--on-primary)] hover:bg-[var(--primary-hover)] disabled:opacity-50"
                      >
                        {pending
                          ? translate(locale, 'state.loading')
                          : translate(locale, 'auth.resetConfirmBtn')}
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          )}

          {onOpenLegal && !hideFooterLegal && (
            <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-[11px] font-medium text-[var(--muted)]">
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
      </div>
    </>
  );
};
