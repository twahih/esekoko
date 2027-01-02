import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { BellRing, Pause, Play, RotateCcw, Trash2, X } from 'lucide-react';
import { formatKigaliDate, formatKigaliTime, translate, type Locale } from '../i18n';
import { getProbabilityForSide, type BrowserPushStatus } from '../priceAlerts';
import type { AppNotification, Market, PriceAlert } from '../types';

interface NotificationsDrawerProps {
  notifications: AppNotification[];
  alerts?: PriceAlert[];
  markets?: Market[];
  pushStatus?: BrowserPushStatus;
  locale: Locale;
  onClose: () => void;
  onMarkAllRead: () => void;
  onMarkRead?: (notificationIds: string[]) => void;
  onOpenSuggestion: (suggestionId: string) => void;
  onOpenMarket?: (marketId: string) => void;
  onOpenPortfolio?: (tab: 'open' | 'orders' | 'settled') => void;
  onOpenStory?: (clusterId: string) => void;
  onRequestPush?: () => void;
  onToggleAlert?: (alertId: string) => void;
  onRearmAlert?: (alertId: string) => void;
  onDeleteAlert?: (alertId: string) => void;
}

export const NotificationsDrawer: React.FC<NotificationsDrawerProps> = ({
  notifications,
  alerts = [],
  markets = [],
  pushStatus = 'unsupported',
  locale,
  onClose,
  onMarkAllRead,
  onMarkRead,
  onOpenSuggestion,
  onOpenMarket,
  onOpenPortfolio,
  onOpenStory,
  onRequestPush,
  onToggleAlert,
  onRearmAlert,
  onDeleteAlert,
}) => {
  const [tab, setTab] = useState<'feed' | 'alerts'>('feed');
  const handleClose = () => {
    const unreadIds = notifications.filter((n) => !n.read).map((n) => n.id);
    if (unreadIds.length > 0 && onMarkRead) {
      onMarkRead(unreadIds);
    }
    onClose();
  };

  const marketById = useMemo(
    () => new Map(markets.map((m) => [m.id, m])),
    [markets]
  );

  const activeAlertsCount = useMemo(
    () => alerts.filter((a) => a.status === 'active').length,
    [alerts]
  );

  const sortedAlerts = useMemo(
    () => [...alerts].sort((a, b) => b.createdAt - a.createdAt),
    [alerts]
  );

  const yesWord = translate(locale, 'answer.yes');
  const noWord = translate(locale, 'answer.no');

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-stretch md:justify-end">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.16 }}
        onClick={handleClose}
        className="glass-backdrop fixed inset-0"
      />
      <motion.aside
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', stiffness: 400, damping: 38 }}
        className="glass-drawer relative z-10 flex h-[90dvh] w-full flex-col rounded-t-[20px] border-t border-[var(--line)] pb-safe md:h-full md:max-w-sm md:rounded-none md:border-l md:border-t-0 md:pb-0"
      >
        <div className="flex justify-center pt-2.5 md:hidden" aria-hidden="true">
          <div className="h-1 w-9 rounded-full bg-[var(--muted)]/40" />
        </div>
        <div className="flex items-center justify-between border-b border-[var(--line)] px-5 py-3 md:py-4">
          <h2 className="heading-tight text-base text-[var(--text)]">
            {translate(locale, 'nav.notifications')}
          </h2>
          <div className="flex items-center gap-2">
            {tab === 'feed' && notifications.some((n) => !n.read) && (
              <button
                type="button"
                onClick={onMarkAllRead}
                className="min-h-[40px] px-1 text-xs font-bold text-[var(--primary)] hover:underline md:min-h-0"
              >
                {translate(locale, 'nav.markAllRead')}
              </button>
            )}
            <button
              type="button"
              onClick={handleClose}
              aria-label={translate(locale, 'trade.cancel')}
              className="flex h-11 w-11 items-center justify-center rounded-full text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)] md:h-8 md:w-8 md:rounded-[6px]"
            >
              <X className="h-5 w-5 md:h-4 md:w-4" />
            </button>
          </div>
        </div>

        {/* Segmented tabs: Feed | Price Alerts */}
        <div className="border-b border-[var(--line)] px-5 py-2.5">
          <div className="grid grid-cols-2 gap-1 rounded-[10px] bg-[var(--field)] p-1">
            <button
              type="button"
              onClick={() => setTab('feed')}
              className={`rounded-[8px] py-1.5 text-xs font-bold transition-colors ${
                tab === 'feed'
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {translate(locale, 'alerts.tabFeed')}
              {notifications.some((n) => !n.read) && (
                <span className="ml-1.5 tabular-nums text-[var(--primary)]">
                  {notifications.filter((n) => !n.read).length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setTab('alerts')}
              className={`rounded-[8px] py-1.5 text-xs font-bold transition-colors ${
                tab === 'alerts'
                  ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {translate(locale, 'alerts.tabManage')}
              {activeAlertsCount > 0 && (
                <span className="ml-1.5 tabular-nums text-[var(--primary)]">
                  {activeAlertsCount}
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto">
          {tab === 'feed' ? (
            notifications.length === 0 ? (
              <div className="px-5 py-12 text-center text-sm text-[var(--muted)]">
                {translate(locale, 'notif.empty')}
              </div>
            ) : (
              <div className="divide-y divide-[var(--line)]">
                {notifications.map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    onClick={() => {
                      if (!n.read && onMarkRead) {
                        onMarkRead([n.id]);
                      }
                      const text = `${n.title} ${n.body}`.toLowerCase();
                      const isSettlement =
                        /(settled|resolved|voided|payout|won|lost|r[eé]gl[eé]|yasojwe|annul[eé])/.test(text);
                      const isOrderOrFill =
                        /(order|fill|filled|executed|resting|position|cash\s*out|sold|bought|ordre|ex[eé]cut|itegeko|ibyaguzwe)/.test(text);
                      const isPendingOrder =
                        /(resting|open order|limit order|pending order|en attente|bitegereje)/.test(text);
                      if (n.clusterId && onOpenStory) {
                        onOpenStory(n.clusterId);
                      } else if (isSettlement && onOpenPortfolio) {
                        onOpenPortfolio('settled');
                      } else if (isOrderOrFill && onOpenPortfolio) {
                        onOpenPortfolio(isPendingOrder ? 'orders' : 'open');
                      } else if (n.marketId && onOpenMarket) {
                        onOpenMarket(n.marketId);
                      } else if (n.suggestionId) {
                        onOpenSuggestion(n.suggestionId);
                      }
                      onClose();
                    }}
                    className={`block w-full px-5 py-4 text-left transition-colors hover:bg-[var(--field)]/60 ${
                      !n.read ? 'bg-[var(--surface-subtle)]' : ''
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-[var(--text)]">{n.title}</span>
                      {!n.read && (
                        <span className="shrink-0 text-[11px] font-bold text-[var(--primary)]">
                          {translate(locale, 'notif.new')}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--muted)]">{n.body}</p>
                    <div className="mt-1.5 text-[11px] text-[var(--muted)]">
                      {formatKigaliDate(n.createdAt, locale)} · {formatKigaliTime(n.createdAt)}
                    </div>
                  </button>
                ))}
              </div>
            )
          ) : (
            <div className="flex flex-col">
              {/* Optional browser push permission prompt */}
              {pushStatus === 'default' && onRequestPush && (
                <div className="border-b border-[var(--line)] bg-[var(--surface-subtle)] px-5 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text)]">
                        <BellRing className="h-3.5 w-3.5 text-[var(--primary)]" />
                        <span>{translate(locale, 'alerts.pushBannerTitle')}</span>
                      </div>
                      <p className="mt-0.5 text-[11px] leading-snug text-[var(--muted)]">
                        {translate(locale, 'alerts.pushBannerBody')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={onRequestPush}
                      className="shrink-0 whitespace-nowrap rounded-[8px] bg-[var(--primary)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
                    >
                      {translate(locale, 'alerts.pushEnable')}
                    </button>
                  </div>
                </div>
              )}

              {pushStatus === 'denied' && (
                <div className="border-b border-[var(--line)] px-5 py-2.5 text-[11px] font-medium text-[var(--muted)]">
                  {translate(locale, 'alerts.pushDeniedToast')}
                </div>
              )}

              {sortedAlerts.length === 0 ? (
                <div className="px-5 py-12 text-center">
                  <div className="text-sm font-bold text-[var(--text)]">
                    {translate(locale, 'alerts.empty')}
                  </div>
                  <p className="mt-1.5 text-xs leading-relaxed text-[var(--muted)]">
                    {translate(locale, 'alerts.emptyHint')}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-[var(--line)]">
                  {sortedAlerts.map((alert) => {
                    const market = marketById.get(alert.marketId);
                    const liveProb = market
                      ? getProbabilityForSide(market, alert.side)
                      : null;
                    const isYes = alert.side === 'yes';
                    const op = alert.direction === 'above' ? '≥' : '≤';
                    const title = market ? market.title[locale] : alert.marketTitle;

                    return (
                      <div key={alert.id} className="px-5 py-3.5">
                        <div className="flex items-start justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              if (onOpenMarket) onOpenMarket(alert.marketId);
                              handleClose();
                            }}
                            className="min-w-0 flex-1 text-left text-xs font-bold leading-snug text-[var(--text)] hover:underline"
                          >
                            {title}
                          </button>
                          <span
                            className={`shrink-0 text-[10px] font-extrabold uppercase tracking-[0.03em] ${
                              alert.status === 'active'
                                ? 'text-[var(--primary)]'
                                : alert.status === 'triggered'
                                  ? 'text-[var(--text)]'
                                  : 'text-[var(--muted)]'
                            }`}
                          >
                            {translate(locale, `alerts.status.${alert.status}`)}
                          </span>
                        </div>

                        <div className="mt-2 flex items-center justify-between gap-2">
                          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                            <span
                              className={`font-extrabold ${
                                isYes ? 'text-[var(--yes)]' : 'text-[var(--no)]'
                              }`}
                            >
                              {isYes ? yesWord : noWord}
                            </span>
                            <span className="font-bold tabular-nums text-[var(--text)]">
                              {translate(locale, 'alerts.targetShort', {
                                op,
                                target: alert.targetProbability,
                              })}
                            </span>
                            {liveProb !== null && (
                              <span className="tabular-nums text-[var(--muted)]">
                                {translate(locale, 'alerts.nowProb', { prob: liveProb })}
                              </span>
                            )}
                          </div>

                          <div className="flex shrink-0 items-center gap-1">
                            {alert.status === 'triggered' ? (
                              onRearmAlert && (
                                <button
                                  type="button"
                                  onClick={() => onRearmAlert(alert.id)}
                                  title={translate(locale, 'alerts.rearm')}
                                  className="flex h-10 w-10 items-center justify-center rounded-[8px] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)] md:h-7 md:w-7 md:rounded-[6px]"
                                >
                                  <RotateCcw className="h-4 w-4 md:h-3.5 md:w-3.5" />
                                </button>
                              )
                            ) : (
                              onToggleAlert && (
                                <button
                                  type="button"
                                  onClick={() => onToggleAlert(alert.id)}
                                  title={
                                    alert.status === 'active'
                                      ? translate(locale, 'alerts.pause')
                                      : translate(locale, 'alerts.resume')
                                  }
                                  className="flex h-10 w-10 items-center justify-center rounded-[8px] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)] md:h-7 md:w-7 md:rounded-[6px]"
                                >
                                  {alert.status === 'active' ? (
                                    <Pause className="h-4 w-4 md:h-3.5 md:w-3.5" />
                                  ) : (
                                    <Play className="h-4 w-4 md:h-3.5 md:w-3.5" />
                                  )}
                                </button>
                              )
                            )}
                            {onDeleteAlert && (
                              <button
                                type="button"
                                onClick={() => onDeleteAlert(alert.id)}
                                title={translate(locale, 'alerts.delete')}
                                className="flex h-10 w-10 items-center justify-center rounded-[8px] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--no)] md:h-7 md:w-7 md:rounded-[6px]"
                              >
                                <Trash2 className="h-4 w-4 md:h-3.5 md:w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </motion.aside>
    </div>
  );
};
