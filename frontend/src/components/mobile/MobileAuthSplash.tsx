import React, { useEffect, useState } from 'react';
import type { Locale } from '../../i18n';
import { DisabledOAuthButton } from './DisabledOAuthButton';

export interface MobileAuthSplashProps {
  locale: Locale;
  logoSrc: string;
  onCreateAccount: () => void;
  onSignIn: () => void;
  onOpenLegal: (page: 'terms' | 'privacy' | 'rules') => void;
}

const TOPICS: Record<Locale, string[]> = {
  en: ['sports', 'economics', 'weather', 'culture', 'finance'],
  fr: ['le sport', "l'économie", 'la météo', 'la culture', 'la finance'],
  rw: ['imikino', 'ubukungu', 'ikirere', 'umuco', 'imari'],
};

/**
 * Full-bleed mobile entry splash screen matching the approved specification:
 * - eSokoko emerald gradient + lowercase wordmark
 * - Calm rotating topic headline
 * - Disabled Google Sign-In button ("Coming soon")
 * - Phone-first primary "Create account with phone" CTA
 * - Outlined "Have an account? Log in" secondary CTA
 */
export const MobileAuthSplash: React.FC<MobileAuthSplashProps> = ({
  locale,
  logoSrc,
  onCreateAccount,
  onSignIn,
  onOpenLegal,
}) => {
  const topics = TOPICS[locale] ?? TOPICS.en;
  const [topicIdx, setTopicIdx] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setTopicIdx((i) => (i + 1) % topics.length);
    }, 2600);
    return () => window.clearInterval(timer);
  }, [topics.length]);

  const prefix =
    locale === 'fr' ? 'Pariez sur' : locale === 'rw' ? 'Gura isoko kuri' : 'Trade on';
  const createCta =
    locale === 'fr'
      ? 'Créer un compte par téléphone'
      : locale === 'rw'
        ? 'Fungura konti ukoresheje telefoni'
        : 'Create account with phone';
  const signInCta =
    locale === 'fr'
      ? 'Déjà un compte ? Connexion'
      : locale === 'rw'
        ? 'Ufite konti? Injira'
        : 'Have an account? Log in';

  return (
    <div
      data-testid="mobile-auth-splash"
      className="flex min-h-[100dvh] flex-col justify-between bg-gradient-to-b from-[#00875F] via-[#00694A] to-[#06281C] px-6 pb-safe pt-12 text-white md:hidden"
    >
      {/* Top wordmark */}
      <div className="flex flex-1 flex-col items-center justify-center text-center">
        <img
          src={logoSrc}
          alt="esekoko"
          className="h-8 w-auto brightness-0 invert"
        />
        <h1 className="mt-8 text-[32px] font-extrabold leading-tight tracking-[-0.03em] text-white">
          <span className="block opacity-90">{prefix}</span>
          <span className="block text-[#2EE6A6] transition-opacity duration-300">
            {topics[topicIdx]}
          </span>
        </h1>
        <p className="mt-3 max-w-[280px] text-sm font-medium text-white/75">
          {locale === 'fr'
            ? "Marchés de prédiction du Rwanda — rapide, simple, avec votre téléphone."
            : locale === 'rw'
              ? 'Amasoko y’ubusesenguzi mu Rwanda — ukoresheje nimero yawe ya telefoni.'
              : 'Prediction markets built for Rwanda — simple, phone-first trading.'}
        </p>
      </div>

      {/* Bottom-pinned action stack */}
      <div className="space-y-3 pb-6">
        <DisabledOAuthButton locale={locale} variant="solid" />

        <button
          type="button"
          onClick={onCreateAccount}
          className="flex h-[52px] w-full items-center justify-center rounded-full bg-[#2EE6A6] px-5 text-[15px] font-extrabold text-[#08140F] transition-transform active:scale-[0.985]"
        >
          {createCta}
        </button>

        <button
          type="button"
          onClick={onSignIn}
          className="flex h-[52px] w-full items-center justify-center rounded-full border border-white/35 bg-white/10 px-5 text-[15px] font-bold text-white backdrop-blur-sm transition-colors active:bg-white/20"
        >
          {signInCta}
        </button>

        <p className="pt-2 text-center text-[11px] leading-relaxed text-white/65">
          18+ ·{' '}
          <button type="button" onClick={() => onOpenLegal('terms')} className="underline">
            {locale === 'fr' ? 'Conditions' : locale === 'rw' ? 'Amategeko' : 'Terms'}
          </button>
          {' · '}
          <button type="button" onClick={() => onOpenLegal('privacy')} className="underline">
            {locale === 'fr' ? 'Confidentialité' : locale === 'rw' ? 'Ibanga' : 'Privacy'}
          </button>
          {' · '}
          <button type="button" onClick={() => onOpenLegal('rules')} className="underline">
            {locale === 'fr' ? 'Règles' : locale === 'rw' ? 'Amabwiriza' : 'Rules'}
          </button>
        </p>
      </div>
    </div>
  );
};
