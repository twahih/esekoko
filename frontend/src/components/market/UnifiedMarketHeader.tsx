import React from 'react';
import {
  ArrowLeft,
  BellPlus,
  Calendar,
  Check,
  Download,
  MessageCircle,
  Plus,
} from 'lucide-react';

export interface UnifiedMarketHeaderProps {
  logo: React.ReactNode;
  backLabel: string;
  backTitle?: string;
  title: string;
  subtitle?: React.ReactNode;
  metaLine?: React.ReactNode;
  onBack: () => void;
  // Calendar / Timeline
  onCalendarClick?: () => void;
  calendarTitle?: string;
  calendarExpanded?: boolean;
  calendarHasPopup?: boolean;
  calendarContainerRef?: React.RefObject<HTMLDivElement | null>;
  calendarPopover?: React.ReactNode;
  // Community comments jump
  onChatClick?: () => void;
  chatTitle?: string;
  chatBadge?: string;
  // Export snapshot
  onDownloadClick?: () => void;
  downloadTitle?: string;
  // Watchlist toggle (+ / check — replaces Star everywhere)
  isWatched?: boolean;
  onToggleWatch?: () => void;
  watchLabel?: string;
  // Price alert / Notification bell (unified across NBA & all markets)
  activeAlertCount?: number;
  onAlertClick?: () => void;
  alertLabel?: string;
  // Live chat pill
  onLiveChatClick?: () => void;
  isLive?: boolean;
  liveChatLabel?: string;
}

