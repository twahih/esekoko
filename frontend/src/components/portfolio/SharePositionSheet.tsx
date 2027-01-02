import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Check, Share2, X } from 'lucide-react';
import { formatKigaliDate, formatKigaliTime, formatMoney, type Locale } from '../../i18n';
import type { PortfolioScreenCopy } from './portfolioCopy';
import { formatAvgPrice, formatSignedPct, formatSignedRwf, getCompactOutcomeLabel } from './portfolioMath';
import type { PortfolioPositionRow } from './portfolioTypes';

type ShareCardKind = 'pick' | 'position' | 'result';

interface SharePositionSheetProps {
  open: boolean;
  onClose: () => void;
  locale: Locale;
  copy: PortfolioScreenCopy;
  row: PortfolioPositionRow | null;
  settledResult?: {
    won: boolean;
    refunded?: boolean;
    returnPct?: number | null;
    pnl?: number | null;
  };
  onShared?: (message: string) => void;
}

/**
 * Privacy-safe Esekoko share card preview & export sheet.
 * Never includes wallet balance, phone number, email, or account ID.
 */
export const SharePositionSheet: React.FC<SharePositionSheetProps> = ({
  open,
  onClose,
  locale,
  copy,
  row,
  settledResult,
  onShared,
}) => {
  const reduced = useReducedMotion();
  const [cardKind, setCardKind] = useState<ShareCardKind>(settledResult ? 'result' : 'position');
  // Spec: amounts switch is OFF by default for privacy
  const [showAmounts, setShowAmounts] = useState(false);
  const [copied, setCopied] = useState(false);

  const asOfLabel = useMemo(() => {
    const now = Date.now();
    return `${copy.asOf} ${formatKigaliDate(now, locale)}, ${formatKigaliTime(now)}`;
  }, [copy.asOf, locale]);

  if (!row) return null;

  const compactPick = getCompactOutcomeLabel(row.outcomeName, row.side, locale);
  const question = row.market.title[locale];
  const returnPct = settledResult ? settledResult.returnPct ?? null : row.unrealizedPnlPct;
  const pnlVal = settledResult ? settledResult.pnl ?? null : row.unrealizedPnl;

  const headlineMetric = (() => {
    if (cardKind === 'pick') {
      return row.markPrice !== null ? `${Math.round(row.markPrice)}%` : '—';
    }
    if (cardKind === 'result' && settledResult) {
      if (settledResult.refunded) return copy.refunded;
      return returnPct !== null ? formatSignedPct(returnPct, 1) : (settledResult.won ? copy.won : copy.lost);
    }
    return returnPct !== null ? formatSignedPct(returnPct, 1) : (row.markPrice !== null ? `${Math.round(row.markPrice)}%` : '—');
  })();

  const shareUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/markets/${row.market.id}`
      : `https://esekoko.rw/markets/${row.market.id}`;

  const renderCardToBlob = async (): Promise<Blob | null> => {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 960;
      canvas.height = 540;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#071B13';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Subtle emerald glow top-right
      const grad = ctx.createRadialGradient(840, 80, 20, 840, 80, 420);
      grad.addColorStop(0, 'rgba(0, 214, 143, 0.22)');
      grad.addColorStop(1, 'rgba(7, 27, 19, 0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Brand
      ctx.fillStyle = '#2EE6A6';
      ctx.font = '800 32px system-ui, -apple-system, sans-serif';
      ctx.fillText('esekoko', 64, 88);

      // Question (2 lines max)
      ctx.fillStyle = '#EDF5F1';
      ctx.font = '700 36px system-ui, -apple-system, sans-serif';
      const words = question.split(/\s+/);
      let line = '';
      let y = 162;
      let lines = 0;
      for (const word of words) {
        const test = line ? `${line} ${word}` : word;
        if (ctx.measureText(test).width > 820 && line) {
          ctx.fillText(line, 64, y);
          line = word;
          y += 46;
          lines += 1;
          if (lines >= 2) break;
        } else {
          line = test;
        }
      }
      if (line && lines < 3) ctx.fillText(line, 64, y);

      // Hero metric + pick
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 96px system-ui, -apple-system, sans-serif';
      ctx.fillText(headlineMetric, 64, 380);
      const metricW = ctx.measureText(headlineMetric).width;
      ctx.fillStyle = '#9FB1A8';
      ctx.font = '700 34px system-ui, -apple-system, sans-serif';
      ctx.fillText(compactPick, 64 + metricW + 24, 380);

      // Optional detail line (amounts only when explicitly toggled ON)
      if (showAmounts && pnlVal !== null) {
        ctx.fillStyle = pnlVal >= 0 ? '#2EE6A6' : '#F87171';
        ctx.font = '700 28px system-ui, -apple-system, sans-serif';
        ctx.fillText(
          `${formatSignedRwf(pnlVal, locale)} · ${row.qty} @ ${formatAvgPrice(row.avgPrice)}`,
          64,
          436
        );
      }

      // Timestamp
      ctx.fillStyle = '#7E9288';
      ctx.font = '600 24px system-ui, -apple-system, sans-serif';
      ctx.fillText(asOfLabel, 64, 488);

      return await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
    } catch {
      return null;
    }
  };

  const handleShare = async () => {
    const textParts = [
      question,
      `${compactPick} · ${headlineMetric}`,
      showAmounts && pnlVal !== null ? `${formatSignedRwf(pnlVal, locale)} (${formatMoney(row.totalCost ?? 0, locale)})` : null,
      asOfLabel,
      shareUrl,
    ].filter(Boolean);
    const shareText = textParts.join('\n');

    const blob = await renderCardToBlob();
    const file = blob ? new File([blob], 'esekoko-position.png', { type: 'image/png' }) : null;

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        if (file && navigator.canShare?.({ files: [file] })) {
          await navigator.share({ title: 'esekoko', text: shareText, files: [file] });
        } else {
          await navigator.share({ title: 'esekoko', text: shareText, url: shareUrl });
        }
        onShared?.(copy.linkCopied);
        onClose();
        return;
      } catch {
        // User cancelled or share unsupported — fall through to copy
      }
    }

    try {
      await navigator.clipboard?.writeText(shareText);
      setCopied(true);
      onShared?.(copy.linkCopied);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-[112] flex items-end justify-center sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={copy.shareCardTitle}
          data-testid="share-position-sheet"
        >
          <motion.div
            initial={reduced ? false : { opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="glass-backdrop fixed inset-0"
          />
          <motion.div
            initial={reduced ? false : { y: 40, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={reduced ? { opacity: 0 } : { y: 24, opacity: 0 }}
            transition={reduced ? { duration: 0.01 } : { type: 'spring', stiffness: 400, damping: 34 }}
            className="relative z-10 w-full max-w-[440px] rounded-t-[24px] border border-[var(--line)] bg-[var(--surface)] px-5 pb-safe pt-3 text-[var(--text)] shadow-2xl sm:rounded-[20px] sm:p-6"
          >
            <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--muted)]/35 sm:hidden" />

            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold">{copy.shareCardTitle}</h2>
              <button
                type="button"
                onClick={onClose}
                aria-label={copy.close}
                className="flex h-8 w-8 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Card type selector */}
            <div className="mt-3 flex gap-1.5 rounded-full bg-[var(--field)] p-1">
              {(['pick', 'position', ...(settledResult ? ['result'] : [])] as ShareCardKind[]).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  onClick={() => setCardKind(kind)}
                  className={`flex-1 rounded-full py-1.5 text-xs font-bold transition-colors ${
                    cardKind === kind
                      ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {kind === 'pick'
                    ? copy.cardMyPick
                    : kind === 'result'
                      ? copy.cardResult
                      : copy.cardMyPosition}
                </button>
              ))}
            </div>

            {/* Privacy-safe Share Card Preview (matches mockup #4) */}
            <div className="relative mt-4 overflow-hidden rounded-[18px] bg-[#071B13] p-5 text-[#EDF5F1]">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-10 -top-10 h-36 w-36 rounded-full bg-[#00D68F]/20 blur-2xl"
              />
              <div className="relative">
                <div className="text-xs font-extrabold tracking-tight text-[#2EE6A6]">esekoko</div>
                <p className="mt-2 line-clamp-2 text-[17px] font-bold leading-snug text-white">
                  {question}
                </p>

                <div className="mt-6 flex items-baseline gap-2.5">
                  <span className="text-[36px] font-extrabold leading-none tracking-[-0.03em] text-white">
                    {headlineMetric}
                  </span>
                  <span className="text-sm font-bold text-[#9FB1A8]">{compactPick}</span>
                </div>

                {cardKind === 'position' && row.avgPrice !== null && (
                  <div className="mt-2 text-xs font-medium text-[#9FB1A8]">
                    {copy.averagePrice} {formatAvgPrice(row.avgPrice)}
                    {showAmounts && pnlVal !== null ? ` · ${formatSignedRwf(pnlVal, locale)}` : ''}
                  </div>
                )}

                {cardKind === 'result' && settledResult && (
                  <div className="mt-2 text-xs font-bold text-[#2EE6A6]">
                    {settledResult.refunded ? copy.refunded : settledResult.won ? copy.won : copy.lost}
                    {showAmounts && pnlVal !== null ? ` · ${formatSignedRwf(pnlVal, locale)}` : ''}
                  </div>
                )}

                <div className="mt-4 text-[11px] font-medium text-[#7E9288]">{asOfLabel}</div>
              </div>
            </div>

            {/* Show amounts switch (OFF by default) */}
            <div className="mt-4 flex items-center justify-between py-1">
              <span className="text-sm font-medium text-[var(--text)]">{copy.showAmounts}</span>
              <button
                type="button"
                role="switch"
                aria-checked={showAmounts}
                onClick={() => setShowAmounts((prev) => !prev)}
                className={`relative h-7 w-12 rounded-full transition-colors ${
                  showAmounts ? 'bg-[var(--primary)]' : 'bg-[var(--muted)]/35'
                }`}
              >
                <span
                  className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                    showAmounts ? 'left-6' : 'left-1'
                  }`}
                />
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleShare()}
              className="btn-crystal-primary mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[var(--primary)] px-4 text-sm font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              {copied ? <Check className="h-4 w-4" /> : <Share2 className="h-4 w-4" />}
              <span>{copied ? copy.linkCopied : copy.share}</span>
            </button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
