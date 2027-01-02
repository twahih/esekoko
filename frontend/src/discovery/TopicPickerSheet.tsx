import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, X } from 'lucide-react';
import { CATEGORY_OPTIONS, getCategoryLabel } from '../categoryConfig';
import type { Locale } from '../i18n';
import { getDiscoveryCopy } from './predictionMath';

export interface TopicPickerSheetProps {
  open: boolean;
  locale: Locale;
  initialSelected?: string[];
  onSave: (categories: string[]) => Promise<void> | void;
  onSkip: () => void;
}

const PICKABLE_CATEGORIES = CATEGORY_OPTIONS.filter((c) => c !== 'All');

/**
 * Optional, skippable post-signup 3-topic picker. No extra sign-in wall.
 */
export const TopicPickerSheet: React.FC<TopicPickerSheetProps> = ({
  open,
  locale,
  initialSelected = [],
  onSave,
  onSkip,
}) => {
  const copy = getDiscoveryCopy(locale);
  const [selected, setSelected] = useState<string[]>(initialSelected);
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  const toggle = (cat: string) => {
    setSelected((prev) =>
      prev.includes(cat) ? prev.filter((item) => item !== cat) : [...prev, cat]
    );
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(selected);
    } finally {
      setSaving(false);
    }
  };

  const sheetNode = (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/55 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={copy.pickTopicsTitle}
      data-testid="topic-picker-sheet"
    >
      <div className="w-full max-w-md rounded-t-[18px] border border-[var(--line)] bg-[var(--surface)] p-5 sm:rounded-[16px]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold tracking-[-0.02em] text-[var(--text)]">
              {copy.pickTopicsTitle}
            </h2>
            <p className="mt-1 text-sm text-[var(--muted)]">{copy.pickTopicsBody}</p>
          </div>
          <button
            type="button"
            onClick={onSkip}
            aria-label={copy.skipForNow}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--field)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {PICKABLE_CATEGORIES.map((cat) => {
            const active = selected.includes(cat);
            return (
              <button
                key={cat}
                type="button"
                onClick={() => toggle(cat)}
                aria-pressed={active}
                className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-[10px] border px-3.5 text-sm font-semibold transition-colors ${
                  active
                    ? 'border-[var(--primary)] bg-[var(--primary)]/12 text-[var(--primary)]'
                    : 'border-[var(--line)] bg-[var(--field)] text-[var(--text)] hover:border-[var(--primary)]/40'
                }`}
              >
                {active && <Check className="h-3.5 w-3.5" />}
                <span>{getCategoryLabel(cat, locale)}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row">
          <button
            type="button"
            onClick={onSkip}
            className="flex min-h-[44px] flex-1 items-center justify-center rounded-[10px] border border-[var(--line)] px-4 text-sm font-semibold text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
          >
            {copy.skipForNow}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="flex min-h-[44px] flex-1 items-center justify-center rounded-[10px] bg-[var(--primary)] px-4 text-sm font-bold text-[var(--on-primary)] disabled:opacity-60"
          >
            {copy.saveTopics}
            {selected.length > 0 ? ` (${selected.length})` : ''}
          </button>
        </div>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(sheetNode, document.body);
  }
  return sheetNode;
};