export const UnifiedMarketHeader: React.FC<UnifiedMarketHeaderProps> = ({
  logo,
  backLabel,
  backTitle,
  title,
  subtitle,
  metaLine,
  onBack,
  onCalendarClick,
  calendarTitle = 'Schedule & timeline',
  calendarExpanded,
  calendarHasPopup,
  calendarContainerRef,
  calendarPopover,
  onChatClick,
  chatTitle = 'Community discussion',
  chatBadge,
  onDownloadClick,
  downloadTitle = 'Download snapshot',
  isWatched = false,
  onToggleWatch,
  watchLabel,
  activeAlertCount = 0,
  onAlertClick,
  alertLabel = 'Set price alert',
  onLiveChatClick,
  isLive = false,
  liveChatLabel,
}) => {
  return (
    <header className="space-y-2 sm:space-y-0">
      <div className="flex flex-col gap-2 sm:flex-row sm:flex-nowrap sm:items-center sm:justify-between sm:gap-4">
        <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-3.5">
          <button
            type="button"
            onClick={onBack}
            title={backTitle ?? `Back to ${backLabel}`}
            className="shrink-0 transition-opacity hover:opacity-80"
          >
            {logo}
          </button>
          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 text-[11px] font-bold uppercase tracking-[0.05em] text-[var(--muted)] transition-colors hover:text-[var(--text)]"
            >
              <ArrowLeft className="h-3 w-3 shrink-0" />
              <span className="truncate">{backLabel}</span>
            </button>
            <h1 className="heading-tight mt-0.5 hidden break-words text-2xl leading-tight text-[var(--text)] sm:block sm:text-[30px]">
              {title}
            </h1>
            {(subtitle || metaLine) && (
              <div className="mt-0.5 hidden flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-medium text-[var(--muted)] sm:flex">
                {subtitle}
                {subtitle && metaLine ? <span aria-hidden="true">·</span> : null}
                {metaLine}
              </div>
            )}
          </div>
        </div>

        {/* Unified NBA/Kalshi action icon cluster + Notification Bell (no Share, no Star) */}
        <div
          ref={calendarContainerRef}
          className="relative flex shrink-0 flex-wrap items-center gap-1 sm:flex-nowrap sm:gap-1.5"
        >
          {onCalendarClick && (
            <button
              type="button"
              onClick={onCalendarClick}
              aria-expanded={calendarExpanded}
              aria-haspopup={calendarHasPopup ? 'dialog' : undefined}
              aria-label={calendarTitle}
              title={calendarTitle}
              className={`relative flex h-11 w-11 items-center justify-center rounded-[10px] transition-colors sm:h-8 sm:w-8 sm:rounded-[8px] ${
                calendarExpanded
                  ? 'bg-[var(--field)] text-[var(--text)]'
                  : 'text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]'
              }`}
            >
              <Calendar className="h-[18px] w-[18px] sm:h-4 sm:w-4" />
            </button>
          )}

          {calendarPopover}

          {onChatClick && (
            <button
              type="button"
              onClick={onChatClick}
              aria-label={chatTitle}
              title={chatTitle}
              className="relative flex h-11 w-11 items-center justify-center rounded-[10px] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)] sm:h-8 sm:w-8 sm:rounded-[8px]"
            >
              <MessageCircle className="h-[18px] w-[18px] sm:h-4 sm:w-4" />
              {chatBadge && (
                <span className="absolute right-0.5 top-0.5 rounded-full bg-[#00A870] px-1 text-[9px] font-extrabold tabular-nums text-white sm:-right-1.5 sm:-top-0.5">
                  {chatBadge}
                </span>
              )}
            </button>
          )}

          {onDownloadClick && (
            <button
              type="button"
              onClick={onDownloadClick}
              aria-label={downloadTitle}
              title={downloadTitle}
              className="flex h-11 w-11 items-center justify-center rounded-[10px] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)] sm:h-8 sm:w-8 sm:rounded-[8px]"
            >
              <Download className="h-[18px] w-[18px] sm:h-4 sm:w-4" />
            </button>
          )}

          {onAlertClick && (
            <button
              type="button"
              onClick={onAlertClick}
              aria-label={alertLabel}
              title={alertLabel}
              className={`relative flex h-11 w-11 items-center justify-center rounded-[10px] transition-colors hover:bg-[var(--field)] sm:h-8 sm:w-8 sm:rounded-[8px] ${
                activeAlertCount > 0
                  ? 'text-[var(--primary)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              <BellPlus className="h-[18px] w-[18px] sm:h-4 sm:w-4" />
              {activeAlertCount > 0 && (
                <span className="absolute right-0.5 top-0.5 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--primary)] px-1 text-[10px] font-bold tabular-nums text-[var(--on-primary)] sm:-right-1 sm:-top-0.5">
                  {activeAlertCount}
                </span>
              )}
            </button>
          )}

          {onToggleWatch && (
            <button
              type="button"
              onClick={onToggleWatch}
              aria-label={watchLabel ?? (isWatched ? 'Remove from watchlist' : 'Add to watchlist')}
              title={watchLabel ?? (isWatched ? 'Remove from watchlist' : 'Add to watchlist')}
              aria-pressed={isWatched}
              className={`flex h-11 w-11 items-center justify-center rounded-full border transition-colors sm:h-7 sm:w-7 ${
                isWatched
                  ? 'border-[#00A870] bg-[#00A870]/15 text-[#00A870] dark:text-[#2EE6A6]'
                  : 'border-[var(--line)] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]'
              }`}
            >
              {isWatched ? <Check className="h-4 w-4 sm:h-3.5 sm:w-3.5" strokeWidth={2.8} /> : <Plus className="h-4 w-4 sm:h-3.5 sm:w-3.5" />}
            </button>
          )}

          {onLiveChatClick && (
            <button
              type="button"
              onClick={onLiveChatClick}
              className="glass-control ml-0.5 inline-flex h-8 items-center gap-2 rounded-full px-3 text-xs font-bold text-[var(--text)] hover:border-[#EF4444]/45"
            >
              <span className="relative flex h-2 w-2">
                {isLive && (
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#EF4444] opacity-75" />
                )}
                <span
                  className={`relative inline-flex h-2 w-2 rounded-full ${
                    isLive ? 'bg-[#EF4444]' : 'bg-[var(--primary)]'
                  }`}
                />
              </span>
              <span className="whitespace-nowrap">Live chat</span>
              {liveChatLabel && (
                <span className="tabular-nums text-[var(--muted)]">{liveChatLabel}</span>
              )}
            </button>
          )}
        </div>
      </div>

      {/* Full-width mobile headline & subtitle */}
      <div className="min-w-0 sm:hidden">
        <h1 className="heading-tight break-words text-[21px] leading-[1.22] text-[var(--text)]">
          {title}
        </h1>
        {(subtitle || metaLine) && (
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-medium text-[var(--muted)]">
            {subtitle}
            {subtitle && metaLine ? <span aria-hidden="true">·</span> : null}
            {metaLine}
          </div>
        )}
      </div>
    </header>
  );
};
