import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Bell,
  BellOff,
  BellRing,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  TrendingDown,
  TrendingUp,
  X,
} from 'lucide-react';
import { translate, type Locale } from '../i18n';
import {
  clampProbability,
  getProbabilityForSide,
  type BrowserPushStatus,
} from '../priceAlerts';
import type { AlertDirection, Market, PriceAlert, Side } from '../types';

interface PriceAlertModalProps {
  market: Market;
  locale: Locale;
  existingAlerts: PriceAlert[];
  pushStatus: BrowserPushStatus;
  onRequestPush: () => Promise<BrowserPushStatus>;
  onTogglePush: (enabled: boolean) => Promise<BrowserPushStatus>;
  onCreateAlert: (params: {
    market: Market;
    side: Side;
    direction: AlertDirection;
    targetProbability: number;
    pushEnabled: boolean;
  }) => void;
  onToggleAlert: (alertId: string) => void;
  onRearmAlert: (alertId: string) => void;
  onDeleteAlert: (alertId: string) => void;
  onClose: () => void;
}

export const PriceAlertModal: React.FC<PriceAlertModalProps> = ({
  market,
  locale,
  existingAlerts,
  pushStatus,
  onRequestPush,
  onTogglePush,
  onCreateAlert,
  onToggleAlert,
  onRearmAlert,
  onDeleteAlert,
  onClose,
}) => {
  const [side, setSide] = useState<Side>('yes');
  const [direction, setDirection] = useState<AlertDirection>('above');
  const initialYes = getProbabilityForSide(market, 'yes');
  const [target, setTarget] = useState<number>(() =>
    clampProbability(initialYes >= 90 ? initialYes - 10 : initialYes + 10)
  );
  const [pushEnabled, setPushEnabled] = useState<boolean>(pushStatus === 'granted');
  const [requestingPush, setRequestingPush] = useState(false);

  const currentProb = useMemo(() => getProbabilityForSide(market, side), [market, side]);
  const yesProb = getProbabilityForSide(market, 'yes');
  const noProb = getProbabilityForSide(market, 'no');

  const alreadyMet =
    direction === 'above' ? currentProb >= target : currentProb <= target;

  const marketAlerts = useMemo(
    () =>
      existingAlerts
        .filter((a) => a.marketId === market.id)
        .sort((a, b) => b.createdAt - a.createdAt),
    [existingAlerts, market.id]
  );

  const handleSideChange = (nextSide: Side) => {
    setSide(nextSide);
    const nextCurrent = getProbabilityForSide(market, nextSide);
    const nextDefault =
      direction === 'above'
        ? clampProbability(nextCurrent >= 90 ? 99 : nextCurrent + 10)
        : clampProbability(nextCurrent <= 10 ? 1 : nextCurrent - 10);
    setTarget(nextDefault);
  };

  const handleDirectionChange = (nextDir: AlertDirection) => {
    setDirection(nextDir);
    if (nextDir === 'above' && target <= currentProb) {
      setTarget(clampProbability(currentProb >= 90 ? 99 : currentProb + 10));
    } else if (nextDir === 'below' && target >= currentProb) {
      setTarget(clampProbability(currentProb <= 10 ? 1 : currentProb - 10));
    }
  };

  const adjustTarget = (delta: number) => {
    setTarget((prev) => clampProbability(prev + delta));
  };

  const handleEnablePush = async () => {
    setRequestingPush(true);
    const nextStatus = await onRequestPush();
    setRequestingPush(false);
    if (nextStatus === 'granted') {
      setPushEnabled(true);
    }
  };

  const handleTogglePush = async () => {
    setRequestingPush(true);
    const nextStatus = await onTogglePush(!pushEnabled);
    setRequestingPush(false);
    setPushEnabled(nextStatus === 'granted');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateAlert({
      market,
      side,
      direction,
      targetProbability: clampProbability(target),
      pushEnabled: pushEnabled && pushStatus === 'granted',
    });
  };

  const yesWord = translate(locale, 'answer.yes');
  const noWord = translate(locale, 'answer.no');
  const sideLabel = side === 'yes' ? yesWord : noWord;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4">
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.16 }}
        onClick={onClose}
        className="glass-backdrop fixed inset-0"
      />
      <motion.div
        initial={{ y: '100%', opacity: 0.9 }}
        animate={{ y: 0, opacity: 1 }}
        exit={{ y: '100%', opacity: 0.9 }}
        transition={{ type: 'spring', stiffness: 400, damping: 38 }}
        role="dialog"
        aria-modal="true"
        aria-label={translate(locale, 'alerts.modalTitle')}
        className="glass-modal relative z-10 flex max-h-[90vh] w-full flex-col overflow-hidden rounded-t-[20px] sm:max-w-[440px] sm:rounded-[16px]"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[var(--line)] px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.04em] text-[var(--primary)]">
              <BellRing className="h-3.5 w-3.5" />
              <span>{translate(locale, 'alerts.modalTitle')}</span>
            </div>
            <h2 className="heading-tight mt-1 line-clamp-2 text-base leading-snug text-[var(--text)]">
              {market.title[locale]}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={translate(locale, 'trade.cancel')}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-[var(--muted)] transition-colors hover:bg-[var(--field)] hover:text-[var(--text)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scrollable body */}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Side picker */}
            <div>
              <div className="mb-1.5 text-xs font-bold text-[var(--muted)]">
                {translate(locale, 'alerts.contractSide')}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleSideChange('yes')}
                  className={`flex items-center justify-between rounded-[10px] border px-3.5 py-2.5 text-sm font-bold transition-colors ${
                    side === 'yes'
                      ? 'border-[var(--yes)] bg-[var(--yes-tint)] text-[var(--yes)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--yes)]/40 hover:text-[var(--text)]'
                  }`}
                >
                  <span>{yesWord}</span>
                  <span className="tabular-nums">{yesProb}%</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleSideChange('no')}
                  className={`flex items-center justify-between rounded-[10px] border px-3.5 py-2.5 text-sm font-bold transition-colors ${
                    side === 'no'
                      ? 'border-[var(--no)] bg-[var(--no-tint)] text-[var(--no)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:border-[var(--no)]/40 hover:text-[var(--text)]'
                  }`}
                >
                  <span>{noWord}</span>
                  <span className="tabular-nums">{noProb}%</span>
                </button>
              </div>
            </div>

            {/* Direction toggle */}
            <div>
              <div className="mb-1.5 text-xs font-bold text-[var(--muted)]">
                {translate(locale, 'alerts.condition')}
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => handleDirectionChange('above')}
                  className={`flex items-center justify-center gap-1.5 rounded-[10px] border px-3 py-2 text-xs font-bold transition-colors ${
                    direction === 'above'
                      ? 'border-[var(--text)] bg-[var(--text)] text-[var(--surface)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <TrendingUp className="h-3.5 w-3.5" />
                  <span>{translate(locale, 'alerts.above')} (≥)</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleDirectionChange('below')}
                  className={`flex items-center justify-center gap-1.5 rounded-[10px] border px-3 py-2 text-xs font-bold transition-colors ${
                    direction === 'below'
                      ? 'border-[var(--text)] bg-[var(--text)] text-[var(--surface)]'
                      : 'border-[var(--line)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <TrendingDown className="h-3.5 w-3.5" />
                  <span>{translate(locale, 'alerts.below')} (≤)</span>
                </button>
              </div>
            </div>

            {/* Target probability slider + numeric input + presets */}
            <div className="rounded-[12px] border border-[var(--line)] bg-[var(--surface-subtle)] p-3.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="price-alert-target"
                  className="text-xs font-bold text-[var(--text)]"
                >
                  {translate(locale, 'alerts.targetLabel')}
                </label>
                <span className="text-[11px] font-medium tabular-nums text-[var(--muted)]">
                  {translate(locale, 'alerts.currentProb')}:{' '}
                  <strong className={side === 'yes' ? 'text-[var(--yes)]' : 'text-[var(--no)]'}>
                    {sideLabel} {currentProb}%
                  </strong>
                </span>
              </div>

              <div className="mt-3 flex items-center gap-3">
                <input
                  type="range"
                  min={1}
                  max={99}
                  step={1}
                  value={target}
                  onChange={(e) => setTarget(clampProbability(Number(e.target.value)))}
                  aria-label={translate(locale, 'alerts.targetLabel')}
                  className="h-2 flex-1 cursor-pointer appearance-none rounded-full bg-[var(--line)] accent-[var(--primary)]"
                />
                <div className="flex items-center rounded-[8px] border border-[var(--line)] bg-[var(--surface)] px-2.5 py-1.5">
                  <input
                    id="price-alert-target"
                    type="number"
                    min={1}
                    max={99}
                    value={target}
                    onChange={(e) => {
                      const raw = Number(e.target.value);
                      if (Number.isNaN(raw)) return;
                      setTarget(clampProbability(raw));
                    }}
                    className="w-10 bg-transparent text-right text-sm font-extrabold tabular-nums text-[var(--text)] focus:outline-none"
                  />
                  <span className="ml-0.5 text-xs font-bold text-[var(--muted)]">%</span>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-4 gap-1.5">
                {[-10, -5, 5, 10].map((step) => (
                  <button
                    key={step}
                    type="button"
                    onClick={() => adjustTarget(step)}
                    className="rounded-[6px] border border-[var(--line)] bg-[var(--surface)] py-1.5 text-[11px] font-bold tabular-nums text-[var(--text)] transition-colors hover:bg-[var(--field)]"
                  >
                    {step > 0 ? `+${step}%` : `${step}%`}
                  </button>
                ))}
              </div>

              {alreadyMet && (
                <p className="mt-2.5 rounded-[8px] border border-[var(--warn-line,var(--line))] bg-[var(--surface)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--muted)]">
                  {translate(locale, 'alerts.alreadyMetNote')}
                </p>
              )}
            </div>

            {/* Browser Push Notification setting */}
            <div className="flex items-center justify-between gap-3 rounded-[12px] border border-[var(--line)] px-3.5 py-3">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text)]">
                  {pushStatus === 'granted' && pushEnabled ? (
                    <Bell className="h-3.5 w-3.5 text-[var(--primary)]" />
                  ) : (
                    <BellOff className="h-3.5 w-3.5 text-[var(--muted)]" />
                  )}
                  <span>{translate(locale, 'alerts.pushLabel')}</span>
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-[var(--muted)]">
                  {translate(locale, 'alerts.pushDesc')}
                </p>
              </div>

              {pushStatus === 'granted' ? (
                <button
                  type="button"
                  role="switch"
                  aria-checked={pushEnabled}
                  disabled={requestingPush}
                  onClick={() => void handleTogglePush()}
                  className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${
                    pushEnabled ? 'bg-[var(--primary)]' : 'bg-[var(--line)]'
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      pushEnabled ? 'left-[22px]' : 'left-0.5'
                    }`}
                  />
                </button>
              ) : pushStatus === 'default' ? (
                <button
                  type="button"
                  disabled={requestingPush}
                  onClick={handleEnablePush}
                  className="shrink-0 whitespace-nowrap rounded-[8px] border border-[var(--primary)] px-2.5 py-1.5 text-[11px] font-bold text-[var(--primary)] transition-colors hover:bg-[var(--primary)]/10 disabled:opacity-60"
                >
                  {translate(locale, 'alerts.pushEnable')}
                </button>
              ) : (
                <span className="shrink-0 text-[11px] font-semibold text-[var(--muted)]">
                  {pushStatus === 'denied'
                    ? translate(locale, 'alerts.pushDenied')
                    : translate(locale, 'alerts.pushUnsupported')}
                </span>
              )}
            </div>

            <button
              type="submit"
              className="h-11 w-full rounded-[10px] bg-[var(--primary)] text-sm font-extrabold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)]"
            >
              {translate(locale, 'alerts.createBtn')}
            </button>
          </form>

          {/* Existing alerts on this market */}
          {marketAlerts.length > 0 && (
            <div className="mt-5 border-t border-[var(--line)] pt-4">
              <div className="mb-2.5 text-xs font-bold uppercase tracking-[0.04em] text-[var(--muted)]">
                {translate(locale, 'alerts.existingForMarket')}
              </div>
              <div className="space-y-2">
                {marketAlerts.map((alert) => {
                  const isYes = alert.side === 'yes';
                  const op = alert.direction === 'above' ? '≥' : '≤';
                  return (
                    <div
                      key={alert.id}
                      className="flex items-center justify-between gap-2 rounded-[10px] border border-[var(--line)] bg-[var(--surface-subtle)] px-3 py-2.5"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-xs font-extrabold ${
                              isYes ? 'text-[var(--yes)]' : 'text-[var(--no)]'
                            }`}
                          >
                            {isYes ? yesWord : noWord}
                          </span>
                          <span className="text-xs font-bold tabular-nums text-[var(--text)]">
                            {op} {alert.targetProbability}%
                          </span>
                          <span
                            className={`text-[10px] font-bold uppercase ${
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
                      </div>
                      <div className="flex shrink-0 items-center gap-1">
                        {alert.status === 'triggered' ? (
                          <button
                            type="button"
                            onClick={() => onRearmAlert(alert.id)}
                            title={translate(locale, 'alerts.rearm')}
                            className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onToggleAlert(alert.id)}
                            title={
                              alert.status === 'active'
                                ? translate(locale, 'alerts.pause')
                                : translate(locale, 'alerts.resume')
                            }
                            className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--text)]"
                          >
                            {alert.status === 'active' ? (
                              <Pause className="h-3.5 w-3.5" />
                            ) : (
                              <Play className="h-3.5 w-3.5" />
                            )}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDeleteAlert(alert.id)}
                          title={translate(locale, 'alerts.delete')}
                          className="flex h-7 w-7 items-center justify-center rounded-[6px] text-[var(--muted)] hover:bg-[var(--field)] hover:text-[var(--no)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </motion.div>
    </div>
  );
};
