import React from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, BookOpen, Lock, Scale, ShieldCheck } from 'lucide-react';
import { translate, type Locale } from '../i18n';

export type LegalPageKey = 'terms' | 'rules' | 'privacy' | 'responsible-play';

interface LegalViewProps {
  page: LegalPageKey;
  locale: Locale;
  signedIn?: boolean;
  onSelectPage: (page: LegalPageKey) => void;
  onBack: () => void;
}

const LEGAL_META: Record<
  LegalPageKey,
  {
    titleKey: 'legal.termsTitle' | 'legal.rulesTitle' | 'legal.privacyTitle' | 'legal.responsibleTitle';
    bodyKey: 'legal.termsBody' | 'legal.rulesBody' | 'legal.privacyBody' | 'legal.responsibleBody';
    Icon: React.FC<{ className?: string }>;
  }
> = {
  terms: { titleKey: 'legal.termsTitle', bodyKey: 'legal.termsBody', Icon: Scale },
  rules: { titleKey: 'legal.rulesTitle', bodyKey: 'legal.rulesBody', Icon: BookOpen },
  privacy: { titleKey: 'legal.privacyTitle', bodyKey: 'legal.privacyBody', Icon: Lock },
  'responsible-play': {
    titleKey: 'legal.responsibleTitle',
    bodyKey: 'legal.responsibleBody',
    Icon: ShieldCheck,
  },
};

export const LegalView: React.FC<LegalViewProps> = ({
  page,
  locale,
  signedIn = true,
  onSelectPage,
  onBack,
}) => {
  const active = LEGAL_META[page];
  const ActiveIcon = active.Icon;

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="mx-auto max-w-[760px] space-y-5 pb-28 pt-2 lg:space-y-6 lg:pb-12 lg:pt-0"
    >
      <button
        type="button"
        onClick={onBack}
        className={`${
          signedIn ? 'hidden md:inline-flex' : 'inline-flex'
        } items-center gap-1.5 text-xs font-bold text-[var(--muted)] transition-colors hover:text-[var(--text)]`}
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>
          {translate(locale, signedIn ? 'auth.backToMarkets' : 'auth.backToSignIn')}
        </span>
      </button>

      <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
        {(Object.keys(LEGAL_META) as LegalPageKey[]).map((key) => {
          const item = LEGAL_META[key];
          const isCurrent = key === page;
          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelectPage(key)}
              className={`shrink-0 rounded-[8px] px-3.5 py-2 text-xs font-bold transition-colors ${
                isCurrent
                  ? 'bg-[var(--text)] text-[var(--bg)]'
                  : 'border border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {translate(locale, item.titleKey)}
            </button>
          );
        })}
      </div>

      <article className="rounded-[16px] border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-8">
        <div className="flex items-center gap-2 text-[11px] font-extrabold uppercase tracking-[0.04em] text-[var(--primary)]">
          <ActiveIcon className="h-4 w-4" />
          <span>{translate(locale, 'legal.draftEyebrow')}</span>
        </div>

        <h1 className="heading-tight mt-2 text-2xl text-[var(--text)] sm:text-[30px]">
          {translate(locale, active.titleKey)}
        </h1>

        <p className="mt-4 text-sm leading-relaxed text-[var(--text)]">
          {translate(locale, active.bodyKey)}
        </p>

        <div className="mt-6 rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] p-4 text-xs leading-relaxed text-[var(--muted)]">
          {translate(locale, 'legal.draftNotice')}
        </div>
      </article>
    </motion.div>
  );
};
