import React, { useEffect, useState } from 'react';
import type { Locale } from '../i18n';

interface TicketSummaryBoxProps {
  outcomeLabel: string;
  sideWord: string;
  side: 'yes' | 'no';
  priceText: string;
  message: string;
  locale: Locale;
}

const EXPAND_LABELS: Record<Locale, { more: string; less: string }> = {
  en: { more: 'Show more', less: 'Show less' },
  fr: { more: 'Voir plus', less: 'Voir moins' },
  rw: { more: 'Reba byose', less: 'Reba bicye' },
};

/**
 * Compact, wrap-safe summary message box shared by BetTicket and NbaTradeTicket.
 * Keeps long outcome labels (e.g. Kinyarwanda/French) readable without squeezing
 * sibling text, and offers an inline expand/collapse toggle for longer messages.
 */
export const TicketSummaryBox: React.FC<TicketSummaryBoxProps> = ({
  outcomeLabel,
  sideWord,
  side,
  priceText,
  message,
  locale,
}) => {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    setExpanded(false);
  }, [outcomeLabel, side]);

  const normalizedOutcome = outcomeLabel.trim().toLowerCase();
  const normalizedSideWord = sideWord.trim().toLowerCase();
  const showSidePrefix =
    normalizedOutcome.length > 0 && normalizedOutcome !== normalizedSideWord;
  const badgeText = showSidePrefix ? `${sideWord} · ${priceText}` : priceText;

  const isLong = message.length > 110 || outcomeLabel.length > 44;
  const labels = EXPAND_LABELS[locale] ?? EXPAND_LABELS.en;

  return (
    <div
      data-ticket-summary-box
      className="min-w-0 w-full space-y-1.5 overflow-hidden rounded-[10px] border border-[var(--line)] bg-[var(--field)]/60 px-3 py-2.5"
    >
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
        <span className="min-w-0 max-w-full break-words font-extrabold leading-snug text-[var(--text)]">
          {outcomeLabel || sideWord}
        </span>
        <span
          className={`inline-flex max-w-full items-center whitespace-normal break-words rounded-[5px] px-1.5 py-0.5 text-[10px] font-extrabold uppercase leading-tight tabular-nums ${
            side === 'yes'
              ? 'bg-[#00A870]/15 text-[#00875F] dark:text-[#2EE6A6]'
              : 'bg-[var(--no-bg)] text-[var(--no)]'
          }`}
        >
          {badgeText}
        </span>
      </div>
      <p
        className={`min-w-0 break-words text-xs font-medium leading-snug text-[var(--text)] ${
          isLong && !expanded ? 'line-clamp-3' : ''
        }`}
      >
        {message}
      </p>
      {isLong && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="text-[11px] font-bold text-[var(--primary)] hover:underline"
        >
          {expanded ? labels.less : labels.more}
        </button>
      )}
    </div>
  );
};
