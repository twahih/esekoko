import React, { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  ArrowLeft,
  CheckCircle2,
  Eye,
  EyeOff,
  FileCheck2,
  KeyRound,
  Lock,
  LogOut,
  Scale,
  ShieldCheck,
  User,
  UserPlus,
} from 'lucide-react';
import { formatMoney, translate, type Locale } from '../i18n';
import type { ExchangeServices } from '../api/services';
import type { ExchangeState, Market } from '../types';
import type { LegalPageKey } from './LegalView';
import { DisabledOAuthButton } from './mobile/DisabledOAuthButton';
import { MobileAuthSplash } from './mobile/MobileAuthSplash';

export type AuthPageMode = 'signin' | 'signup' | 'reset' | 'signout';

interface AuthViewProps {
  mode: AuthPageMode;
  state: ExchangeState;
  services: ExchangeServices;
  locale: Locale;
  isDark: boolean;
  hideFooterLegal?: boolean;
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
    headline: 'Trade outcomes on events that shape Rwanda.',
    subheadline:
      'Pick Yes or No on sports, economy, weather, and finance markets. Every contract settles transparently against a published official source.',
    livePreviewTitle: 'Open markets right now',
    yesChance: 'Yes',
    trustHeading: 'Built for clarity and accountability',
    trust1Title: 'Fixed RWF 100 settlement',
    trust1Body:
      'Winning contracts settle at RWF 100, losing contracts at RWF 0, and voided markets refund RWF 50 on each side.',
    trust2Title: 'Published sources & dual review',
    trust2Body:
      'Outcomes verify against stated sources like FERWAFA, BNR, NISR, and official feeds with two-admin review.',
    trust3Title: 'Play money, full audit trail',
    trust3Body:
      'No real-money card numbers are stored. Every order, fill, and balance change stays recorded in your ledger.',
    passwordMinHint: 'Minimum 8 characters',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    securityNote: 'Protected session · No real-money cards stored',
    signingIn: 'Verifying session...',
    creatingAccount: 'Creating account...',
    accountRecovery: 'Account recovery',
    resetStepLabel: 'Reset password',
    noAccountYet: 'New to Esekoko?',
    alreadyHaveAccount: 'Already have an account?',
    createAction: 'Create account',
    signInAction: 'Sign in',
    mobileTrustToggle: 'How Esekoko works',
    trustFooterMeta: 'EN · FR · RW',
  },
  fr: {
    eyebrow: 'Bourse d’événements du Rwanda · Argent fictif · 18+',
    headline: 'Échangez sur les événements qui façonnent le Rwanda.',
    subheadline:
      'Choisissez Oui ou Non sur le sport, l’économie, la météo et la finance. Chaque contrat est réglé selon une source officielle publiée.',
    livePreviewTitle: 'Marchés ouverts en ce moment',
    yesChance: 'Oui',
    trustHeading: 'Conçu pour la clarté et la responsabilité',
    trust1Title: 'Règlement fixe à 100 RWF',
    trust1Body:
      'Un contrat gagnant paie 100 RWF, un perdant 0 RWF, et un marché annulé rembourse 50 RWF de chaque côté.',
    trust2Title: 'Sources officielles et double contrôle',
    trust2Body:
      'Résolutions vérifiées sur des sources déclarées (FERWAFA, BNR, NISR, flux officiels) avec validation à deux administrateurs.',
    trust3Title: 'Argent fictif, historique complet',
    trust3Body:
      'Aucune carte bancaire n’est enregistrée. Chaque ordre, exécution et mouvement de solde reste dans votre journal.',
    passwordMinHint: '8 caractères minimum',
    showPassword: 'Afficher le mot de passe',
    hidePassword: 'Masquer le mot de passe',
    securityNote: 'Session protégée · Aucune carte bancaire enregistrée',
    signingIn: 'Vérification de la session...',
    creatingAccount: 'Création du compte...',
    accountRecovery: 'Récupération du compte',
    resetStepLabel: 'Réinitialiser le mot de passe',
    noAccountYet: 'Nouveau sur Esekoko ?',
    alreadyHaveAccount: 'Vous avez déjà un compte ?',
    createAction: 'Créer un compte',
    signInAction: 'Se connecter',
    mobileTrustToggle: 'Comment fonctionne Esekoko',
    trustFooterMeta: 'EN · FR · RW',
  },
  rw: {
    eyebrow: 'Isoko ry’ibibera mu Rwanda · Amafaranga yo gukina · 18+',
    headline: 'Cura amasezerano ku bikorwa bigira ingaruka ku Rwanda.',
    subheadline:
      'Hitamo Yego cyangwa Oya kuri siporo, ubukungu, ikirere n’imari. Buri masezerano akemurwa mu mucyo hagendewe ku isoko ryemewe ryatangajwe.',
    livePreviewTitle: 'Amasoko afunguye ubu',
    yesChance: 'Yego',
    trustHeading: 'Byubakiwe ku mucyo no gucunga neza',
    trust1Title: 'Kwishyura kuri RWF 100',
    trust1Body:
      'Amasezerano yatsinze yishyura RWF 100, ayatsinzwe RWF 0, naho isoko risheshejwe risubiza RWF 50 kuri buri ruhande.',
    trust2Title: 'Amasoko yemewe n’igenzura rya babiri',
    trust2Body:
      'Ibyavuye bigenzurwa ku masoko yatangajwe nka FERWAFA, BNR, NISR hamwe n’isuzuma ry’abayobozi babiri.',
    trust3Title: 'Amafaranga yo gukina, nta makarita',
    trust3Body:
      'Nta makuru y’amakarita nyakuri abikwa. Buri komande n’impinduka ku mufuka biguma mu mateka ya konti yawe.',
    passwordMinHint: 'Nibura inyuguti 8',
    showPassword: 'Erekana ijambo ry’ibanga',
    hidePassword: 'Hisha ijambo ry’ibanga',
    securityNote: 'Konti irarinzwe · Nta makuru y’amakarita abikwa',
    signingIn: 'Kugenzura konti...',
    creatingAccount: 'Gufungura konti...',
    accountRecovery: 'Kugarura konti',
    resetStepLabel: 'Hindura ijambo ry’ibanga',
    noAccountYet: 'Uri mushya kuri Esekoko?',
    alreadyHaveAccount: 'Usanganywe konti?',
    createAction: 'Fungura konti',
    signInAction: 'Injira',
    mobileTrustToggle: 'Uko Esekoko ikora',
    trustFooterMeta: 'EN · FR · RW',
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
  onChangeMode,
  onSignIn,
  onSignUp,
  onSignOut,
  onQuickSwitchAccount,
  onBackToMarkets,
  onGoToPortfolio,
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
    {
      icon: Scale,
      title: copy.trust1Title,
      body: copy.trust1Body,
    },
    {
      icon: FileCheck2,
      title: copy.trust2Title,
      body: copy.trust2Body,
    },
    {
      icon: ShieldCheck,
      title: copy.trust3Title,
      body: copy.trust3Body,
    },
  ];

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
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className={`mx-auto w-full min-w-0 overflow-x-hidden pb-16 pt-2 sm:pt-6 lg:pb-16 ${
        isAuthSplit ? 'max-w-[1120px]' : 'max-w-[460px]'
      }`}
    >
      {state.user.signedIn && (
        <button
          type="button"
          onClick={onBackToMarkets}
          className="mb-5 inline-flex min-h-[36px] items-center gap-1.5 text-xs font-bold text-[var(--muted)] transition-colors hover:text-[var(--text)]"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>{translate(locale, 'auth.backToMarkets')}</span>
        </button>
      )}

      {isAuthSplit ? (
        <div className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,1.18fr)_minmax(380px,430px)] lg:gap-14 lg:pt-4">
          {/* LEFT COLUMN (Desktop): Brand story, live market pulse & verifiable trust pillars */}
          <section className="hidden min-w-0 flex-col lg:flex" aria-label="About Esekoko">
            <p className="text-xs font-semibold tracking-wide text-[var(--primary)]">
              {copy.eyebrow}
            </p>
            <h1
              className="heading-tight mt-3 max-w-[18ch] text-[clamp(2.15rem,3.4vw,3rem)] font-extrabold leading-[1.08] tracking-[-0.03em] text-[var(--text)]"
              style={{ textWrap: 'balance' }}
            >
              {copy.headline}
            </h1>
            <p className="mt-4 max-w-[54ch] text-[15px] leading-[1.6] text-[var(--muted)]">
              {copy.subheadline}
            </p>

            {/* Real live market snapshot (rendered only when real open markets exist) */}
            {previewMarkets.length > 0 && (
              <div className="mt-8 border-t border-[var(--line)] pt-5">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h2 className="text-xs font-bold tracking-wide text-[var(--muted)]">
                    {copy.livePreviewTitle}
                  </h2>
                  <span className="text-[11px] font-medium text-[var(--muted)]">
                    {copy.trustFooterMeta}
                  </span>
                </div>
                <div className="divide-y divide-[var(--line)]/80">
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
                          <div className="mt-1.5 h-1.5 w-full max-w-[260px] overflow-hidden rounded-full bg-[var(--field)]">
                            <div
                              className="h-full rounded-full bg-[var(--primary)]"
                              style={{ width: `${chance}%` }}
                            />
                          </div>
                        </div>
                        <div className="shrink-0 text-right tabular-nums">
                          <div className="text-lg font-extrabold leading-none text-[var(--text)]">
                            {chance}%
                          </div>
                          <div className="mt-1 text-[11px] font-medium text-[var(--muted)]">
                            {copy.yesChance}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Honest 3-pillar trust architecture (hairline dividers, no nested cards) */}
            <div className="mt-8 border-t border-[var(--line)] pt-6">
              <div className="grid grid-cols-1 gap-5 sm:grid-cols-3">
                {trustPillars.map((pillar) => {
                  const Icon = pillar.icon;
                  return (
                    <div key={pillar.title} className="min-w-0">
                      <Icon className="h-4 w-4 text-[var(--primary)]" aria-hidden="true" />
                      <h3 className="mt-2.5 text-sm font-bold leading-snug text-[var(--text)]">
                        {pillar.title}
                      </h3>
                      <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">
                        {pillar.body}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* RIGHT COLUMN (Desktop) / PRIMARY VIEW (Mobile): Clean, focused Auth Card */}
          <div className="mx-auto w-full min-w-0 max-w-[440px] lg:mx-0">
            {/* Compact mobile intro line so entry feels warm and trustworthy above the fold */}
            <div className="mb-4 lg:hidden">
              <p className="text-[11px] font-semibold tracking-wide text-[var(--primary)]">
                {copy.eyebrow}
              </p>
              <p className="mt-1 text-sm leading-snug text-[var(--muted)]">
                {copy.headline}
              </p>
            </div>

            <div className="surface-crystal-static min-w-0 overflow-hidden rounded-[16px] p-5 sm:p-7">
              {/* Full-width 2-column segmented switcher (never cramped, 44px touch target) */}
              <div
                role="tablist"
                aria-label={mode === 'signup' ? copy.createAction : copy.signInAction}
                className="grid w-full grid-cols-2 gap-1 rounded-[10px] border border-[var(--line)] bg-[var(--field)] p-1"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signin'}
                  onClick={() => switchMode('signin')}
                  className={`min-h-[40px] whitespace-nowrap rounded-[7px] px-3 text-xs font-bold transition-colors ${
                    mode === 'signin'
                      ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {translate(locale, 'nav.signIn')}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signup'}
                  onClick={() => switchMode('signup')}
                  className={`min-h-[40px] whitespace-nowrap rounded-[7px] px-3 text-xs font-bold transition-colors ${
                    mode === 'signup'
                      ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {translate(locale, 'nav.signUp')}
                </button>
              </div>

              <div className="mt-6 space-y-5">
                <div>
                  <h2
                    className="heading-tight text-[24px] font-extrabold leading-tight tracking-[-0.02em] text-[var(--text)]"
                    style={{ textWrap: 'balance' }}
                  >
                    {mode === 'signup'
                      ? translate(locale, 'auth.signUpTitle')
                      : translate(locale, 'auth.signInTitle')}
                  </h2>
                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">
                    {mode === 'signup'
                      ? translate(locale, 'auth.bonusNote')
                      : services.core.kind === 'backend'
                        ? translate(locale, 'account.modeNoteBackend')
                        : translate(locale, 'account.modeNote')}
                  </p>
                </div>

                {services.core.kind !== 'backend' && (
                  <div className="rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] p-3">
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
                                onBackToMarkets();
                              }}
                              className={`flex min-h-[40px] min-w-0 items-center justify-between gap-2 rounded-[8px] border px-3 py-2 text-left text-xs transition-colors ${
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

                <form onSubmit={(e) => void handleAuthSubmit(e)} className="space-y-4">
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
                        className="mt-1.5 h-11 w-full rounded-[10px] border border-[var(--line)] bg-[var(--field)] px-3.5 text-base text-[var(--text)] placeholder:text-[var(--muted)] transition-colors focus:border-[var(--primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/25 sm:text-sm"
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
                      placeholder="078 123 4567"
                      className="mt-1.5 h-11 w-full rounded-[10px] border border-[var(--line)] bg-[var(--field)] px-3.5 text-base tabular-nums text-[var(--text)] placeholder:text-[var(--muted)] transition-colors focus:border-[var(--primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/25 sm:text-sm"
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
                        className="h-11 w-full rounded-[10px] border border-[var(--line)] bg-[var(--field)] pl-3.5 pr-11 text-base text-[var(--text)] placeholder:text-[var(--muted)] transition-colors focus:border-[var(--primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/25 sm:text-sm"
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
                    <label className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-[8px] border border-[var(--line)]/70 bg-[var(--surface-subtle)] px-3 py-2 text-xs font-medium text-[var(--text)]">
                      <input
                        type="checkbox"
                        checked={adult}
                        onChange={(e) => {
                          setAdult(e.target.checked);
                          setError(null);
                        }}
                        className="h-4 w-4 shrink-0 accent-[var(--primary)]"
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
                    className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-[10px] bg-[var(--primary)] px-4 text-sm font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {mode === 'signup' && !pending && <UserPlus className="h-4 w-4" />}
                    <span>
                      {pending
                        ? mode === 'signup'
                          ? copy.creatingAccount
                          : copy.signingIn
                        : mode === 'signup'
                          ? translate(locale, 'nav.signUp')
                          : translate(locale, 'nav.signIn')}
                    </span>
                  </button>

                  <div className="pt-1">
                    <DisabledOAuthButton locale={locale} variant="outlined" />
                  </div>

                  <p className="flex items-center justify-center gap-1.5 text-center text-[11px] font-medium text-[var(--muted)]">
                    <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>{copy.securityNote}</span>
                  </p>
                </form>

                <div className="flex flex-wrap items-center justify-center gap-1.5 border-t border-[var(--line)] pt-4 text-xs text-[var(--muted)]">
                  <span>{mode === 'signup' ? copy.alreadyHaveAccount : copy.noAccountYet}</span>
                  <button
                    type="button"
                    onClick={() => switchMode(mode === 'signup' ? 'signin' : 'signup')}
                    className="font-bold text-[var(--primary)] transition-colors hover:underline"
                  >
                    {mode === 'signup' ? copy.signInAction : copy.createAction}
                  </button>
                </div>
              </div>
            </div>

            {/* MOBILE TRUST SECTION (below card so sign-in stays immediately reachable) */}
            <section
              className="mt-8 space-y-6 border-t border-[var(--line)] pt-6 lg:hidden"
              aria-label={copy.mobileTrustToggle}
            >
              {previewMarkets.length > 0 && (
                <div>
                  <h2 className="mb-2.5 text-xs font-bold tracking-wide text-[var(--muted)]">
                    {copy.livePreviewTitle}
                  </h2>
                  <div className="divide-y divide-[var(--line)]/80">
                    {previewMarkets.map((market) => {
                      const chance = getMarketChancePct(market);
                      const title = market.title[locale] || market.title.en;
                      return (
                        <div
                          key={market.id}
                          className="flex items-center justify-between gap-4 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="text-[11px] font-medium text-[var(--muted)]">
                              {market.category}
                            </div>
                            <div className="mt-0.5 line-clamp-2 text-[13px] font-semibold leading-snug text-[var(--text)]">
                              {title}
                            </div>
                          </div>
                          <div className="shrink-0 text-right tabular-nums">
                            <div className="text-base font-extrabold leading-none text-[var(--text)]">
                              {chance}%
                            </div>
                            <div className="mt-0.5 text-[10px] font-medium text-[var(--muted)]">
                              {copy.yesChance}
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div>
                <h2 className="text-xs font-bold tracking-wide text-[var(--muted)]">
                  {copy.trustHeading}
                </h2>
                <div className="mt-3 divide-y divide-[var(--line)]/80">
                  {trustPillars.map((pillar) => {
                    const Icon = pillar.icon;
                    return (
                      <div key={pillar.title} className="flex items-start gap-3 py-3">
                        <Icon
                          className="mt-0.5 h-4 w-4 shrink-0 text-[var(--primary)]"
                          aria-hidden="true"
                        />
                        <div className="min-w-0">
                          <h3 className="text-sm font-bold leading-snug text-[var(--text)]">
                            {pillar.title}
                          </h3>
                          <p className="mt-0.5 text-xs leading-relaxed text-[var(--muted)]">
                            {pillar.body}
                          </p>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>
          </div>
        </div>
      ) : (
        /* SIGN OUT & PASSWORD RESET PAGES — calm, focused single card */
        <div className="surface-crystal-static min-w-0 overflow-hidden rounded-[16px] p-5 sm:p-7">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <img src={logoSrc} alt="Esekoko" className="h-6 w-auto shrink-0" />
            <button
              type="button"
              onClick={() => switchMode('signin')}
              className="text-xs font-bold text-[var(--muted)] transition-colors hover:text-[var(--text)]"
            >
              {translate(locale, 'nav.signIn')}
            </button>
          </div>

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
                  <div className="flex flex-col gap-2.5">
                    <button
                      type="button"
                      onClick={() => switchMode('signin')}
                      className="h-11 w-full rounded-[10px] bg-[var(--primary)] text-sm font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
                    >
                      {translate(locale, 'auth.signInAgain')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {mode === 'reset' && (
            <div className="mt-6 space-y-5">
              <div>
                <div className="inline-flex items-center gap-1.5 text-xs font-bold text-[var(--primary)]">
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
                      placeholder="078 123 4567"
                      className="mt-1.5 h-11 w-full rounded-[10px] border border-[var(--line)] bg-[var(--field)] px-3.5 text-base tabular-nums text-[var(--text)] placeholder:text-[var(--muted)] transition-colors focus:border-[var(--primary)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/25 sm:text-sm"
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

              <div className="border-t border-[var(--line)] pt-4 text-center">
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
    </>
  );
};
