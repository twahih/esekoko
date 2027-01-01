import React, { useState } from 'react';
import type { Locale } from '../../i18n';

export const GOOGLE_AUTH_ENABLED =
  String(import.meta.env.VITE_GOOGLE_AUTH_ENABLED ?? 'false').toLowerCase() === 'true';

export interface DisabledOAuthButtonProps {
  locale: Locale;
  variant?: 'solid' | 'outlined';
  className?: string;
}

/**
 * Architectural placeholder for future Google Sign-In.
 * Strictly DISABLED when VITE_GOOGLE_AUTH_ENABLED !== 'true' — triggers zero network calls.
 * Phone number remains the primary authentication method.
 */
export const DisabledOAuthButton: React.FC<DisabledOAuthButtonProps> = ({
  locale,
  variant = 'solid',
  className = '',
}) => {
  const [showNote, setShowNote] = useState(false);

  const label =
    locale === 'fr'
      ? 'Continuer avec Google'
      : locale === 'rw'
        ? 'Komeza na Google'
        : 'Continue with Google';
  const comingSoon =
    locale === 'fr'
      ? 'Bientôt disponible'
      : locale === 'rw'
        ? 'Biraje vuba'
        : 'Coming soon';
  const noteText =
    locale === 'fr'
      ? 'La connexion Google sera bientôt disponible. Utilisez votre numéro de téléphone.'
      : locale === 'rw'
        ? 'Kwinjira ukoresheje Google biraje vuba. Koresha nimero yawe ya telefoni.'
        : 'Google sign-in is coming soon. Please use your phone number for now.';

  const baseStyle =
    variant === 'solid'
      ? 'bg-white text-[#08140F]'
      : 'border border-[var(--line)] bg-[var(--surface)] text-[var(--text)]';

  return (
    <div className="w-full">
      <button
        type="button"
        aria-disabled={!GOOGLE_AUTH_ENABLED}
        data-testid="google-oauth-button"
        onClick={() => {
          if (!GOOGLE_AUTH_ENABLED) {
            setShowNote(true);
          }
        }}
        className={`flex h-[52px] w-full items-center justify-center gap-2 rounded-full px-4 text-sm font-bold transition-opacity sm:gap-2.5 sm:px-5 sm:text-[15px] ${baseStyle} ${
          GOOGLE_AUTH_ENABLED ? 'hover:opacity-95 active:scale-[0.99]' : 'cursor-not-allowed opacity-60'
        } ${className}`}
      >
        <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill="#4285F4"
            d="M23.49 12.27c0-.85-.08-1.68-.22-2.48H12v4.69h6.44a5.5 5.5 0 0 1-2.39 3.61v3h3.87c2.26-2.08 3.57-5.15 3.57-8.82Z"
          />
          <path
            fill="#34A853"
            d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.11A12 12 0 0 0 12 24Z"
          />
          <path
            fill="#FBBC05"
            d="M5.29 14.29a7.17 7.17 0 0 1 0-4.58V6.6H1.29a12 12 0 0 0 0 10.8l4-3.11Z"
          />
          <path
            fill="#EA4335"
            d="M12 4.76c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.6l4 3.11c.94-2.84 3.59-4.95 6.71-4.95Z"
          />
        </svg>
        <span className="truncate">{label}</span>
        {!GOOGLE_AUTH_ENABLED && (
          <span className="shrink-0 whitespace-nowrap rounded-full bg-black/10 px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-[0.04em]">
            {comingSoon}
          </span>
        )}
      </button>
      {showNote && !GOOGLE_AUTH_ENABLED && (
        <p className="mt-2 text-center text-xs font-medium text-white/85 dark:text-[var(--muted)]">
          {noteText}
        </p>
      )}
    </div>
  );
};
