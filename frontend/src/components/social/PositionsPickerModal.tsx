import React, { useMemo, useState } from 'react';
import { formatMoney, formatNumber, type Locale } from '../../i18n';
import { Check, X } from 'lucide-react';
import type { AttachablePositionOption } from '../../social/socialTypes';
import { SOCIAL_MAX_ATTACHED_POSITIONS } from '../../social/socialTypes';

interface PositionsPickerModalProps {
  open: boolean;
  positions: AttachablePositionOption[];
  selectedMarketIds: string[];
  locale?: Locale;
  onDone: (selectedIds: string[]) => void;
  onClose: () => void;
}

/** Matches Screenshot 1 ("Your positions" modal with Open/Closed tabs, empty state, and Done pill). */
export const PositionsPickerModal: React.FC<PositionsPickerModalProps> = ({
  open,
  positions,
  selectedMarketIds,
  locale = 'en',
  onDone,
  onClose,
}) => {
  const [statusTab, setStatusTab] = useState<'open' | 'closed'>('open');
  const [draft, setDraft] = useState<string[]>(selectedMarketIds);

  React.useEffect(() => {
    if (open) setDraft(selectedMarketIds);
  }, [open, selectedMarketIds]);

  const filtered = useMemo(
    () => positions.filter((p) => p.status === statusTab),
    [positions, statusTab]
  );

  if (!open) return null;

  const toggle = (marketId: string) => {
    setDraft((prev) => {
      if (prev.includes(marketId)) return prev.filter((id) => id !== marketId);
      if (prev.length >= SOCIAL_MAX_ATTACHED_POSITIONS) return prev;
      return [...prev, marketId];
    });
  };

  return (
    <div
      className="glass-backdrop fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Your positions"
      onClick={onClose}
    >
      <div
        className="glass-modal flex w-full max-w-[460px] flex-col overflow-hidden rounded-[20px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="relative flex items-center justify-center px-5 pb-3 pt-4">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="absolute left-4 top-3.5 rounded-full p-1.5 text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" />
          </button>
          <h3 className="text-[15px] font-extrabold text-[var(--text)]">Your positions</h3>
        </div>

        <div className="flex items-center gap-2 px-5 pb-3">
          {(['open', 'closed'] as const).map((tab) => {
            const active = statusTab === tab;
            return (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusTab(tab)}
                className={`rounded-full border px-4 py-1.5 text-xs font-bold capitalize transition-colors ${
                  active
                    ? 'border-[var(--text)] text-[var(--text)]'
                    : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                {tab}
              </button>
            );
          })}
        </div>

        <div className="min-h-[220px] max-h-[340px] overflow-y-auto px-5 py-3">
          {filtered.length === 0 ? (
            <div className="flex h-[200px] flex-col items-center justify-center text-center">
              <div className="text-sm font-extrabold text-[var(--text)]">
                {statusTab === 'open' ? 'No open positions' : 'No closed positions'}
              </div>
              <p className="mt-1 text-xs text-[var(--muted)]">
                Make a trade on any open market to attach a position.
              </p>
            </div>
          ) : (
            <div className="space-y-2">
              {filtered.map((pos) => {
                const selected = draft.includes(pos.marketId);
                return (
                  <button
                    key={`${pos.marketId}-${pos.side}`}
                    type="button"
                    onClick={() => toggle(pos.marketId)}
                    className={`flex w-full items-center justify-between gap-3 rounded-[12px] border p-3 text-left transition-colors ${
                      selected
                        ? 'border-[var(--primary)] bg-[var(--primary)]/10'
                        : 'border-[var(--line)] hover:bg-[var(--field)]/60'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-extrabold text-[var(--text)]">
                        {pos.title}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 text-[11px]">
                        <span
                          className={`font-extrabold ${
                            pos.side === 'yes'
                              ? 'text-[#00875F] dark:text-[#2EE6A6]'
                              : 'text-[#D92D20] dark:text-[#F87171]'
                          }`}
                        >
                          {pos.side.toUpperCase()} · {formatNumber(pos.contracts, locale)} contracts
                        </span>
                        {pos.costRwf !== undefined && (
                          <span className="tabular-nums text-[var(--muted)]">
                            {formatMoney(pos.costRwf, locale)}
                          </span>
                        )}
                      </div>
                    </div>
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                        selected
                          ? 'border-[var(--primary)] bg-[var(--primary)] text-[var(--on-primary)]'
                          : 'border-[var(--line)]'
                      }`}
                    >
                      {selected && <Check className="h-3 w-3" />}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between border-t border-[var(--line)] px-5 py-3.5">
          <span className="text-xs text-[var(--muted)] tabular-nums">
            {draft.length} of {SOCIAL_MAX_ATTACHED_POSITIONS} selected
          </span>
          <button
            type="button"
            onClick={() => onDone(draft)}
            className="h-9 rounded-full bg-[var(--text)] px-5 text-xs font-extrabold text-[var(--bg)] transition-opacity hover:opacity-90"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
